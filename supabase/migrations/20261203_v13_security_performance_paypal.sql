-- Use It Up V13: security hardening, policy performance and missing FK indexes.
-- Safe for the existing V12 database. Does not alter or delete user records.
begin;

-- Trigger-only SECURITY DEFINER functions must not be callable as Data API RPCs.
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.create_uiu_membership_for_new_user() from public, anon, authenticated;

-- The remaining SECURITY DEFINER functions are intentional authenticated app/RLS APIs.
-- They already validate auth.uid() and/or household ownership in their bodies.
revoke all on function public.accept_useitup_invite(text) from public, anon;
grant execute on function public.accept_useitup_invite(text) to authenticated;
revoke all on function public.award_useitup_points(text,text,text) from public, anon;
grant execute on function public.award_useitup_points(text,text,text) to authenticated;
revoke all on function public.can_view_useitup_profile(uuid) from public, anon;
grant execute on function public.can_view_useitup_profile(uuid) to authenticated;
revoke all on function public.consume_useitup_ai_scan() from public, anon;
grant execute on function public.consume_useitup_ai_scan() to authenticated;
revoke all on function public.create_useitup_invite(text,text,text) from public, anon;
grant execute on function public.create_useitup_invite(text,text,text) to authenticated;
revoke all on function public.ensure_useitup_household(text) from public, anon;
grant execute on function public.ensure_useitup_household(text) to authenticated;
revoke all on function public.has_useitup_plus() from public, anon;
grant execute on function public.has_useitup_plus() to authenticated;
revoke all on function public.is_household_creator(uuid) from public, anon;
grant execute on function public.is_household_creator(uuid) to authenticated;
revoke all on function public.is_household_member(uuid) from public, anon;
grant execute on function public.is_household_member(uuid) to authenticated;
revoke all on function public.remove_useitup_household_member(uuid) from public, anon;
grant execute on function public.remove_useitup_household_member(uuid) to authenticated;

-- A user belongs to one household. The live data was checked for duplicates
-- before adding this unique index; this also enforces the model going forward.
create unique index if not exists household_members_one_household_per_user_idx
  on public.household_members(user_id);

-- Remove duplicate/legacy kitchen scan policies. Keep one policy per operation.
drop policy if exists kitchen_scans_delete_own on public.kitchen_scans;
drop policy if exists kitchen_scans_member_insert on public.kitchen_scans;
drop policy if exists kitchen_scans_member_select on public.kitchen_scans;

-- Rebuild the live policies using init-plan-safe auth.uid() calls.
drop policy if exists food_saving_delete_creator on public.food_saving_events;
create policy food_saving_delete_creator on public.food_saving_events
  for delete to authenticated
  using (public.is_household_member(household_id) and created_by = (select auth.uid()));

drop policy if exists food_saving_insert_household on public.food_saving_events;
create policy food_saving_insert_household on public.food_saving_events
  for insert to authenticated
  with check (public.is_household_member(household_id) and created_by = (select auth.uid()));

drop policy if exists grocery_insert_household on public.grocery_items;
create policy grocery_insert_household on public.grocery_items
  for insert to authenticated
  with check (public.is_household_member(household_id) and added_by = (select auth.uid()));

drop policy if exists members_insert_self_as_owner on public.household_members;
create policy members_insert_self_as_owner on public.household_members
  for insert to authenticated
  with check (user_id = (select auth.uid()) and role = 'owner' and public.is_household_creator(household_id));

drop policy if exists household_insert_creator on public.households;
create policy household_insert_creator on public.households
  for insert to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists household_select_creator on public.households;
create policy household_select_creator on public.households
  for select to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists household_update_owner on public.households;
create policy household_update_owner on public.households
  for update to authenticated
  using (exists (select 1 from public.household_members hm where hm.household_id = households.id and hm.user_id = (select auth.uid()) and hm.role = 'owner'))
  with check (exists (select 1 from public.household_members hm where hm.household_id = households.id and hm.user_id = (select auth.uid()) and hm.role = 'owner'));

drop policy if exists kitchen_scans_delete_owner on public.kitchen_scans;
create policy kitchen_scans_delete_owner on public.kitchen_scans
  for delete to authenticated
  using (public.is_household_member(household_id) and scanned_by = (select auth.uid()));

