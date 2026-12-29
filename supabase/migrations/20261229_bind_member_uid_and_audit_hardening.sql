-- Wave 2 Security Hardening Migration:
-- 1. Normalizes & trims dashboard_members.email and enforces non-empty lowercase trimmed email constraint.
-- 2. Backfills dashboard_members.user_id on existing accepted rows so auth.users ON DELETE CASCADE works.
-- 3. Adds BEFORE UPDATE trigger `bind_member_on_accept` to bind user_id := auth.uid() and stamp accepted_at
--    server-side on first acceptance, blocking timestamp tampering or reverting accepted rows to pending.
-- 4. Tightens `private.is_me` so accepted rows with bound user_id match strictly on user_id = auth.uid()
--    (preventing recycled-email or email-change inheritance) and restricts `Members accept invitations` policy
--    to pending rows (`accepted_at is null` -> `accepted_at is not null`).
-- 5. Replaces dead `current_user = 'authenticated'` checks inside SECURITY DEFINER helpers with `session_user`
--    and exempts `dashboard_members` UPDATE (invitation acceptance) from the 25 MB byte-quota trigger.
--
-- Safe to run multiple times on existing projects. Run supabase/security-check.sql afterwards.

-- 1. Clean & tighten dashboard_members email storage + backfill accepted user_id
update public.dashboard_members
set email = lower(trim(email))
where email is not null and email <> lower(trim(email));

delete from public.dashboard_members
where email is null
   or trim(email) = ''
   or role not in ('editor', 'viewer')
   or (user_id is not null and user_id::text = dashboard_id);

update public.dashboard_members m
set user_id = u.id
from auth.users u
where m.user_id is null
  and m.accepted_at is not null
  and u.email_confirmed_at is not null
  and lower(u.email) = m.email
  and u.id::text <> m.dashboard_id;

alter table public.dashboard_members drop constraint if exists dashboard_members_email_lowercase;
alter table public.dashboard_members add constraint dashboard_members_email_lowercase
  check (email = lower(trim(email)) and email <> '');

