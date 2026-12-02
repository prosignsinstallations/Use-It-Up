-- Use It Up V11: food-saving log and household rewards
-- Run once in Supabase SQL Editor after the existing schema.sql has been applied.
-- Points are motivational only and have no cash/redemption value.

create table if not exists public.food_saving_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  event_type text not null check (event_type in ('used','donated')),
  description text not null,
  estimated_value numeric(10,2) not null default 0 check (estimated_value >= 0),
  event_date date not null default current_date,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.uiu_reward_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action text not null check (action in ('saved_food','donated_food','cooked_recipe')),
  description text not null,
  points integer not null check (points > 0),
  reference_key text not null,
  created_at timestamptz not null default now(),
  constraint uiu_reward_events_once unique (household_id,user_id,action,reference_key)
);

alter table public.food_saving_events enable row level security;
alter table public.uiu_reward_events enable row level security;

drop policy if exists "food_saving_select_household" on public.food_saving_events;
create policy "food_saving_select_household" on public.food_saving_events
for select to authenticated using (public.is_household_member(household_id));

drop policy if exists "food_saving_insert_household" on public.food_saving_events;
create policy "food_saving_insert_household" on public.food_saving_events
for insert to authenticated with check (
  public.is_household_member(household_id) and created_by = auth.uid()
);

drop policy if exists "food_saving_delete_creator" on public.food_saving_events;
create policy "food_saving_delete_creator" on public.food_saving_events
for delete to authenticated using (
  public.is_household_member(household_id) and created_by = auth.uid()
);

drop policy if exists "uiu_rewards_select_household" on public.uiu_reward_events;
create policy "uiu_rewards_select_household" on public.uiu_reward_events
for select to authenticated using (public.is_household_member(household_id));

grant select, insert, delete on public.food_saving_events to authenticated;
grant select on public.uiu_reward_events to authenticated;

create or replace function public.award_useitup_points(
  p_action text,
  p_description text,
  p_reference_key text
)
returns table(points_awarded integer,total_points bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_household_id uuid;
  v_points integer;
  v_total bigint;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required';
  end if;

  select hm.household_id into v_household_id
  from public.household_members hm
  where hm.user_id = auth.uid()
  order by hm.joined_at
  limit 1;

  if v_household_id is null then
    raise exception 'No household is connected to this account';
  end if;

  v_points := case p_action
    when 'saved_food' then 15
    when 'donated_food' then 25
    when 'cooked_recipe' then 20
    else null
  end;

  if v_points is null then
    raise exception 'This reward action is not recognised';
  end if;

  if coalesce(length(trim(p_description)),0) = 0 or coalesce(length(trim(p_reference_key)),0) = 0 then
    raise exception 'A description and reference are required';
  end if;

  insert into public.uiu_reward_events
    (household_id,user_id,action,description,points,reference_key)
  values
    (v_household_id,auth.uid(),p_action,left(trim(p_description),180),v_points,left(trim(p_reference_key),120))
  on conflict (household_id,user_id,action,reference_key) do nothing;

  if not found then
    v_points := 0;
  end if;

  select coalesce(sum(re.points),0) into v_total
  from public.uiu_reward_events re
  where re.household_id = v_household_id;

  return query select v_points,v_total;
end;
$$;

revoke all on function public.award_useitup_points(text,text,text) from public;
grant execute on function public.award_useitup_points(text,text,text) to authenticated;
