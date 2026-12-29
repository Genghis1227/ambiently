-- Read-only audit of the database's access rules, board limits, and revision triggers.
-- Run it in the Supabase SQL Editor after schema.sql and migrations. It changes nothing.
-- Every row returned is a problem, and no rows means every check passed.

with app_tables as (
  -- Every non-extension table in public (covers schema.sql, Phase 1 profiles/chores/meals, Kanban,
  -- and any future table, while running cleanly even before optional migrations are applied).
  select c.relname::text as name, c.oid as relid, c.relrowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and not exists (
    select 1 from pg_depend d
    where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'
  )
)

select 'RLS is off' as problem, t.name as detail
from app_tables t
where not t.relrowsecurity

union all
select 'RLS is on without any policy', t.name
from app_tables t
where t.relrowsecurity
and not exists (
  select 1 from pg_policies p
  where p.schemaname = 'public' and p.tablename = t.name
)

union all
select 'Policy applies to anonymous or all roles', tablename || ': ' || policyname
from pg_policies
where schemaname = 'public'
and tablename in (select name from app_tables)
and roles && array['public', 'anon']::name[]

union all
select 'Policy allows every row', tablename || ': ' || policyname
from pg_policies
where schemaname = 'public'
and tablename in (select name from app_tables)
and (lower(coalesce(qual, '')) in ('true', '(true)') or lower(coalesce(with_check, '')) in ('true', '(true)'))

union all
select 'Anonymous or public role has table access', table_name || ': ' || privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
and table_name in (select name from app_tables)
and grantee in ('anon', 'PUBLIC')

union all
select 'Signed-in role has more than it needs', table_name || ': ' || privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
and table_name in (select name from app_tables)
and grantee = 'authenticated'
and privilege_type not in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')

union all
select 'Members can update more than accepted_at', table_name || ': table-wide UPDATE'
from information_schema.role_table_grants
where table_schema = 'public'
and table_name = 'dashboard_members'
and grantee = 'authenticated'
and privilege_type = 'UPDATE'

union all
select 'Members can update more than accepted_at', table_name || ': column ' || column_name
from information_schema.column_privileges
where table_schema = 'public'
and table_name = 'dashboard_members'
and grantee = 'authenticated'
and privilege_type = 'UPDATE'
and column_name <> 'accepted_at'

union all
select 'Owners can insert arbitrary columns into dashboard_members', table_name || ': table-wide INSERT'
from information_schema.role_table_grants
where table_schema = 'public'
and table_name = 'dashboard_members'
and grantee = 'authenticated'
and privilege_type = 'INSERT'

union all
select 'Owners can insert arbitrary columns into dashboard_members', table_name || ': column ' || column_name
from information_schema.column_privileges
where table_schema = 'public'
and table_name = 'dashboard_members'
and grantee = 'authenticated'
and privilege_type = 'INSERT'
and column_name not in ('dashboard_id', 'email', 'role')

union all
select 'Function runs as its owner without a fixed search_path', n.nspname || '.' || p.proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private')
and p.prosecdef
and not coalesce(p.proconfig, array[]::text[]) && array['search_path=""', 'search_path=']

union all
select 'Anonymous users can run this function', n.nspname || '.' || p.proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private')
and p.prosecdef
and has_function_privilege('anon', p.oid, 'execute')

union all
select 'Private table or schema is in the realtime feed', tablename
from pg_publication_tables
where pubname = 'supabase_realtime'
and schemaname = 'public'
and tablename in ('dashboards', 'dashboard_members')

union all
select 'Rows are not identified by board and id', t.name
from app_tables t
where t.name not in ('dashboards', 'dashboard_members')
and not exists (
  select 1
  from pg_index i
  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where i.indrelid = t.relid
  and i.indisprimary
  and a.attname = 'dashboard_id'
)

union all
select 'Board size limit is missing or turned off', t.name || ': ' || e.event
from app_tables t
cross join (values ('insert'), ('update')) as e(event)
where not exists (
  select 1
  from pg_trigger tr
  where tr.tgrelid = t.relid
  and tr.tgname = 'check_board_limits_' || e.event
  and tr.tgenabled <> 'D'
)

union all
select 'Board size function does not count table', t.name
from app_tables t
where coalesce(pg_get_functiondef(to_regprocedure('private.board_usage(text)')), '') not like '%' || quote_literal(t.name) || '%'

