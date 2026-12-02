-- USE IT UP: Supabase database setup
-- Run this whole script in Supabase > SQL Editor > New query.
-- This creates household-scoped tables and enables Row Level Security.

create extension if not exists pgcrypto;

-- User profile, linked to Supabase Auth.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

-- A household is the privacy boundary for shared data.
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  quantity text,
  storage_location text not null default 'Fridge' check (storage_location in ('Fridge','Pantry','Freezer')),
  use_by date,
  storage_note text,
  emoji text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  quantity text,
  is_collected boolean not null default false,
  collected_by uuid references auth.users(id) on delete set null,
  added_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.leftovers (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  made_on date not null default current_date,
  storage_note text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

-- Security-definer helper avoids recursive RLS checks on household_members.
create or replace function public.is_household_member(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members hm
    where hm.household_id = p_household_id
      and hm.user_id = auth.uid()
  );
$$;

revoke all on function public.is_household_member(uuid) from public;
grant execute on function public.is_household_member(uuid) to authenticated;

-- Check creator status without requiring the not-yet-created membership row.
create or replace function public.is_household_creator(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.households h
    where h.id = p_household_id and h.created_by = auth.uid()
  );
$$;

revoke all on function public.is_household_creator(uuid) from public;
grant execute on function public.is_household_creator(uuid) to authenticated;

-- Create a profile automatically whenever someone registers.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_use_it_up on auth.users;
create trigger on_auth_user_created_use_it_up
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Enable RLS on every user-data table.
alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.pantry_items enable row level security;
alter table public.grocery_items enable row level security;
alter table public.leftovers enable row level security;

-- Profiles: a user can read/update only their own profile.
drop policy if exists "profile_select_own" on public.profiles;
create policy "profile_select_own" on public.profiles
for select to authenticated using (id = auth.uid());

drop policy if exists "profile_update_own" on public.profiles;
create policy "profile_update_own" on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Households: only members can read; signed-in users can create their own.
drop policy if exists "household_select_member" on public.households;
create policy "household_select_member" on public.households
for select to authenticated using (public.is_household_member(id));

drop policy if exists "household_insert_creator" on public.households;
create policy "household_insert_creator" on public.households
for insert to authenticated with check (created_by = auth.uid());

drop policy if exists "household_update_owner" on public.households;
create policy "household_update_owner" on public.households
for update to authenticated
using (exists (
  select 1 from public.household_members hm
  where hm.household_id = id and hm.user_id = auth.uid() and hm.role = 'owner'
))
with check (exists (
  select 1 from public.household_members hm
  where hm.household_id = id and hm.user_id = auth.uid() and hm.role = 'owner'
));

-- Memberships: members can see the household roster. A new household creator
-- can add themselves as its first owner. Existing owners can add members later
-- through a controlled invitation flow that we will build next.
drop policy if exists "members_select_same_household" on public.household_members;
create policy "members_select_same_household" on public.household_members
for select to authenticated using (public.is_household_member(household_id));

drop policy if exists "members_insert_self_as_owner" on public.household_members;
create policy "members_insert_self_as_owner" on public.household_members
for insert to authenticated with check (
  user_id = auth.uid()
  and role = 'owner'
  and public.is_household_creator(household_id)
);

-- Pantry items: household members can collaborate on their own household's stock.
drop policy if exists "pantry_select_household" on public.pantry_items;
create policy "pantry_select_household" on public.pantry_items
for select to authenticated using (public.is_household_member(household_id));

drop policy if exists "pantry_insert_household" on public.pantry_items;
create policy "pantry_insert_household" on public.pantry_items
for insert to authenticated with check (public.is_household_member(household_id) and created_by = auth.uid());

drop policy if exists "pantry_update_household" on public.pantry_items;
create policy "pantry_update_household" on public.pantry_items
for update to authenticated using (public.is_household_member(household_id))
with check (public.is_household_member(household_id));

drop policy if exists "pantry_delete_household" on public.pantry_items;
create policy "pantry_delete_household" on public.pantry_items
for delete to authenticated using (public.is_household_member(household_id));

-- Grocery list: household members can add, tick off, untick and remove items.
drop policy if exists "grocery_select_household" on public.grocery_items;
create policy "grocery_select_household" on public.grocery_items
for select to authenticated using (public.is_household_member(household_id));

drop policy if exists "grocery_insert_household" on public.grocery_items;
create policy "grocery_insert_household" on public.grocery_items
for insert to authenticated with check (
  public.is_household_member(household_id) and added_by = auth.uid()
);

drop policy if exists "grocery_update_household" on public.grocery_items;
create policy "grocery_update_household" on public.grocery_items
for update to authenticated using (public.is_household_member(household_id))
with check (public.is_household_member(household_id));

drop policy if exists "grocery_delete_household" on public.grocery_items;
create policy "grocery_delete_household" on public.grocery_items
for delete to authenticated using (public.is_household_member(household_id));

-- Leftovers: visible and editable only inside the household.
drop policy if exists "leftovers_select_household" on public.leftovers;
create policy "leftovers_select_household" on public.leftovers
for select to authenticated using (public.is_household_member(household_id));

drop policy if exists "leftovers_insert_household" on public.leftovers;
create policy "leftovers_insert_household" on public.leftovers
for insert to authenticated with check (
  public.is_household_member(household_id) and created_by = auth.uid()
);

drop policy if exists "leftovers_update_household" on public.leftovers;
create policy "leftovers_update_household" on public.leftovers
for update to authenticated using (public.is_household_member(household_id))
with check (public.is_household_member(household_id));

drop policy if exists "leftovers_delete_household" on public.leftovers;
create policy "leftovers_delete_household" on public.leftovers
for delete to authenticated using (public.is_household_member(household_id));

-- Grant table access to signed-in users; RLS above restricts which rows they see.
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.households to authenticated;
grant select, insert, update, delete on public.household_members to authenticated;
grant select, insert, update, delete on public.pantry_items to authenticated;
grant select, insert, update, delete on public.grocery_items to authenticated;
grant select, insert, update, delete on public.leftovers to authenticated;
