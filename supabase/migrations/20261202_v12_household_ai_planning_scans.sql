-- Use It Up V12 foundation migration
-- Run after supabase/schema.sql and the V11 rewards migration.
-- Idempotent for the inspected legacy schema and fresh installs.
-- Preserves existing household/user and billing rows; do not run against a different project.

BEGIN;

create extension if not exists pgcrypto;

-- Household roles: only the owner can administer invitations and billing.
alter table public.household_members drop constraint if exists household_members_role_check;
alter table public.household_members add constraint household_members_role_check
  check (role in ('owner','adult','child','member'));

-- Promote each legacy household creator to owner and normalise older member labels.
update public.household_members hm
set role = case when h.created_by = hm.user_id then 'owner' else 'adult' end
from public.households h
where h.id = hm.household_id and hm.role = 'member';

-- One shared membership record and one trial per household.
-- Compatibility: earlier Use It Up builds stored one billing row per user.
-- Keep that row and its Stripe/PayPal history, while linking it to the household.
create table if not exists public.uiu_memberships (
  household_id uuid primary key references public.households(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'trialing',
  trial_started_at timestamptz not null default now(),
  trial_ends_at timestamptz not null default (now() + interval '14 days'),
  paid_through timestamptz,
  paypal_subscription_id text,
  pending_subscription_id text,
  cancel_at_period_end boolean not null default false,
  stripe_customer_id text,
  stripe_subscription_id text,
  paypal_payer_id text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Add household-level fields to the legacy user-level table without deleting
-- or rewriting the existing subscription identifiers or trial dates.
alter table public.uiu_memberships add column if not exists household_id uuid;
alter table public.uiu_memberships add column if not exists paid_through timestamptz;
alter table public.uiu_memberships add column if not exists pending_subscription_id text;
alter table public.uiu_memberships add column if not exists cancel_at_period_end boolean not null default false;
alter table public.uiu_memberships add column if not exists stripe_customer_id text;
alter table public.uiu_memberships add column if not exists stripe_subscription_id text;
alter table public.uiu_memberships add column if not exists paypal_payer_id text;
alter table public.uiu_memberships add column if not exists current_period_end timestamptz;
alter table public.uiu_memberships add column if not exists created_at timestamptz not null default now();
alter table public.uiu_memberships add column if not exists updated_at timestamptz not null default now();

-- Link each existing billing row to the household of its existing user.
update public.uiu_memberships m
set household_id = hm.household_id
from public.household_members hm
where hm.user_id = m.user_id
  and m.household_id is null;

-- Do not silently discard or orphan a billing record if a future database
-- differs from the inspected project. Stop with a clear message instead.
do $$
begin
  if exists (select 1 from public.uiu_memberships where household_id is null) then
    raise exception 'V12 migration stopped: a subscription row could not be matched to a household member. No household billing rows were deleted.';
  end if;
  if exists (
    select household_id from public.uiu_memberships
    group by household_id having count(*) > 1
  ) then
    raise exception 'V12 migration stopped: more than one subscription row maps to a household. Manual review is required.';
  end if;
end $$;

-- Preserve Stripe/current-period data while introducing the V12 entitlement field.
update public.uiu_memberships
set paid_through = current_period_end
where paid_through is null and current_period_end is not null;

-- Normalise the old US spelling while allowing legacy statuses to remain valid.
-- Drop the legacy check first because it does not yet permit 'cancelled'.
alter table public.uiu_memberships drop constraint if exists uiu_memberships_status_check;
update public.uiu_memberships set status = 'cancelled' where status = 'canceled';
alter table public.uiu_memberships add constraint uiu_memberships_status_check
  check (status in ('trialing','free','active','past_due','cancelled','canceled','suspended'));

-- Ensure every billing row has exactly one household and retain the old
-- user_id unique constraint as the billing-owner link.
alter table public.uiu_memberships alter column household_id set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.uiu_memberships'::regclass
      and conname = 'uiu_memberships_household_id_fkey'
  ) then
    alter table public.uiu_memberships
      add constraint uiu_memberships_household_id_fkey
      foreign key (household_id) references public.households(id) on delete cascade;
  end if;
end $$;
create unique index if not exists uiu_memberships_household_id_key
  on public.uiu_memberships(household_id);
create unique index if not exists uiu_memberships_paypal_subscription_unique
  on public.uiu_memberships(paypal_subscription_id)
  where paypal_subscription_id is not null;

alter table public.uiu_memberships enable row level security;
drop policy if exists "uiu_membership_select_household" on public.uiu_memberships;
create policy "uiu_membership_select_household" on public.uiu_memberships
  for select to authenticated using (public.is_household_member(household_id));
grant select on public.uiu_memberships to authenticated;

-- Existing households without a billing row receive one trial. Existing rows
-- retain their original trial dates and payment identifiers.
insert into public.uiu_memberships(household_id,user_id,status,trial_started_at,trial_ends_at)
select h.id,hm.user_id,'trialing',now(),now()+interval '14 days'
from public.households h
join public.household_members hm
  on hm.household_id = h.id and hm.role = 'owner'
on conflict (household_id) do nothing;

-- Atomic household setup. The trial is created only for a genuinely new household.
create or replace function public.ensure_useitup_household(p_name text default 'My Household')
returns table(household_id uuid, role text)
language plpgsql security definer set search_path=public,extensions
as $$
declare v_household uuid; v_role text; v_name text; v_billing_owner uuid;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select hm.household_id,hm.role into v_household,v_role
  from public.household_members hm where hm.user_id=auth.uid()
  order by hm.joined_at asc limit 1;
  if v_household is null then
    v_name:=coalesce(nullif(trim(p_name),''),'My Household');
    insert into public.households(name,created_by) values(left(v_name,60),auth.uid()) returning id into v_household;
    insert into public.household_members(household_id,user_id,role) values(v_household,auth.uid(),'owner');
    insert into public.uiu_memberships(household_id,user_id,status,trial_started_at,trial_ends_at)
      values(v_household,auth.uid(),'trialing',now(),now()+interval '14 days') on conflict(household_id) do nothing;
    v_role:='owner';
  else
    -- If a legacy household is missing its billing row, anchor it to the
    -- household owner, not whichever adult/child happened to sign in first.
    select hm.user_id into v_billing_owner
    from public.household_members hm
    where hm.household_id = v_household and hm.role = 'owner'
    limit 1;
    if v_billing_owner is null then
      raise exception 'This household has no owner record. Contact support before continuing.';
    end if;
    insert into public.uiu_memberships(household_id,user_id,status,trial_started_at,trial_ends_at)
      values(v_household,v_billing_owner,'trialing',now(),now()+interval '14 days') on conflict(household_id) do nothing;
  end if;
  return query select v_household,v_role;
end; $$;
revoke all on function public.ensure_useitup_household(text) from public;
grant execute on function public.ensure_useitup_household(text) to authenticated;

-- Secure, one-use, seven-day household invitation tokens. Only the owner can issue them.
create table if not exists public.uiu_household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  email text not null,
  role text not null check(role in ('adult','child')),
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now()+interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists uiu_household_invites_household_idx on public.uiu_household_invites(household_id,expires_at);
alter table public.uiu_household_invites enable row level security;
drop policy if exists "uiu_invites_owner_select" on public.uiu_household_invites;
create policy "uiu_invites_owner_select" on public.uiu_household_invites
 for select to authenticated using (exists(select 1 from public.household_members hm where hm.household_id=uiu_household_invites.household_id and hm.user_id=auth.uid() and hm.role='owner'));
grant select on public.uiu_household_invites to authenticated;

create or replace function public.create_useitup_invite(p_email text,p_role text,p_token_hash text)
returns table(invite_id uuid)
language plpgsql security definer set search_path=public,extensions
as $$
declare v_household uuid; v_count integer; v_pending integer; v_id uuid; v_email text;
begin
 if auth.uid() is null then raise exception 'Sign in is required'; end if;
 v_email:=lower(trim(coalesce(p_email,'')));
 if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid email address'; end if;
 if p_role not in ('adult','child') then raise exception 'Choose an adult or child role'; end if;
 if coalesce(length(p_token_hash),0)<32 then raise exception 'Invitation token is invalid'; end if;
 select hm.household_id into v_household from public.household_members hm where hm.user_id=auth.uid() and hm.role='owner' limit 1;
 if v_household is null then raise exception 'Only the household owner can invite members'; end if;
 perform pg_advisory_xact_lock(hashtext(v_household::text));
 select count(*) into v_count from public.household_members where household_id=v_household;
 select count(*) into v_pending from public.uiu_household_invites where household_id=v_household and accepted_at is null and expires_at>now();
 if v_count+v_pending>=6 then raise exception 'A household can have up to six members including the owner'; end if;
 if exists(select 1 from public.household_members hm join auth.users u on u.id=hm.user_id where hm.user_id<>auth.uid() and lower(u.email)=v_email) then raise exception 'This person already belongs to a Use It Up household'; end if;
 if exists(select 1 from public.uiu_household_invites i where i.household_id=v_household and i.email=v_email and i.accepted_at is null and i.expires_at>now()) then raise exception 'An active invitation already exists for this email'; end if;
 insert into public.uiu_household_invites(household_id,email,role,token_hash,invited_by) values(v_household,v_email,p_role,p_token_hash,auth.uid()) returning id into v_id;
 return query select v_id;
end; $$;
revoke all on function public.create_useitup_invite(text,text,text) from public;
grant execute on function public.create_useitup_invite(text,text,text) to authenticated;

create or replace function public.accept_useitup_invite(p_token text)
returns uuid
language plpgsql security definer set search_path=public,extensions,auth
as $$
declare v_user uuid; v_email text; v_invite public.uiu_household_invites%rowtype; v_count integer;
begin
 v_user:=auth.uid(); if v_user is null then raise exception 'Sign in is required'; end if;
 select lower(email) into v_email from auth.users where id=v_user;
 if v_email is null then raise exception 'Your account email could not be verified'; end if;
 select * into v_invite from public.uiu_household_invites
 where token_hash=encode(digest(coalesce(p_token,''),'sha256'),'hex') and accepted_at is null and expires_at>now()
 for update;
 if v_invite.id is null then raise exception 'This invitation is invalid, expired or already used'; end if;
 perform pg_advisory_xact_lock(hashtext(v_invite.household_id::text));
 if lower(v_invite.email)<>v_email then raise exception 'Sign in using the email address that received this invitation'; end if;
 if exists(select 1 from public.household_members where user_id=v_user) then raise exception 'This account is already connected to a household'; end if;
 select count(*) into v_count from public.household_members where household_id=v_invite.household_id;
 if v_count>=6 then raise exception 'This household has reached its six-member limit'; end if;
 insert into public.household_members(household_id,user_id,role) values(v_invite.household_id,v_user,v_invite.role);
 update public.uiu_household_invites set accepted_at=now() where id=v_invite.id;
 return v_invite.household_id;
end; $$;
revoke all on function public.accept_useitup_invite(text) from public;
grant execute on function public.accept_useitup_invite(text) to authenticated;

create or replace function public.remove_useitup_household_member(p_user_id uuid)
returns boolean language plpgsql security definer set search_path=public
as $$
declare v_household uuid; v_role text;
begin
 if auth.uid() is null then raise exception 'Sign in is required'; end if;
 select household_id into v_household from public.household_members where user_id=auth.uid() and role='owner' limit 1;
 if v_household is null then raise exception 'Only the household owner can remove a member'; end if;
 select role into v_role from public.household_members where household_id=v_household and user_id=p_user_id;
 if v_role is null then return false; end if;
 if v_role='owner' or p_user_id=auth.uid() then raise exception 'The household owner cannot be removed here'; end if;
 delete from public.household_members where household_id=v_household and user_id=p_user_id;
 return true;
end; $$;
revoke all on function public.remove_useitup_household_member(uuid) from public;
grant execute on function public.remove_useitup_household_member(uuid) to authenticated;

-- Shared profile display: users can see profile names only for their own household.
create or replace function public.can_view_useitup_profile(p_user_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
 select p_user_id=auth.uid() or exists(
  select 1 from public.household_members mine join public.household_members theirs on theirs.household_id=mine.household_id
  where mine.user_id=auth.uid() and theirs.user_id=p_user_id
 ); $$;
revoke all on function public.can_view_useitup_profile(uuid) from public;
grant execute on function public.can_view_useitup_profile(uuid) to authenticated;
drop policy if exists "profile_select_own" on public.profiles;
drop policy if exists "profile_select_household" on public.profiles;
create policy "profile_select_household" on public.profiles for select to authenticated using(public.can_view_useitup_profile(id));

-- Plus entitlement is household-scoped. Trial expiry never initiates a payment.
create or replace function public.has_useitup_plus()
returns boolean language sql stable security definer set search_path=public
as $$
 select exists(
  select 1 from public.household_members hm join public.uiu_memberships m on m.household_id=hm.household_id
  where hm.user_id=auth.uid() and (
    (m.status='trialing' and m.trial_ends_at>now()) or
    (m.status in ('active','cancelled') and m.paid_through>now())
  )
 ); $$;
revoke all on function public.has_useitup_plus() from public;
grant execute on function public.has_useitup_plus() to authenticated;

-- Three free AI scans per user per calendar month. Plus has an expanded soft cap of 100.
create table if not exists public.uiu_ai_scan_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_start date not null,
  scan_count integer not null default 0 check(scan_count>=0),
  updated_at timestamptz not null default now(),
  primary key(user_id,month_start)
);
alter table public.uiu_ai_scan_usage enable row level security;

create or replace function public.consume_useitup_ai_scan()
returns table(allowed boolean,remaining integer,plus boolean)
language plpgsql security definer set search_path=public
as $$
declare v_user uuid; v_plus boolean; v_limit integer; v_month date; v_count integer; v_allowed boolean := false;
begin
 v_user:=auth.uid(); if v_user is null then raise exception 'Sign in is required'; end if;
 v_plus:=public.has_useitup_plus(); v_limit:=case when v_plus then 100 else 3 end;
 v_month:=date_trunc('month',now() at time zone 'Australia/Melbourne')::date;
 insert into public.uiu_ai_scan_usage(user_id,month_start,scan_count) values(v_user,v_month,1)
 on conflict(user_id,month_start) do update set scan_count=uiu_ai_scan_usage.scan_count+1,updated_at=now()
 where uiu_ai_scan_usage.scan_count<v_limit
 returning scan_count into v_count;
 -- FOUND is true only when a scan slot was actually consumed. Without this
 -- flag, a user already at the limit would keep receiving allowed=true.
 v_allowed := found;
 if not v_allowed then
   select scan_count into v_count from public.uiu_ai_scan_usage where user_id=v_user and month_start=v_month;
 end if;
 return query select v_allowed,greatest(0,v_limit-coalesce(v_count,0)),v_plus;
end; $$;
revoke all on function public.consume_useitup_ai_scan() from public;
grant execute on function public.consume_useitup_ai_scan() to authenticated;

-- Shared weekly meal plans and household budget targets.
create table if not exists public.uiu_meal_plans (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id) on delete cascade,
 planned_for date not null,
 meal_type text not null check(meal_type in ('Breakfast','Lunch','Dinner')),
 meal_name text not null check(length(trim(meal_name)) between 1 and 120),
 servings integer not null default 2 check(servings between 1 and 12),
 estimated_cost_aud numeric(10,2) not null default 0 check(estimated_cost_aud>=0),
 notes text,
 created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now()
);
create index if not exists uiu_meal_plans_household_date_idx on public.uiu_meal_plans(household_id,planned_for);
alter table public.uiu_meal_plans enable row level security;
drop policy if exists "uiu_meals_select" on public.uiu_meal_plans;
create policy "uiu_meals_select" on public.uiu_meal_plans for select to authenticated using(public.is_household_member(household_id));
drop policy if exists "uiu_meals_insert" on public.uiu_meal_plans;
create policy "uiu_meals_insert" on public.uiu_meal_plans for insert to authenticated with check(public.is_household_member(household_id) and created_by=auth.uid());
drop policy if exists "uiu_meals_update" on public.uiu_meal_plans;
create policy "uiu_meals_update" on public.uiu_meal_plans for update to authenticated using(public.is_household_member(household_id)) with check(public.is_household_member(household_id));
drop policy if exists "uiu_meals_delete" on public.uiu_meal_plans;
create policy "uiu_meals_delete" on public.uiu_meal_plans for delete to authenticated using(public.is_household_member(household_id));
grant select,insert,update,delete on public.uiu_meal_plans to authenticated;