union all
select 'Board revision touch trigger is missing or turned off', t.name || ': ' || e.event
from app_tables t
cross join (values ('insert'), ('update'), ('delete')) as e(event)
where t.name not in ('dashboards', 'dashboard_members')
and not exists (
  select 1
  from pg_trigger tr
  where tr.tgrelid = t.relid
  and tr.tgname = 'touch_dashboard_on_' || t.name || '_' || e.event
  and tr.tgenabled <> 'D'
)

union all
select 'Board revision touch function uses per-row state instead of transition tables', 'private.touch_dashboard_updated_at'
where coalesce(pg_get_functiondef(to_regprocedure('private.touch_dashboard_updated_at()')), '') not like '%new_rows%'

union all
select 'Legacy duplicate board revision trigger is still attached', t.name || ': ' || tr.tgname
from app_tables t
join pg_trigger tr on tr.tgrelid = t.relid and not tr.tgisinternal
where tr.tgname in (
  'touch_dashboard_on_' || t.name || '_change',
  'touch_dashboard_insert',
  'touch_dashboard_update',
  'touch_dashboard_delete'
)

union all
select 'Dashboard id does not match its owner', id
from public.dashboards
where id <> user_id::text and id <> 'default'

union all
select 'Plex token guard is missing or turned off', t.name
from (values ('dashboards'), ('widgets')) as t(name)
where not exists (
  select 1
  from pg_trigger tr
  where tr.tgrelid = to_regclass(format('public.%I', t.name))
  and tr.tgname = 'strip_plex_tokens'
  and tr.tgenabled <> 'D'
)

union all
select 'Secret-looking value stored in settings or widget config', 'dashboard ' || id
from public.dashboards
where settings::text ilike '%x-plex-token=%'
   or (jsonb_typeof(settings) = 'object' and settings ? 'pinHash' and settings->'pinHash' <> 'null'::jsonb)

union all
select 'Secret-looking value stored in settings or widget config', 'widget ' || dashboard_id || '/' || id
from public.widgets
where config::text ilike '%x-plex-token=%'
   or (jsonb_typeof(config) = 'object' and (
     config ?| array['password', 'ssid', 'haAccessToken', 'accessToken', 'apiToken', 'bearerToken', 'serviceHeaders']
     or (
       jsonb_typeof(config->'homeAssistant') = 'object'
       and (config->'homeAssistant') ?| array['accessToken', 'haAccessToken', 'token', 'bearerToken', 'apiToken']
     )
     or exists (
       select 1
       from jsonb_array_elements(
         case when jsonb_typeof(config->'services') = 'array' then config->'services' else '[]'::jsonb end
       ) elem
       where jsonb_typeof(elem) = 'object'
         and elem ?| array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
     )
     or exists (
       select 1
       from jsonb_array_elements(
         case when jsonb_typeof(config->'cameras') = 'array' then config->'cameras' else '[]'::jsonb end
       ) elem
       where jsonb_typeof(elem) = 'object'
         and elem ?| array['token', 'headers', 'accessToken', 'bearerToken', 'apiToken', 'username', 'password']
     )
   ))

union all
select 'Board storage limit exceeds 25 MB', private.board_limit_bytes()::text
where private.board_limit_bytes() > (25 * 1024 * 1024)::bigint

union all
select 'Dashboards title length constraint is missing', 'public.dashboards'
where not exists (
  select 1
  from pg_constraint c
  where c.conrelid = 'public.dashboards'::regclass
    and c.conname = 'dashboards_title_length_check'
)

union all
select 'get_my_invitations is missing LIMIT 50', 'public.get_my_invitations'
where coalesce(pg_get_functiondef(to_regprocedure('public.get_my_invitations()')), '') !~* 'limit\s+50'

union all
select 'board_usage is missing authenticated authorization guard', 'private.board_usage'
where coalesce(pg_get_functiondef(to_regprocedure('private.board_usage(text)')), '') not like '%can_read_dashboard%'

union all
select 'check_board_limits is missing recipient pending invite cap', 'private.check_board_limits'
where coalesce(pg_get_functiondef(to_regprocedure('private.check_board_limits()')), '') not like '%recipient_pending_invite_limit%'

union all
select 'dashboard_members is missing bind_member_on_accept trigger', 'public.dashboard_members'
where not exists (
  select 1
  from pg_trigger tr
  where tr.tgrelid = 'public.dashboard_members'::regclass
    and tr.tgname = 'bind_member_on_accept'
    and tr.tgenabled <> 'D'
)

union all
select 'private.is_me does not bind accepted rows strictly to user_id', 'private.is_me'
where coalesce(pg_get_functiondef(to_regprocedure('private.is_me(uuid,text)')), '') not like '%member_user_id is not null%'

order by 1, 2;
