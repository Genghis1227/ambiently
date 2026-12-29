-- Supabase Schema for Ambiently (dashboard.trinhism.com)
-- Multi-Tenant & Multi-User Collaboration Schema
--
-- Safe to run more than once, on a new project or over any earlier version of this file.
-- Run supabase/security-check.sql afterwards to confirm the result.

create extension if not exists "uuid-ossp";

-- 1. Dashboards Table
create table if not exists public.dashboards (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  title text not null default 'Ambiently Command Center',
  settings jsonb not null default '{}'::jsonb,
  invite_code text unique,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  deleted_at timestamp with time zone
);

alter table public.dashboards add column if not exists invite_code text unique;
update public.dashboards set title = left(title, 120) where char_length(title) > 120;
alter table public.dashboards drop constraint if exists dashboards_title_length_check;
alter table public.dashboards add constraint dashboards_title_length_check
  check (char_length(title) <= 120);

-- 2. Dashboard Members (Multi-User Collaboration)
-- A row is an invitation until the invited person sets accepted_at. Only then does it grant access.
create table if not exists public.dashboard_members (
  id uuid primary key default uuid_generate_v4(),
  dashboard_id text references public.dashboards(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade,
  email text,
  role text check (role in ('owner', 'editor', 'viewer')) default 'editor',
  accepted_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.dashboard_members add column if not exists accepted_at timestamp with time zone;

-- Emails are stored lowercase and trimmed, once per board, so they compare exactly
update public.dashboard_members set email = lower(trim(email)) where email is not null and email <> lower(trim(email));
delete from public.dashboard_members
  where email is null
     or trim(email) = ''
     or role not in ('editor', 'viewer')
     or (user_id is not null and user_id::text = dashboard_id);
delete from public.dashboard_members a using public.dashboard_members b
  where a.dashboard_id = b.dashboard_id
  and a.email = b.email
  and (a.created_at, a.id) > (b.created_at, b.id);

-- Backfill user_id for legacy accepted memberships so account deletion cascades cleanly
update public.dashboard_members m
set user_id = u.id
from auth.users u
where m.user_id is null
  and m.accepted_at is not null
  and u.email_confirmed_at is not null
  and lower(u.email) = m.email
  and u.id::text <> m.dashboard_id;

create unique index if not exists dashboard_members_board_email_key on public.dashboard_members (dashboard_id, email);
create index if not exists dashboard_members_email_idx on public.dashboard_members (email);
create index if not exists dashboard_members_user_id_idx on public.dashboard_members (user_id);

alter table public.dashboard_members drop constraint if exists dashboard_members_identity_check;
alter table public.dashboard_members add constraint dashboard_members_identity_check
  check (
    email is not null
    and role in ('editor', 'viewer')
    and (user_id is null or user_id::text <> dashboard_id)
  );
alter table public.dashboard_members drop constraint if exists dashboard_members_email_lowercase;
alter table public.dashboard_members add constraint dashboard_members_email_lowercase
  check (email = lower(trim(email)) and email <> '');

-- 3. Tabs Table
create table if not exists public.tabs (
  id text not null,
  dashboard_id text references public.dashboards(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  name text not null,
  icon text default 'LayoutGrid',
  layout_mode text default 'grid',
  order_index integer default 0,
  auto_rotate_duration_sec integer default 30,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  deleted_at timestamp with time zone,
  primary key (dashboard_id, id)
);

alter table public.tabs add column if not exists dashboard_id text references public.dashboards(id) on delete cascade;

-- 4. Widgets Table
create table if not exists public.widgets (
  id text not null,
  dashboard_id text references public.dashboards(id) on delete cascade not null,
  tab_id text,
  user_id uuid references auth.users(id) on delete cascade not null,
  type text not null,
  title text not null,
  grid_pos jsonb not null default '{}'::jsonb,
  freeform_pos jsonb not null default '{}'::jsonb,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  deleted_at timestamp with time zone,
  primary key (dashboard_id, id)
);

alter table public.widgets add column if not exists dashboard_id text references public.dashboards(id) on delete cascade;
alter table public.widgets drop constraint if exists widgets_tab_id_fkey;

-- 5. Sticky Notes Table
create table if not exists public.notes (
  id text not null,
  dashboard_id text references public.dashboards(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  tab_id text,
  widget_id text,
  title text,
  content text default '',
  is_checklist boolean default false,
  checklist_items jsonb default '[]'::jsonb,
  bg_color text default '#fef08a',
  font_size text default 'base',
  expires_at timestamp with time zone,
  archived_at timestamp with time zone,
  freeform_pos jsonb default '{}'::jsonb,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  deleted_at timestamp with time zone,
  primary key (dashboard_id, id)
);

alter table public.notes add column if not exists dashboard_id text references public.dashboards(id) on delete cascade;

-- 5b. Household Profiles Table (Global Household Profile & Avatar Engine)
create table if not exists public.household_profiles (
  id text not null,
  dashboard_id text references public.dashboards(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  name text not null,
  role text check (role in ('parent', 'kid')) not null default 'kid',
  color text not null default '#6B8E7B',
  avatar_data_url text,
  emoji text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  deleted_at timestamp with time zone,
  primary key (dashboard_id, id)
);

create index if not exists household_profiles_dashboard_updated_idx on public.household_profiles (dashboard_id, updated_at desc);

-- Every account starts with the same default ids (such as tab-corkboard), so a row is identified by
-- board and id together. With id alone, the second account to sync was refused.
do $$
declare
  t text;
begin
  foreach t in array array['tabs', 'widgets', 'notes'] loop
    execute format(
      'insert into public.dashboards (id, user_id)
       select distinct user_id::text, user_id from public.%I where dashboard_id is null
       on conflict (id) do nothing', t);
    execute format('update public.%I set dashboard_id = user_id::text where dashboard_id is null', t);
    execute format('alter table public.%I alter column dashboard_id set not null', t);

    if not exists (
      select 1
      from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
      where i.indrelid = format('public.%I', t)::regclass
      and i.indisprimary
      and a.attname = 'dashboard_id'
    ) then
      execute format('alter table public.%I drop constraint if exists %I', t, t || '_pkey');
      execute format('alter table public.%I add primary key (dashboard_id, id)', t);
    end if;
  end loop;
end $$;

create index if not exists tabs_dashboard_updated_idx on public.tabs (dashboard_id, updated_at desc);
create index if not exists widgets_dashboard_updated_idx on public.widgets (dashboard_id, updated_at desc);
create index if not exists notes_dashboard_updated_idx on public.notes (dashboard_id, updated_at desc);

-- 6. Access Helpers
-- These live outside the public schema so the API can't call them, and they run with search_path
-- set to empty so nothing a caller creates can stand in for the tables they read.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- The signed-in user's email, read from auth.users and only once confirmed. Claims inside a token
-- can be out of date, and the email on an unconfirmed account proves nothing.
create or replace function private.current_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

-- Once an invited member accepts, user_id is bound to their auth.users id and matching uses user_id
-- strictly so recycled emails or email changes can never silently inherit board access.
create or replace function private.is_me(member_user_id uuid, member_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when member_user_id is not null then member_user_id = auth.uid()
    else coalesce(member_email = private.current_email(), false)
  end
$$;

-- Binds dashboard_members.user_id to auth.uid() and stamps accepted_at server-side on first acceptance,
-- preventing accepted rows from staying orphaned on email or being reverted to pending.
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

drop trigger if exists bind_member_on_accept on public.dashboard_members;
create trigger bind_member_on_accept before update on public.dashboard_members
  for each row execute function private.bind_member_on_accept();

create or replace function private.dashboard_owner(target text) returns uuid
language sql stable security definer set search_path = '' as $$
  select d.user_id from public.dashboards d where d.id = target
$$;

create or replace function private.owns_dashboard(target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.dashboard_owner(target) = auth.uid(), false)
$$;

create or replace function private.can_read_dashboard(target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.owns_dashboard(target) or exists (
    select 1 from public.dashboard_members m
    where m.dashboard_id = target
    and m.accepted_at is not null
    and private.is_me(m.user_id, m.email)
  )
$$;

create or replace function private.can_edit_dashboard(target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.owns_dashboard(target) or exists (
    select 1 from public.dashboard_members m
    where m.dashboard_id = target
    and m.accepted_at is not null
    and m.role in ('owner', 'editor')
    and private.is_me(m.user_id, m.email)
  )
$$;

-- The boards that have invited the signed-in user, with what they need to decide. Before accepting
-- they can't read the board itself, so this is how they see whose invitation it is.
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

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
revoke all on function public.get_my_invitations() from public, anon;
grant execute on function public.get_my_invitations() to authenticated;

-- 7. Enable Row Level Security (RLS)
alter table public.dashboards enable row level security;
alter table public.dashboard_members enable row level security;
alter table public.tabs enable row level security;
alter table public.widgets enable row level security;
alter table public.notes enable row level security;
alter table public.household_profiles enable row level security;

-- Clear any legacy public invite codes so no board is exposed
update public.dashboards set invite_code = null where invite_code is not null;

-- Policies add up, so one left over from an earlier version or added by hand would widen access.
-- Remove every policy on these tables and rebuild the full set below.
do $$
declare
  p record;
begin
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
    and tablename in ('dashboards', 'dashboard_members', 'tabs', 'widgets', 'notes', 'household_profiles')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- 8. Row Level Security Policies (signed-in users only, no anonymous access)

-- A dashboard's id is its owner's user id, so nobody can claim an id ahead of its real owner
create policy "Owners manage dashboards" on public.dashboards
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and id = auth.uid()::text);

create policy "Members view shared dashboards" on public.dashboards
  for select to authenticated
  using (private.can_read_dashboard(id));

-- Owners invite and remove but can't accept on someone's behalf. Otherwise anyone who knew an email
-- address could pull that person's device onto their board and receive everything it syncs.
create policy "Owners view members" on public.dashboard_members
  for select to authenticated
  using (private.owns_dashboard(dashboard_id));

create policy "Owners invite members" on public.dashboard_members
  for insert to authenticated
  with check (
    private.owns_dashboard(dashboard_id)
    and accepted_at is null
    and user_id is null
    and email is not null
    and email <> private.current_email()
    and role in ('editor', 'viewer')
  );

create policy "Owners remove members" on public.dashboard_members
  for delete to authenticated
  using (private.owns_dashboard(dashboard_id));

create policy "Members view own membership" on public.dashboard_members
  for select to authenticated
  using (private.is_me(user_id, email));

create policy "Members accept invitations" on public.dashboard_members
  for update to authenticated
  using (not private.owns_dashboard(dashboard_id) and private.is_me(user_id, email) and accepted_at is null)
  with check (not private.owns_dashboard(dashboard_id) and private.is_me(user_id, email) and accepted_at is not null);

create policy "Members leave boards" on public.dashboard_members
  for delete to authenticated
  using (private.is_me(user_id, email));

-- Access to board content comes from the board, never from the user_id on a row, and that user_id
-- must stay the board's owner
do $$
declare
  t text;
begin
  foreach t in array array['tabs', 'widgets', 'notes', 'household_profiles'] loop
    execute format(
      'create policy "Members read %1$s" on public.%1$I
       for select to authenticated
       using (private.can_read_dashboard(dashboard_id))', t);
    execute format(
      'create policy "Editors add %1$s" on public.%1$I
       for insert to authenticated
       with check (private.can_edit_dashboard(dashboard_id) and user_id = private.dashboard_owner(dashboard_id))', t);
    execute format(
      'create policy "Editors change %1$s" on public.%1$I
       for update to authenticated
       using (private.can_edit_dashboard(dashboard_id))
       with check (private.can_edit_dashboard(dashboard_id) and user_id = private.dashboard_owner(dashboard_id))', t);
    execute format(
      'create policy "Editors delete %1$s" on public.%1$I
       for delete to authenticated
       using (private.can_edit_dashboard(dashboard_id))', t);
  end loop;
end $$;

-- 8b. Board Size Limits
-- Sign-up is open and every account gets a board. Without a limit, one account could fill the
-- database, and Supabase stops accepting writes for every board when a project runs out of space.
-- Signed-in users can't add rows that take a board past the size limit. Changes to existing rows get
-- 1 MB more, so moving or editing something on a board that is nearly full still works. A board
-- already over that (from before this limit) can still shrink, delete, and save edits that don't
-- add data. Work done in the SQL Editor or with the service_role key isn't limited. A refused save
-- comes back from the API as HTTP 413 with the message below.
-- To change a limit, edit the number in board_limit_bytes or board_limit_members below.
-- To see how big each board is:
--   select id, pg_size_pretty(u.bytes), u.members from public.dashboards, private.board_usage(id) u order by u.bytes desc;
create or replace function private.board_limit_bytes() returns bigint
language sql immutable set search_path = '' as $$ select (25 * 1024 * 1024)::bigint $$;

create or replace function private.board_limit_members() returns bigint
language sql immutable set search_path = '' as $$ select 50::bigint $$;

create or replace function private.recipient_pending_invite_limit() returns bigint
language sql immutable set search_path = '' as $$ select 20::bigint $$;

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

-- An expression adding up the space a row of a public table takes, for the given row alias: 24 bytes
-- for the row header, plus each column as stored (compressed). Sizing each column, not the whole row,
-- reads a large value's stored size without fetching it, so checking a board doesn't read its images
-- and notes from disk. Built from the table's columns, so a column added later is counted too.
create or replace function private.row_size_expression(table_name text, row_alias text) returns text
language sql stable set search_path = '' as $$
  select '24 + ' || string_agg(format('coalesce(pg_column_size(%I.%I), 0)', row_alias, a.attname), ' + ' order by a.attnum)
  from pg_catalog.pg_attribute a
  where a.attrelid = format('public.%I', table_name)::regclass and a.attnum > 0 and not a.attisdropped
$$;

-- Space a board's rows take on disk, and how many members and invitations it has. Each table is read
-- through its board index. Runs as its owner so the result doesn't depend on who is asking.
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
  -- Every table that holds board data. schema.sql, phase1_profiles_chores_meals.sql,
  -- kanban_boards_and_cards.sql and 20261117_board_limit_counts_every_table.sql all define this
  -- function with this same list, so re-running any of them, in any order, keeps every table under
  -- the board limit. A table that doesn't exist yet is skipped.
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

  -- 1. Member limit and per-recipient pending invitation cap on invitation insert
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

  -- Accepting an invitation binds user_id and accepted_at (+24 bytes); never block acceptance on legacy over-quota boards
  if tg_table_name = 'dashboard_members' and tg_op = 'UPDATE' then
    return null;
  end if;

  -- 2. The boards this statement made bigger. Every write is checked, however small: many small writes
  -- fill a board as surely as one big one. An update counts only if it grew the board. New values
  -- arrive uncompressed, so the new size is read from the table as stored, like the old size. Sizes
  -- are read per column, which doesn't fetch large values (see row_size_expression).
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

  -- 3. Whether those boards are now over the limit (serialized per board to prevent TOCTOU overshoot)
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

revoke all on function private.bind_member_on_accept() from public, anon, authenticated;
revoke all on function private.board_limit_bytes() from public, anon;
revoke all on function private.board_limit_members() from public, anon;
revoke all on function private.recipient_pending_invite_limit() from public, anon;
revoke all on function private.count_pending_invitations_for_email(text) from public, anon;
revoke all on function private.row_size_expression(text, text) from public, anon;
revoke all on function private.board_usage(text) from public, anon;
revoke all on function private.check_board_limits() from public, anon;
grant execute on function private.board_limit_bytes() to authenticated;
grant execute on function private.board_limit_members() to authenticated;
grant execute on function private.recipient_pending_invite_limit() to authenticated;
grant execute on function private.count_pending_invitations_for_email(text) to authenticated;
grant execute on function private.row_size_expression(text, text) to authenticated;
grant execute on function private.board_usage(text) to authenticated;

-- Checked once per statement, so a sync that writes many rows checks each board once
do $$
declare
  t text;
begin
  foreach t in array array['dashboards', 'dashboard_members', 'tabs', 'widgets', 'notes', 'household_profiles'] loop
    execute format('drop trigger if exists check_board_limits_insert on public.%I', t);
    execute format('drop trigger if exists check_board_limits_update on public.%I', t);
    execute format(
      'create trigger check_board_limits_insert after insert on public.%I
       referencing new table as new_rows
       for each statement execute function private.check_board_limits()', t);
    execute format(
      'create trigger check_board_limits_update after update on public.%I
       referencing old table as old_rows new table as new_rows
       for each statement execute function private.check_board_limits()', t);
  end loop;
end $$;

-- 8c. Board Revision Touch
-- Moves public.dashboards.updated_at whenever tabs, widgets or notes change, so devices can tell the
-- board changed with one small read instead of downloading every table. Once per statement, not per
-- row: a sync that saves 25 notes updates the board's row once, not 25 times. Each event has its own
-- trigger because a trigger with transition tables can only handle one.
create or replace function private.touch_dashboard_updated_at() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.dashboards d set updated_at = timezone('utc'::text, now())
    where d.id in (select n.dashboard_id from new_rows n);
  elsif tg_op = 'UPDATE' then
    update public.dashboards d set updated_at = timezone('utc'::text, now())
    where d.id in (select n.dashboard_id from new_rows n union select o.dashboard_id from old_rows o);
  else
    update public.dashboards d set updated_at = timezone('utc'::text, now())
    where d.id in (select o.dashboard_id from old_rows o);
  end if;
  return null;
end $$;

revoke all on function private.touch_dashboard_updated_at() from public, anon;

do $$
declare
  t text;
begin
  foreach t in array array['tabs', 'widgets', 'notes', 'household_profiles'] loop
    execute format('drop trigger if exists touch_dashboard_on_%1$I_change on public.%1$I', t);
    execute format('drop trigger if exists touch_dashboard_insert on public.%1$I', t);
    execute format('drop trigger if exists touch_dashboard_update on public.%1$I', t);
    execute format('drop trigger if exists touch_dashboard_delete on public.%1$I', t);
    execute format('drop trigger if exists touch_dashboard_on_%1$I_insert on public.%1$I', t);
    execute format('drop trigger if exists touch_dashboard_on_%1$I_update on public.%1$I', t);
    execute format('drop trigger if exists touch_dashboard_on_%1$I_delete on public.%1$I', t);
    execute format(
      'create trigger touch_dashboard_on_%1$I_insert after insert on public.%1$I
       referencing new table as new_rows
       for each statement execute function private.touch_dashboard_updated_at()', t);
    execute format(
      'create trigger touch_dashboard_on_%1$I_update after update on public.%1$I
       referencing old table as old_rows new table as new_rows
       for each statement execute function private.touch_dashboard_updated_at()', t);
    execute format(
      'create trigger touch_dashboard_on_%1$I_delete after delete on public.%1$I
       referencing old table as old_rows
       for each statement execute function private.touch_dashboard_updated_at()', t);
  end loop;
end $$;

drop function if exists private.touch_dashboard_from_transition();

-- 9. Table Permissions
-- Supabase grants every table to anon and authenticated by default, TRUNCATE included, and RLS doesn't
-- apply to TRUNCATE. Grant only what the app uses. Members can change accepted_at and nothing else.
revoke all on public.dashboards, public.dashboard_members, public.tabs, public.widgets, public.notes, public.household_profiles
  from public, anon, authenticated;
grant select, insert, update, delete on public.dashboards, public.tabs, public.widgets, public.notes, public.household_profiles
  to authenticated;
grant select, delete on public.dashboard_members to authenticated;
grant insert (dashboard_id, email, role) on public.dashboard_members to authenticated;
grant update (accepted_at) on public.dashboard_members to authenticated;

-- 10. Realtime Publications (Idempotent)
-- The app only listens to these tables, so the others stay out of the change feed
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;

  foreach t in array array['tabs', 'widgets', 'notes', 'household_profiles'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;

  foreach t in array array['dashboards', 'dashboard_members'] loop
    if exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;

-- 11. Keep Plex Tokens, Vault Credentials & Kiosk PIN Hashes Out of Shared Data
-- A Plex token in a saved photo link opens the whole Plex server to every household member and device,
-- and device-local Home Assistant / Wi-Fi / Kiosk PIN secrets belong strictly in local storage/db.vault.
create or replace function private.strip_plex_tokens_from_settings() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.settings::text ~* 'x-plex-token=' then
    new.settings := regexp_replace(
      regexp_replace(new.settings::text, '([?&])x-plex-token=[^&"\\#]*&', '\1', 'gi'),
      '[?&]x-plex-token=[^&"\\#]*', '', 'gi'
    )::jsonb;
  end if;
  if pg_catalog.jsonb_typeof(new.settings) = 'object' and (
    coalesce(new.settings->>'pinLockEnabled', 'false') = 'true'
    or (new.settings ? 'pinHash' and new.settings->'pinHash' <> 'null'::jsonb)
  ) then
    new.settings := new.settings || '{"pinLockEnabled": false, "pinHash": null}'::jsonb;
  end if;
  return new;
end $$;

create or replace function private.strip_plex_tokens_from_config() returns trigger
language plpgsql set search_path = '' as $$
declare
  cleaned_services jsonb;
  cleaned_cameras jsonb;
begin
  if new.config::text ~* 'x-plex-token=' then
    new.config := regexp_replace(
      regexp_replace(new.config::text, '([?&])x-plex-token=[^&"\\#]*&', '\1', 'gi'),
      '[?&]x-plex-token=[^&"\\#]*', '', 'gi'
    )::jsonb;
  end if;
  if pg_catalog.jsonb_typeof(new.config) = 'object' then
    if new.config ?| array['password', 'ssid', 'haAccessToken', 'accessToken', 'apiToken', 'bearerToken', 'serviceHeaders'] then
      new.config := new.config - array['password', 'ssid', 'haAccessToken', 'accessToken', 'apiToken', 'bearerToken', 'serviceHeaders'];
    end if;
    if pg_catalog.jsonb_typeof(new.config->'homeAssistant') = 'object' and (
      (new.config->'homeAssistant') ?| array['accessToken', 'haAccessToken', 'token', 'bearerToken', 'apiToken']
    ) then
      new.config := pg_catalog.jsonb_set(
        new.config,
        '{homeAssistant}',
        (new.config->'homeAssistant') - array['accessToken', 'haAccessToken', 'token', 'bearerToken', 'apiToken'],
        false
      );
    end if;
    if pg_catalog.jsonb_typeof(new.config->'services') = 'array' and exists (
      select 1
      from pg_catalog.jsonb_array_elements(new.config->'services') elem
      where pg_catalog.jsonb_typeof(elem) = 'object'
        and elem ?| array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
    ) then
      select pg_catalog.jsonb_agg(
        case
          when pg_catalog.jsonb_typeof(elem) = 'object' then
            elem - array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
          else elem
        end
      )
      into cleaned_services
      from pg_catalog.jsonb_array_elements(new.config->'services') elem;
      new.config := pg_catalog.jsonb_set(new.config, '{services}', coalesce(cleaned_services, '[]'::jsonb), false);
    end if;
    if pg_catalog.jsonb_typeof(new.config->'cameras') = 'array' and exists (
      select 1
      from pg_catalog.jsonb_array_elements(new.config->'cameras') elem
      where pg_catalog.jsonb_typeof(elem) = 'object'
        and elem ?| array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
    ) then
      select pg_catalog.jsonb_agg(
        case
          when pg_catalog.jsonb_typeof(elem) = 'object' then
            elem - array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
          else elem
        end
      )
      into cleaned_cameras
      from pg_catalog.jsonb_array_elements(new.config->'cameras') elem;
      new.config := pg_catalog.jsonb_set(new.config, '{cameras}', coalesce(cleaned_cameras, '[]'::jsonb), false);
    end if;
  end if;
  return new;
end $$;

revoke all on function private.strip_plex_tokens_from_settings() from public, anon;
revoke all on function private.strip_plex_tokens_from_config() from public, anon;

-- Only when settings or config is written, so other updates (like the updated_at touch in 8c) don't
-- read a large value from disk and search it
drop trigger if exists strip_plex_tokens on public.dashboards;
create trigger strip_plex_tokens before insert or update of settings on public.dashboards
  for each row execute function private.strip_plex_tokens_from_settings();

drop trigger if exists strip_plex_tokens on public.widgets;
create trigger strip_plex_tokens before insert or update of config on public.widgets
  for each row execute function private.strip_plex_tokens_from_config();

-- Clean what is already stored. Each update runs through the trigger above.
update public.dashboards set settings = settings
where settings::text ~* 'x-plex-token='
   or (pg_catalog.jsonb_typeof(settings) = 'object' and (
     coalesce(settings->>'pinLockEnabled', 'false') = 'true'
     or (settings ? 'pinHash' and settings->'pinHash' <> 'null'::jsonb)
   ));
update public.widgets set config = config
where config::text ~* 'x-plex-token='
   or (pg_catalog.jsonb_typeof(config) = 'object' and (
     config ?| array['password', 'ssid', 'haAccessToken', 'accessToken', 'apiToken', 'bearerToken', 'serviceHeaders']
     or (
       pg_catalog.jsonb_typeof(config->'homeAssistant') = 'object'
       and (config->'homeAssistant') ?| array['accessToken', 'haAccessToken', 'token', 'bearerToken', 'apiToken']
     )
     or exists (
       select 1
       from pg_catalog.jsonb_array_elements(
         case when pg_catalog.jsonb_typeof(config->'services') = 'array' then config->'services' else '[]'::jsonb end
       ) elem
       where pg_catalog.jsonb_typeof(elem) = 'object'
         and elem ?| array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
     )
     or exists (
       select 1
       from pg_catalog.jsonb_array_elements(
         case when pg_catalog.jsonb_typeof(config->'cameras') = 'array' then config->'cameras' else '[]'::jsonb end
       ) elem
       where pg_catalog.jsonb_typeof(elem) = 'object'
         and elem ?| array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
     )
   ));
