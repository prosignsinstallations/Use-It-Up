-- Allow the authenticated Edge Function's service-role client to inspect
-- and remove an unaccepted invite when Auth user creation fails.
grant select, delete on table public.uiu_household_invites to service_role;
