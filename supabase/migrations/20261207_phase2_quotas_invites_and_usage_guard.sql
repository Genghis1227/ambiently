-- Migration: 20261207_phase2_quotas_invites_and_usage_guard.sql
-- Ambiently (dashboard.trinhism.com)
-- Idempotent Phase 2 database hardening:
-- 1. Lowers `private.board_limit_bytes()` from 100 MB to 25 MB.
-- 2. Trims any oversized `public.dashboards.title` values and adds `check (char_length(title) <= 120)`.
-- 3. Adds `limit 50` to `public.get_my_invitations()`.
-- 4. Enforces a cap of at most 20 pending (`accepted_at is null`) invitations per recipient email
--    across all boards inside `private.check_board_limits()`, returning HTTP 429 cleanly.
-- 5. Adds a defense-in-depth authorization guard inside `private.board_usage(target)` so
--    authenticated callers can only inspect usage for boards they can read.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- 1. Trim existing titles longer than 120 chars and enforce length constraint
update public.dashboards
  set title = left(title, 120)
  where char_length(title) > 120;

alter table public.dashboards drop constraint if exists dashboards_title_length_check;
alter table public.dashboards add constraint dashboards_title_length_check
  check (char_length(title) <= 120);

-- 2. Bound invitation inbox query to 50 rows
create or replace function public.get_my_invitations()
returns table (id uuid, role text, accepted_at timestamp with time zone, board_title text, owner_email text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.role, m.accepted_at, d.title, u.email::text
  from public.dashboard_members m
  join public.dashboards d on d.id = m.dashboard_id
  join auth.users u on u.id = d.user_id
  where private.is_me(m.user_id, m.email)
  and d.user_id <> auth.uid()
  order by m.created_at
  limit 50
$$;

revoke all on function public.get_my_invitations() from public, anon;
grant execute on function public.get_my_invitations() to authenticated;

-- 3. Lower per-board quota to 25 MB and define per-recipient pending invitation cap (20)
create or replace function private.board_limit_bytes() returns bigint
language sql immutable set search_path = '' as $$ select (25 * 1024 * 1024)::bigint $$;

create or replace function private.recipient_pending_invite_limit() returns bigint
language sql immutable set search_path = '' as $$ select 20::bigint $$;

create or replace function private.count_pending_invitations_for_email(target_email text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare
  pending_count bigint;
begin
  if (current_user = 'authenticated' or pg_catalog.current_setting('role', true) = 'authenticated')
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

-- 4. Defense-in-depth authorization guard on private.board_usage(target)
create or replace function private.board_usage(target text, out bytes bigint, out members bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  t text;
  part bigint;
begin
  if (current_user = 'authenticated' or pg_catalog.current_setting('role', true) = 'authenticated')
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

-- 5. Enforce per-recipient pending invitation cap (20) alongside per-board member & byte limits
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

revoke all on function private.board_limit_bytes() from public, anon;
revoke all on function private.recipient_pending_invite_limit() from public, anon;
revoke all on function private.count_pending_invitations_for_email(text) from public, anon;
revoke all on function private.board_usage(text) from public, anon;
revoke all on function private.check_board_limits() from public, anon;
grant execute on function private.board_limit_bytes() to authenticated;
grant execute on function private.recipient_pending_invite_limit() to authenticated;
grant execute on function private.count_pending_invitations_for_email(text) to authenticated;
grant execute on function private.board_usage(text) to authenticated;