drop policy if exists kitchen_scans_insert_owner on public.kitchen_scans;
create policy kitchen_scans_insert_owner on public.kitchen_scans
  for insert to authenticated
  with check (public.is_household_member(household_id) and scanned_by = (select auth.uid()));

drop policy if exists profile_update_own on public.profiles;
create policy profile_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists uiu_invites_owner_select on public.uiu_household_invites;
create policy uiu_invites_owner_select on public.uiu_household_invites
  for select to authenticated
  using (exists (select 1 from public.household_members hm where hm.household_id = uiu_household_invites.household_id and hm.user_id = (select auth.uid()) and hm.role = 'owner'));

drop policy if exists "Users can read their own membership" on public.uiu_memberships;
create policy "Users can read their own membership" on public.uiu_memberships
  for select to authenticated using (user_id = (select auth.uid()));

-- Index foreign-key columns that are not already covered by an index prefix.
create index if not exists food_saving_events_household_idx on public.food_saving_events(household_id);
create index if not exists food_saving_events_created_by_idx on public.food_saving_events(created_by);
create index if not exists grocery_items_household_idx on public.grocery_items(household_id);
create index if not exists grocery_items_added_by_idx on public.grocery_items(added_by);
create index if not exists grocery_items_collected_by_idx on public.grocery_items(collected_by);
create index if not exists households_created_by_idx on public.households(created_by);
create index if not exists kitchen_scans_scanned_by_idx on public.kitchen_scans(scanned_by);
create index if not exists leftovers_household_idx on public.leftovers(household_id);
create index if not exists leftovers_created_by_idx on public.leftovers(created_by);
create index if not exists pantry_items_household_idx on public.pantry_items(household_id);
create index if not exists pantry_items_created_by_idx on public.pantry_items(created_by);
create index if not exists uiu_household_invites_invited_by_idx on public.uiu_household_invites(invited_by);
create index if not exists uiu_household_settings_updated_by_idx on public.uiu_household_settings(updated_by);
create index if not exists uiu_meal_plans_created_by_idx on public.uiu_meal_plans(created_by);
create index if not exists uiu_reward_events_user_id_idx on public.uiu_reward_events(user_id);



-- Complete the init-plan optimization explicitly for every remaining policy.
drop policy if exists leftovers_insert_household on public.leftovers;
create policy leftovers_insert_household on public.leftovers for insert to authenticated
  with check (public.is_household_member(household_id) and created_by = (select auth.uid()));

drop policy if exists pantry_insert_household on public.pantry_items;
create policy pantry_insert_household on public.pantry_items for insert to authenticated
  with check (public.is_household_member(household_id) and created_by = (select auth.uid()));

drop policy if exists uiu_household_settings_insert on public.uiu_household_settings;
create policy uiu_household_settings_insert on public.uiu_household_settings for insert to authenticated
  with check (public.is_household_member(household_id) and updated_by = (select auth.uid()));

drop policy if exists uiu_household_settings_update on public.uiu_household_settings;
create policy uiu_household_settings_update on public.uiu_household_settings for update to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id) and updated_by = (select auth.uid()));

drop policy if exists uiu_meals_insert on public.uiu_meal_plans;
create policy uiu_meals_insert on public.uiu_meal_plans for insert to authenticated
  with check (public.is_household_member(household_id) and created_by = (select auth.uid()));

-- A single household SELECT policy avoids duplicate permissive-policy evaluation.
drop policy if exists household_select_creator on public.households;
drop policy if exists household_select_member on public.households;
create policy household_select_member on public.households for select to authenticated
  using (created_by = (select auth.uid()) or public.is_household_member(id));

-- Remove the duplicate legacy scan policy even if its earlier alias is present.
drop policy if exists kitchen_scans_delete_own on public.kitchen_scans;
drop policy if exists kitchen_scans_member_insert on public.kitchen_scans;
drop policy if exists kitchen_scans_member_select on public.kitchen_scans;

-- One membership SELECT policy: household members can view their household's plan.
drop policy if exists "Users can read their own membership" on public.uiu_memberships;
drop policy if exists uiu_membership_select_household on public.uiu_memberships;
create policy uiu_membership_select_household on public.uiu_memberships for select to authenticated
  using (public.is_household_member(household_id));


commit;
