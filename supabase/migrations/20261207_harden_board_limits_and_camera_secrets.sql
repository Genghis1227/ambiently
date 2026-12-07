-- Migration: 20261207_harden_board_limits_and_camera_secrets.sql
-- Ambiently (dashboard.trinhism.com)
--
-- 1. Serializes concurrent per-board quota checks in `private.check_board_limits()` using
--    `pg_advisory_xact_lock` on sorted board IDs so parallel transactions cannot overshoot the
--    100 MB board storage cap or 50-member limit under READ COMMITTED.
-- 2. Extends `private.strip_plex_tokens_from_config()` to strip `username`/`password` from
--    `services[*]` and credential keys from `cameras[*]` inside `public.widgets.config`.

create schema if not exists private;
revoke all on schema private from public;

create or replace function private.check_board_limits() returns trigger
language plpgsql set search_path = '' as $$
declare
  board_column text := case when tg_table_name = 'dashboards' then 'id' else 'dashboard_id' end;
  boards text[];
  board text;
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

revoke all on function private.check_board_limits() from public, anon;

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

revoke all on function private.strip_plex_tokens_from_config() from public, anon;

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