create table if not exists public.uiu_household_settings (
 household_id uuid primary key references public.households(id) on delete cascade,
 weekly_grocery_budget_aud numeric(10,2) not null default 0 check(weekly_grocery_budget_aud>=0),
 updated_by uuid references auth.users(id),
 updated_at timestamptz not null default now()
);
alter table public.uiu_household_settings enable row level security;
drop policy if exists "uiu_household_settings_select" on public.uiu_household_settings;
create policy "uiu_household_settings_select" on public.uiu_household_settings for select to authenticated using(public.is_household_member(household_id));
drop policy if exists "uiu_household_settings_insert" on public.uiu_household_settings;
create policy "uiu_household_settings_insert" on public.uiu_household_settings for insert to authenticated with check(public.is_household_member(household_id) and updated_by=auth.uid());
drop policy if exists "uiu_household_settings_update" on public.uiu_household_settings;
create policy "uiu_household_settings_update" on public.uiu_household_settings for update to authenticated using(public.is_household_member(household_id)) with check(public.is_household_member(household_id) and updated_by=auth.uid());
grant select,insert,update on public.uiu_household_settings to authenticated;

-- Private original photos: household-scoped rows, signed short-lived URLs in the app.
create table if not exists public.kitchen_scans (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id) on delete cascade,
 scanned_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
 scanned_by_name text not null default 'Household member',
 location text not null default 'Kitchen' check(location in ('Fridge','Pantry','Freezer','Kitchen')),
 photo_url text,
 image_path text,
 created_at timestamptz not null default now()
);
alter table public.kitchen_scans add column if not exists photo_url text;
alter table public.kitchen_scans add column if not exists image_path text;
create index if not exists kitchen_scans_household_created_idx on public.kitchen_scans(household_id,created_at desc);
alter table public.kitchen_scans enable row level security;
drop policy if exists "kitchen_scans_select_household" on public.kitchen_scans;
create policy "kitchen_scans_select_household" on public.kitchen_scans for select to authenticated using(public.is_household_member(household_id));
drop policy if exists "kitchen_scans_insert_owner" on public.kitchen_scans;
create policy "kitchen_scans_insert_owner" on public.kitchen_scans for insert to authenticated with check(public.is_household_member(household_id) and scanned_by=auth.uid());
drop policy if exists "kitchen_scans_delete_owner" on public.kitchen_scans;
create policy "kitchen_scans_delete_owner" on public.kitchen_scans for delete to authenticated using(public.is_household_member(household_id) and scanned_by=auth.uid());
grant select,insert,delete on public.kitchen_scans to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('uiu-images','uiu-images',false,8388608,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=8388608,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
-- Remove legacy policies discovered in the existing project. In particular,
-- the old public-read policy would otherwise keep stored kitchen photos
-- readable without household membership even after the bucket is made private.
drop policy if exists "uiu_images_public_read" on storage.objects;
drop policy if exists "uiu_images_delete_own_kitchen_scans" on storage.objects;
drop policy if exists "uiu_images_user_delete" on storage.objects;
drop policy if exists "uiu_images_user_update" on storage.objects;
drop policy if exists "uiu_images_user_upload" on storage.objects;
drop policy if exists "uiu_images_member_read" on storage.objects;
create policy "uiu_images_member_read" on storage.objects for select to authenticated
 using(bucket_id='uiu-images' and (
   split_part(name,'/',1)=auth.uid()::text or exists(
    select 1 from public.kitchen_scans ks where ks.image_path=storage.objects.name and public.is_household_member(ks.household_id)
   )
 ));
drop policy if exists "uiu_images_owner_upload" on storage.objects;
create policy "uiu_images_owner_upload" on storage.objects for insert to authenticated
 with check(bucket_id='uiu-images' and split_part(name,'/',1)=auth.uid()::text);
drop policy if exists "uiu_images_owner_delete" on storage.objects;
create policy "uiu_images_owner_delete" on storage.objects for delete to authenticated
 using(bucket_id='uiu-images' and split_part(name,'/',1)=auth.uid()::text);

-- Duplicate-safe webhook receipts. The Edge Function uses service-role access only.
create table if not exists public.uiu_paypal_webhook_events (
 event_id text primary key,
 event_type text not null,
 received_at timestamptz not null default now()
);
alter table public.uiu_paypal_webhook_events enable row level security;
revoke all on public.uiu_paypal_webhook_events from anon,authenticated;

-- Enable Supabase Realtime for household-shared data so other signed-in devices refresh promptly.
do $$
declare t text;
begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['pantry_items','grocery_items','leftovers','uiu_meal_plans'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
    execute format('alter publication supabase_realtime add table public.%I',t);
   end if;
  end loop;
 end if;
end $$;

-- Grants for RPCs above.
grant usage on schema public to authenticated;

-- Refresh PostgREST so the new household RPCs are immediately visible.
NOTIFY pgrst, 'reload schema';

COMMIT;
