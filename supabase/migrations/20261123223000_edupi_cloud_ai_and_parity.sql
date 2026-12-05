-- Cloud AI Settings, Desktop-Mobile Chat History Sync, and Desktop-Parity CRUD RPCs

create table if not exists edupi.workspace_ai_settings (
  workspace_id uuid primary key references edupi.workspaces(id) on delete cascade,
  provider text not null default 'deepseek',
  base_url text not null default 'https://api.deepseek.com',
  model_id text not null default 'deepseek-flash',
  api_key text,
  system_prompt_extra text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table edupi.workspace_ai_settings enable row level security;
-- Never expose raw api_key directly via PostgREST authenticated role; access only via service_role Edge Function.
revoke all on edupi.workspace_ai_settings from public, anon, authenticated;
grant all on edupi.workspace_ai_settings to service_role;

alter table edupi.chat_sessions
  add column if not exists source_kind text not null default 'mobile'
  check (source_kind in ('mobile', 'desktop'));

create unique index if not exists chat_sessions_workspace_desktop_id_idx
  on edupi.chat_sessions (workspace_id, desktop_session_id)
  where desktop_session_id is not null and deleted_at is null;

-- Update task title / due_date / note / stage with optimistic revision check
create or replace function edupi.update_task_fields(
  target_workspace uuid,
  actor_id uuid,
  p_task_id text,
  p_expected_revision integer,
  p_title text default null,
  p_due_date text default null,
  p_note text default null,
  p_stage text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  cur edupi.tasks%rowtype;
  next_title text;
  next_due date;
  next_note text;
  next_stage text;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  select * into cur
    from edupi.tasks
   where workspace_id = target_workspace
     and task_id = p_task_id
     and deleted_at is null
   for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'task_missing';
  end if;

  if p_expected_revision is not null and cur.revision <> p_expected_revision then
    raise exception using errcode = '40001', message = 'stale_revision';
  end if;

  next_title := coalesce(nullif(btrim(p_title), ''), cur.title);
  if p_due_date is null then
    next_due := cur.due_date;
  elsif btrim(p_due_date) = '' then
    next_due := null;
  else
    next_due := btrim(p_due_date)::date;
  end if;
  next_note := case when p_note is null then cur.note else nullif(btrim(p_note), '') end;
  next_stage := coalesce(nullif(btrim(p_stage), ''), cur.stage);
  if next_stage not in ('todo', 'progress', 'review', 'done') then
    raise exception using errcode = '22023', message = 'invalid_stage';
  end if;

  update edupi.tasks
     set title = next_title,
         due_date = next_due,
         note = next_note,
         stage = next_stage,
         task = coalesce(cur.task, '{}'::jsonb) || jsonb_build_object(
           'title', next_title,
           'due_date', case when next_due is null then null else to_char(next_due, 'YYYY-MM-DD') end,
           'note', next_note,
           'stage', next_stage
         ),
         revision = cur.revision + 1,
         updated_at = now()
   where workspace_id = target_workspace
     and task_id = p_task_id
   returning * into cur;

  return jsonb_build_object('ok', true, 'task', to_jsonb(cur));
end;
$$;

-- Soft-delete task
create or replace function edupi.delete_task_soft(
  target_workspace uuid,
  actor_id uuid,
  p_task_id text,
  p_expected_revision integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  cur edupi.tasks%rowtype;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  select * into cur
    from edupi.tasks
   where workspace_id = target_workspace
     and task_id = p_task_id
     and deleted_at is null
   for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'task_missing';
  end if;

  if p_expected_revision is not null and cur.revision <> p_expected_revision then
    raise exception using errcode = '40001', message = 'stale_revision';
  end if;

  update edupi.tasks
     set deleted_at = now(),
         revision = cur.revision + 1,
         updated_at = now()
   where workspace_id = target_workspace
     and task_id = p_task_id;

  return jsonb_build_object('ok', true, 'task_id', p_task_id, 'deleted', true);
end;
$$;

-- Update timetable slot or calendar event inside edupi.education_inputs
create or replace function edupi.update_education_input_item(
  target_workspace uuid,
  actor_id uuid,
  p_input_id text,
  p_input_kind text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  cur edupi.education_inputs%rowtype;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  if p_input_kind not in ('calendar', 'timetable') or p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_schedule_item';
  end if;

  select * into cur
    from edupi.education_inputs
   where workspace_id = target_workspace
     and input_id = p_input_id
     and input_kind = p_input_kind
     and deleted_at is null
   for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'not_found';
  end if;

  update edupi.education_inputs
     set payload = coalesce(cur.payload, '{}'::jsonb) || p_payload,
         revision = cur.revision + 1,
         updated_at = now()
   where workspace_id = target_workspace
     and input_id = p_input_id
   returning * into cur;

  return jsonb_build_object('ok', true, 'item', to_jsonb(cur));
end;
$$;

-- Soft-delete timetable slot or calendar event
create or replace function edupi.delete_education_input_item(
  target_workspace uuid,
  actor_id uuid,
  p_input_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  cur edupi.education_inputs%rowtype;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  select * into cur
    from edupi.education_inputs
   where workspace_id = target_workspace
     and input_id = p_input_id
     and input_kind in ('calendar', 'timetable')
     and deleted_at is null
   for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'not_found';
  end if;

  update edupi.education_inputs
     set deleted_at = now(),
         revision = cur.revision + 1,
         updated_at = now()
   where workspace_id = target_workspace
     and input_id = p_input_id;

  return jsonb_build_object('ok', true, 'input_id', p_input_id, 'deleted', true);
end;
$$;

-- Update student profile (name, class_name, traits, parent_notes) preserving trajectory and other fields
create or replace function edupi.update_student_profile_fields(
  target_workspace uuid,
  actor_id uuid,
  p_student_id text,
  p_expected_revision integer default null,
  p_name text default null,
  p_class_name text default null,
  p_traits jsonb default null,
  p_parent_notes jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  cur edupi.student_profiles%rowtype;
  next_profile jsonb;
  next_name text;
  next_class text;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  select * into cur
    from edupi.student_profiles
   where workspace_id = target_workspace
     and student_id = p_student_id
     and deleted_at is null
   for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'not_found';
  end if;

  if p_expected_revision is not null and cur.revision <> p_expected_revision then
    raise exception using errcode = '40001', message = 'stale_revision';
  end if;

  next_name := coalesce(nullif(btrim(p_name), ''), cur.name);
  next_class := case when p_class_name is null then cur.class_name else nullif(btrim(p_class_name), '') end;
  next_profile := coalesce(cur.profile, '{}'::jsonb);

  if p_traits is not null and jsonb_typeof(p_traits) = 'array' then
    next_profile := jsonb_set(next_profile, '{traits}', p_traits, true);
  end if;
  if p_parent_notes is not null and jsonb_typeof(p_parent_notes) = 'array' then
    next_profile := jsonb_set(next_profile, '{parent_notes}', p_parent_notes, true);
  end if;

  update edupi.student_profiles
     set name = next_name,
         class_name = next_class,
         profile = next_profile,
         revision = cur.revision + 1,
         profile_revision = cur.profile_revision + 1,
         updated_at = now()
   where workspace_id = target_workspace
     and student_id = p_student_id
   returning * into cur;

  return jsonb_build_object('ok', true, 'student', to_jsonb(cur));
end;
$$;

-- Sync a Desktop session + messages idempotently into edupi.chat_sessions & edupi.chat_messages
create or replace function edupi.sync_desktop_chat_session(
  target_workspace uuid,
  actor_id uuid,
  p_desktop_session_id text,
  p_title text,
  p_messages jsonb,
  p_updated_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  resolved_session_id text;
  session_row edupi.chat_sessions%rowtype;
  msg jsonb;
  msg_id text;
  msg_role text;
  msg_content text;
  msg_created timestamptz;
  last_preview text := null;
  inserted_count integer := 0;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  if p_desktop_session_id is null or btrim(p_desktop_session_id) = '' then
    raise exception using errcode = '22023', message = 'invalid_desktop_session';
  end if;

  select session_id into resolved_session_id
    from edupi.chat_sessions
   where workspace_id = target_workspace
     and desktop_session_id = btrim(p_desktop_session_id)
     and deleted_at is null
   limit 1;

  if resolved_session_id is null then
    resolved_session_id := 'desk-' || left(md5(btrim(p_desktop_session_id)), 24);
  end if;

  insert into edupi.chat_sessions (
    workspace_id, session_id, title, desktop_session_id, source_kind, status, created_by, created_at, updated_at
  )
  values (
    target_workspace,
    resolved_session_id,
    coalesce(nullif(btrim(p_title), ''), '桌面端对话'),
    btrim(p_desktop_session_id),
    'desktop',
    'idle',
    actor_id,
    coalesce(p_updated_at, now()),
    coalesce(p_updated_at, now())
  )
  on conflict (workspace_id, session_id) do update
    set title = coalesce(nullif(btrim(excluded.title), ''), edupi.chat_sessions.title),
        updated_at = greatest(edupi.chat_sessions.updated_at, excluded.updated_at)
  returning * into session_row;

  if p_messages is not null and jsonb_typeof(p_messages) = 'array' then
    for msg in select value from jsonb_array_elements(p_messages) loop
      msg_role := lower(coalesce(msg->>'role', ''));
      msg_content := coalesce(msg->>'content', '');
      if msg_role not in ('user', 'assistant') or btrim(msg_content) = '' then
        continue;
      end if;
      msg_id := coalesce(nullif(btrim(msg->>'message_id'), ''), 'dmsg-' || md5(resolved_session_id || ':' || msg_role || ':' || left(msg_content, 128) || ':' || coalesce(msg->>'index', '0')));
      msg_created := coalesce((msg->>'created_at')::timestamptz, coalesce(p_updated_at, now()));

      insert into edupi.chat_messages (
        workspace_id, session_id, message_id, role, content, status, runner_kind, created_at, updated_at
      )
      values (
        target_workspace,
        resolved_session_id,
        msg_id,
        msg_role,
        msg_content,
        'completed',
        case when msg_role = 'assistant' then 'desktop' else null end,
        msg_created,
        msg_created
      )
      on conflict (workspace_id, message_id) do nothing;

      if found then
        inserted_count := inserted_count + 1;
      end if;
      last_preview := left(btrim(msg_content), 120);
    end loop;
  end if;

  if last_preview is not null then
    update edupi.chat_sessions
       set last_message_preview = last_preview
     where workspace_id = target_workspace
       and session_id = resolved_session_id
     returning * into session_row;
  end if;

  return jsonb_build_object(
    'ok', true,
    'session', to_jsonb(session_row),
    'inserted_messages', inserted_count
  );
end;
$$;

revoke all on function edupi.update_task_fields(uuid, uuid, text, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function edupi.update_task_fields(uuid, uuid, text, integer, text, text, text, text) to service_role;

revoke all on function edupi.delete_task_soft(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function edupi.delete_task_soft(uuid, uuid, text, integer) to service_role;

revoke all on function edupi.update_education_input_item(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function edupi.update_education_input_item(uuid, uuid, text, text, jsonb) to service_role;

revoke all on function edupi.delete_education_input_item(uuid, uuid, text) from public, anon, authenticated;
grant execute on function edupi.delete_education_input_item(uuid, uuid, text) to service_role;

revoke all on function edupi.update_student_profile_fields(uuid, uuid, text, integer, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function edupi.update_student_profile_fields(uuid, uuid, text, integer, text, text, jsonb, jsonb) to service_role;

revoke all on function edupi.sync_desktop_chat_session(uuid, uuid, text, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function edupi.sync_desktop_chat_session(uuid, uuid, text, text, jsonb, timestamptz) to service_role;

-- Ensure service_role Edge Functions can read/write workspace context and artifacts
grant select, insert, update, delete on edupi.artifacts, edupi.tasks, edupi.education_inputs, edupi.student_profiles, edupi.memories, edupi.student_events to service_role;
