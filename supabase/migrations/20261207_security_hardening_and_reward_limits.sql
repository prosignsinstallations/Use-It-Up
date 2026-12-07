-- Use It Up production security hardening
-- Mirrors the database changes applied on 7 December 2026.
alter function public.accept_useitup_invite(text) set search_path = '';
alter function public.award_useitup_points(text,text,text) set search_path = '';
alter function public.can_view_useitup_profile(uuid) set search_path = '';
alter function public.consume_useitup_ai_scan() set search_path = '';
alter function public.create_uiu_membership_for_new_user() set search_path = '';
alter function public.create_useitup_invite(text,text,text) set search_path = '';
alter function public.ensure_useitup_household(text) set search_path = '';
alter function public.handle_new_user() set search_path = '';
alter function public.has_useitup_plus() set search_path = '';
alter function public.is_household_creator(uuid) set search_path = '';
alter function public.is_household_member(uuid) set search_path = '';
alter function public.remove_useitup_household_member(uuid) set search_path = '';

create or replace function public.accept_useitup_invite(p_token text)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_user uuid; v_email text; v_invite public.uiu_household_invites%rowtype; v_count integer;
begin
  v_user:=auth.uid();
  if v_user is null then raise exception 'Sign in is required'; end if;
  select lower(u.email) into v_email from auth.users u where u.id=v_user;
  if v_email is null then raise exception 'Your account email could not be verified'; end if;
  select * into v_invite from public.uiu_household_invites i
  where i.token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex')
    and i.accepted_at is null and i.expires_at>now() for update;
  if v_invite.id is null then raise exception 'This invitation is invalid, expired or already used'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_invite.household_id::text));
  if lower(v_invite.email)<>v_email then raise exception 'Sign in using the email address that received this invitation'; end if;
  if exists(select 1 from public.household_members hm where hm.user_id=v_user) then raise exception 'This account is already connected to a household'; end if;
  select count(*) into v_count from public.household_members hm where hm.household_id=v_invite.household_id;
  if v_count>=6 then raise exception 'This household has reached its six-member limit'; end if;
  insert into public.household_members(household_id,user_id,role) values(v_invite.household_id,v_user,v_invite.role);
  update public.uiu_household_invites set accepted_at=now() where id=v_invite.id;
  return v_invite.household_id;
end;
$function$;

create or replace function public.award_useitup_points(p_action text,p_description text,p_reference_key text)
returns table(points_awarded integer,total_points bigint)
language plpgsql security definer set search_path = ''
as $function$
declare v_user uuid; v_household_id uuid; v_points integer; v_total bigint; v_daily_limit integer; v_today_count integer; v_reference text;
begin
  v_user:=auth.uid();
  if v_user is null then raise exception 'Sign in is required'; end if;
  select hm.household_id into v_household_id from public.household_members hm where hm.user_id=v_user order by hm.joined_at limit 1;
  if v_household_id is null then raise exception 'No household is connected to this account'; end if;
  v_points:=case p_action when 'saved_food' then 15 when 'donated_food' then 25 when 'cooked_recipe' then 20 else null end;
  if v_points is null then raise exception 'This reward action is not recognised'; end if;
  v_daily_limit:=case p_action when 'saved_food' then 5 when 'donated_food' then 3 when 'cooked_recipe' then 3 end;
  if coalesce(length(trim(p_description)),0)=0 or coalesce(length(trim(p_reference_key)),0)=0 then raise exception 'A description and reference are required'; end if;
  v_reference:=left(trim(p_reference_key),120);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_user::text||':'||p_action||':'||(now() at time zone 'Australia/Melbourne')::date::text));
  if exists(select 1 from public.uiu_reward_events re where re.household_id=v_household_id and re.user_id=v_user and re.action=p_action and re.reference_key=v_reference) then
    v_points:=0;
  else
    select count(*)::integer into v_today_count from public.uiu_reward_events re
    where re.household_id=v_household_id and re.user_id=v_user and re.action=p_action
      and re.created_at >= (date_trunc('day',now() at time zone 'Australia/Melbourne') at time zone 'Australia/Melbourne')
      and re.created_at < ((date_trunc('day',now() at time zone 'Australia/Melbourne')+interval '1 day') at time zone 'Australia/Melbourne');
    if v_today_count>=v_daily_limit then raise exception 'You have reached today’s reward limit for this activity. Your household can earn more tomorrow.'; end if;
    insert into public.uiu_reward_events(household_id,user_id,action,description,points,reference_key)
    values(v_household_id,v_user,p_action,left(trim(p_description),180),v_points,v_reference)
    on conflict(household_id,user_id,action,reference_key) do nothing;
    if not found then v_points:=0; end if;
  end if;
  select coalesce(sum(re.points),0) into v_total from public.uiu_reward_events re where re.household_id=v_household_id;
  return query select v_points,v_total;
end;
$function$;