-- 2. Tighten private.is_me to bind strictly on user_id once accepted
create or replace function private.is_me(member_user_id uuid, member_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when member_user_id is not null then member_user_id = auth.uid()
    else coalesce(member_email = private.current_email(), false)
  end
$$;

-- 3. Bind user_id := auth.uid() and server-side accepted_at on first acceptance
create or replace function private.bind_member_on_accept() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_catalog.current_setting('role', true) is distinct from 'authenticated'
     and session_user is distinct from 'authenticated' then
    return new;
  end if;
  if old.accepted_at is not null or new.accepted_at is null then
    raise exception 'Invitations can only be accepted once' using errcode = '42501';
  end if;
  if auth.uid() is null then
    raise exception 'Authentication required to accept invitation' using errcode = '42501';
  end if;
  new.accepted_at := timezone('utc'::text, now());
  new.user_id := auth.uid();
  return new;
end $$;

revoke all on function private.bind_member_on_accept() from public, anon, authenticated;

drop trigger if exists bind_member_on_accept on public.dashboard_members;
create trigger bind_member_on_accept before update on public.dashboard_members
  for each row execute function private.bind_member_on_accept();

-- 4. Restrict acceptance RLS policy to pending -> accepted transitions
drop policy if exists "Members accept invitations" on public.dashboard_members;
create policy "Members accept invitations" on public.dashboard_members
  for update to authenticated
  using (not private.owns_dashboard(dashboard_id) and private.is_me(user_id, email) and accepted_at is null)
  with check (not private.owns_dashboard(dashboard_id) and private.is_me(user_id, email) and accepted_at is not null);

-- 5. Fix SECURITY DEFINER role checks (session_user instead of dead current_user = 'authenticated')
create or replace function private.count_pending_invitations_for_email(target_email text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare
  pending_count bigint;
begin
  if (session_user = 'authenticated' or pg_catalog.current_setting('role', true) = 'authenticated')
     and pg_catalog.pg_trigger_depth() = 0 then
    raise exception 'Not authorized to inspect invitation counts' using errcode = '42501';
  end if;
  select count(*)::bigint
  into pending_count
  from public.dashboard_members m
  where m.email = lower(trim(target_email))
    and m.accepted_at is null;
  return coalesce(pending_count, 0);
end $$;

create or replace function private.board_usage(target text, out bytes bigint, out members bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  t text;
  part bigint;
begin
  if (session_user = 'authenticated' or pg_catalog.current_setting('role', true) = 'authenticated')
     and not private.can_read_dashboard(target) then
    raise exception 'Not authorized to inspect board usage' using errcode = '42501';
  end if;
  bytes := 0;
  foreach t in array array[
    'dashboards', 'dashboard_members', 'tabs', 'widgets', 'notes',
    'household_profiles', 'chore_templates', 'chore_instances', 'wishlist_rewards', 'chore_trophies',
    'chore_ledger', 'chore_settings', 'meal_recipes', 'scheduled_meals', 'shopping_list_items',
    'meal_staples', 'meal_settings', 'kanban_boards', 'kanban_cards'
  ] loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('select sum(%s) from public.%I r where r.%I = $1',
        private.row_size_expression(t, 'r'), t, case when t = 'dashboards' then 'id' else 'dashboard_id' end)
        into part using target;
      bytes := bytes + coalesce(part, 0);
    end if;
  end loop;
  select count(*) into members from public.dashboard_members m where m.dashboard_id = target;
end $$;

-- 6. Exempt invitation acceptance updates from byte-quota checks on legacy over-quota boards
create or replace function private.check_board_limits() returns trigger
language plpgsql set search_path = '' as $$
declare
  board_column text := case when tg_table_name = 'dashboards' then 'id' else 'dashboard_id' end;
  boards text[];
  board text;
  recipient_emails text[];
  recipient_email text;
  usage record;
  allowed bigint := private.board_limit_bytes() + case when tg_op = 'UPDATE' then 1024 * 1024 else 0 end;
begin
  if current_user is distinct from 'authenticated' then
    return null;
  end if;

  if tg_table_name = 'dashboard_members' and tg_op = 'INSERT' then
    execute format('select array_agg(distinct %1$I order by %1$I) from new_rows', board_column) into boards;
    foreach board in array coalesce(boards, '{}') loop
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ambiently_board_limit:' || board));
      if (select count(*) from public.dashboard_members where dashboard_id = board) > private.board_limit_members() then
        raise sqlstate 'PGRST' using
          message = json_build_object(
            'code', 'board_members_full',
            'message', format('This board already has %s members and invitations, the most it can have.',
              private.board_limit_members()),
            'details', null,
            'hint', 'Remove a member or invitation first.')::text,
          detail = json_build_object('status', 413, 'headers', json_build_object())::text;
      end if;
    end loop;

    select array_agg(distinct lower(trim(r.email)) order by lower(trim(r.email)))
    into recipient_emails
    from new_rows r
    where r.accepted_at is null and r.email is not null;

    foreach recipient_email in array coalesce(recipient_emails, '{}') loop
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ambiently_recipient_invite_limit:' || recipient_email)
      );
      if private.count_pending_invitations_for_email(recipient_email) > private.recipient_pending_invite_limit() then
        raise sqlstate 'PGRST' using
          message = json_build_object(
            'code', 'recipient_invites_full',
            'message', format('This email already has %s pending board invitations, the most allowed at once.',
              private.recipient_pending_invite_limit()),
            'details', null,
            'hint', 'Wait for existing invitations to be accepted or declined before sending more.')::text,
          detail = json_build_object('status', 429, 'headers', json_build_object())::text;
      end if;
    end loop;
  end if;

  if tg_table_name = 'dashboard_members' and tg_op = 'UPDATE' then
    return null;
  end if;

  if tg_op = 'INSERT' then
    execute format('select array_agg(distinct %1$I order by %1$I) from new_rows', board_column) into boards;
  else
    execute format(
      'select array_agg(n.board order by n.board) from '
      || '(select r.%1$I as board, sum(%4$s) as size from new_rows r join public.%2$I t on %3$s group by 1) n '
      || 'left join (select r.%1$I as board, sum(%5$s) as size from old_rows r group by 1) o '
      || 'using (board) where n.size > coalesce(o.size, 0)',
      board_column, tg_table_name,
      case when tg_table_name in ('dashboards', 'dashboard_members') then 't.id = r.id'
           else 't.dashboard_id = r.dashboard_id and t.id = r.id' end,
      private.row_size_expression(tg_table_name, 't'),
      private.row_size_expression(tg_table_name, 'r')) into boards;
  end if;

  foreach board in array coalesce(boards, '{}') loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ambiently_board_limit:' || board));
    select * into usage from private.board_usage(board);
    if usage.bytes > allowed then
      raise sqlstate 'PGRST' using
        message = json_build_object(
          'code', 'board_full',
          'message', format('This board is full. It can hold up to %s MB, and this change would go over.',
            private.board_limit_bytes() / 1024 / 1024),
          'details', null,
          'hint', 'Remove some photos, wallpapers, images or notes, then sync again.')::text,
        detail = json_build_object('status', 413, 'headers', json_build_object())::text;
    end if;
  end loop;

  return null;
end $$;

revoke all on function private.count_pending_invitations_for_email(text) from public, anon;
revoke all on function private.board_usage(text) from public, anon;
revoke all on function private.check_board_limits() from public, anon;
grant execute on function private.count_pending_invitations_for_email(text) to authenticated;
grant execute on function private.board_usage(text) to authenticated;
grant execute on function private.is_me(uuid, text) to authenticated;
