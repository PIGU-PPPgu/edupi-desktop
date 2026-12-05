-- Mobile AI Chat Relay (Desktop-Online Priority + Cloud Headless Fallback)
-- and Push Device Registry + Reminder Deduplication

create table if not exists edupi.chat_runtimes (
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  runtime_id text not null,
  kind text not null check (kind in ('desktop', 'cloud')),
  label text not null default 'EduPi Desktop',
  status text not null default 'online' check (status in ('online', 'busy', 'offline')),
  capabilities jsonb not null default '{}'::jsonb check (jsonb_typeof(capabilities) = 'object'),
  last_heartbeat_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, runtime_id)
);

create index if not exists chat_runtimes_workspace_heartbeat_idx
  on edupi.chat_runtimes (workspace_id, kind, last_heartbeat_at desc);

create table if not exists edupi.chat_sessions (
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  session_id text not null,
  title text not null default '新对话',
  linked_task_id text,
  desktop_session_id text,
  status text not null default 'idle' check (status in ('idle', 'running')),
  last_message_preview text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (workspace_id, session_id)
);

create index if not exists chat_sessions_workspace_updated_idx
  on edupi.chat_sessions (workspace_id, updated_at desc)
  where deleted_at is null;

create unique index if not exists chat_sessions_workspace_linked_task_idx
  on edupi.chat_sessions (workspace_id, linked_task_id)
  where linked_task_id is not null and deleted_at is null;

create table if not exists edupi.chat_messages (
  workspace_id uuid not null,
  session_id text not null,
  message_id text not null,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text not null default '',
  tool_name text,
  tool_status text,
  status text not null default 'completed' check (status in ('queued', 'streaming', 'completed', 'error', 'cancelled')),
  runner_kind text check (runner_kind is null or runner_kind in ('desktop', 'cloud')),
  runner_id text,
  error_message text,
  request_id text,
  seq bigserial,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, message_id),
  foreign key (workspace_id, session_id)
    references edupi.chat_sessions(workspace_id, session_id)
    on delete cascade
);

create index if not exists chat_messages_session_seq_idx
  on edupi.chat_messages (workspace_id, session_id, seq asc);

create index if not exists chat_messages_queued_idx
  on edupi.chat_messages (workspace_id, status, created_at asc)
  where status = 'queued';

create unique index if not exists chat_messages_request_role_idx
  on edupi.chat_messages (workspace_id, request_id, role)
  where request_id is not null;

create table if not exists edupi.mobile_push_tokens (
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  device_token text not null,
  platform text not null check (platform in ('ios', 'android')),
  token_type text not null default 'expo' check (token_type in ('expo', 'apns', 'fcm')),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, account_id, device_token)
);

create table if not exists edupi.reminder_notifications (
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  reminder_id text not null,
  task_id text,
  session_id text,
  title text not null,
  body text not null,
  due_at timestamptz,
  dedupe_key text not null,
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id, reminder_id),
  unique (workspace_id, dedupe_key)
);

-- RLS
alter table edupi.chat_runtimes enable row level security;
alter table edupi.chat_sessions enable row level security;
alter table edupi.chat_messages enable row level security;
alter table edupi.mobile_push_tokens enable row level security;
alter table edupi.reminder_notifications enable row level security;

drop policy if exists chat_runtimes_member_read on edupi.chat_runtimes;
create policy chat_runtimes_member_read on edupi.chat_runtimes
  for select to authenticated
  using (edupi.is_workspace_member(workspace_id));

drop policy if exists chat_sessions_member_read on edupi.chat_sessions;
create policy chat_sessions_member_read on edupi.chat_sessions
  for select to authenticated
  using (edupi.is_workspace_member(workspace_id));

drop policy if exists chat_messages_member_read on edupi.chat_messages;
create policy chat_messages_member_read on edupi.chat_messages
  for select to authenticated
  using (edupi.is_workspace_member(workspace_id));

drop policy if exists mobile_push_tokens_member_read on edupi.mobile_push_tokens;
create policy mobile_push_tokens_member_read on edupi.mobile_push_tokens
  for select to authenticated
  using (edupi.is_workspace_member(workspace_id) and account_id = (select auth.uid()));

drop policy if exists reminder_notifications_member_read on edupi.reminder_notifications;
create policy reminder_notifications_member_read on edupi.reminder_notifications
  for select to authenticated
  using (edupi.is_workspace_member(workspace_id));

-- Add chat_messages & chat_runtimes to supabase_realtime publication safely
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'edupi' and tablename = 'chat_messages'
    ) then
      execute 'alter publication supabase_realtime add table edupi.chat_messages';
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'edupi' and tablename = 'chat_runtimes'
    ) then
      execute 'alter publication supabase_realtime add table edupi.chat_runtimes';
    end if;
  end if;
end;
$$;

-- Atomic turn enqueue (creates/reuses session, inserts user + queued assistant turn idempotently)
create or replace function edupi.enqueue_mobile_chat_turn(
  target_workspace uuid,
  actor_id uuid,
  p_session_id text,
  p_content text,
  p_request_id text,
  p_linked_task_id text default null,
  p_title text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  resolved_session_id text;
  session_row edupi.chat_sessions%rowtype;
  user_msg edupi.chat_messages%rowtype;
  assistant_msg edupi.chat_messages%rowtype;
  existing_user edupi.chat_messages%rowtype;
  existing_assistant edupi.chat_messages%rowtype;
  clean_content text := btrim(coalesce(p_content, ''));
  derived_title text;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  if clean_content = '' or p_request_id is null or btrim(p_request_id) = '' then
    raise exception using errcode = '22023', message = 'invalid_chat_request';
  end if;

  -- Idempotency check
  select * into existing_user
    from edupi.chat_messages
   where workspace_id = target_workspace and request_id = p_request_id and role = 'user'
   limit 1;
  if found then
    select * into existing_assistant
      from edupi.chat_messages
     where workspace_id = target_workspace and request_id = p_request_id and role = 'assistant'
     limit 1;
    select * into session_row
      from edupi.chat_sessions
     where workspace_id = target_workspace and session_id = existing_user.session_id;
    return jsonb_build_object(
      'ok', true,
      'replayed', true,
      'session', to_jsonb(session_row),
      'user_message', to_jsonb(existing_user),
      'assistant_message', to_jsonb(existing_assistant)
    );
  end if;

  -- Resolve session: linked_task_id binding takes precedence to avoid task cross-talk
  if p_linked_task_id is not null and btrim(p_linked_task_id) <> '' then
    select session_id into resolved_session_id
      from edupi.chat_sessions
     where workspace_id = target_workspace
       and linked_task_id = btrim(p_linked_task_id)
       and deleted_at is null
     limit 1;
  end if;

  if resolved_session_id is null then
    resolved_session_id := coalesce(nullif(btrim(p_session_id), ''), 'chat-' || replace(gen_random_uuid()::text, '-', ''));
  end if;

  derived_title := coalesce(
    nullif(btrim(p_title), ''),
    case when char_length(clean_content) > 28 then left(clean_content, 28) || '…' else clean_content end
  );

  insert into edupi.chat_sessions (
    workspace_id, session_id, title, linked_task_id, status, last_message_preview, created_by, created_at, updated_at
  )
  values (
    target_workspace,
    resolved_session_id,
    derived_title,
    nullif(btrim(p_linked_task_id), ''),
    'running',
    left(clean_content, 120),
    actor_id,
    now(),
    now()
  )
  on conflict (workspace_id, session_id) do update
    set status = 'running',
        last_message_preview = left(clean_content, 120),
        updated_at = now()
  returning * into session_row;

  insert into edupi.chat_messages (
    workspace_id, session_id, message_id, role, content, status, request_id, created_at, updated_at
  )
  values (
    target_workspace,
    resolved_session_id,
    'msg-u-' || replace(gen_random_uuid()::text, '-', ''),
    'user',
    clean_content,
    'completed',
    p_request_id,
    now(),
    now()
  )
  returning * into user_msg;

  insert into edupi.chat_messages (
    workspace_id, session_id, message_id, role, content, status, request_id, created_at, updated_at
  )
  values (
    target_workspace,
    resolved_session_id,
    'msg-a-' || replace(gen_random_uuid()::text, '-', ''),
    'assistant',
    '',
    'queued',
    p_request_id,
    now(),
    now()
  )
  returning * into assistant_msg;

  return jsonb_build_object(
    'ok', true,
    'replayed', false,
    'session', to_jsonb(session_row),
    'user_message', to_jsonb(user_msg),
    'assistant_message', to_jsonb(assistant_msg)
  );
end;
$$;

-- Atomic turn claim with Desktop-Online Priority:
-- Desktop runtimes claim queued turns immediately.
-- Cloud headless runtimes only claim turns when no desktop runtime has heartbeated in the last 90s
-- (or when the queued turn is older than 6s after desktop grace window).
create or replace function edupi.claim_mobile_chat_turn(
  target_workspace uuid,
  actor_id uuid,
  p_runtime_id text,
  p_runner_kind text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  desktop_online boolean;
  claimed edupi.chat_messages%rowtype;
  session_row edupi.chat_sessions%rowtype;
  history_json jsonb;
begin
  if actor_id is null or not exists (
    select 1 from edupi.workspace_members
    where workspace_id = target_workspace and account_id = actor_id
  ) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  if p_runner_kind not in ('desktop', 'cloud') or p_runtime_id is null or btrim(p_runtime_id) = '' then
    raise exception using errcode = '22023', message = 'invalid_runtime';
  end if;

  select exists (
    select 1
    from edupi.chat_runtimes
    where workspace_id = target_workspace
      and kind = 'desktop'
      and status in ('online', 'busy')
      and last_heartbeat_at > now() - interval '90 seconds'
  ) into desktop_online;

  if p_runner_kind = 'cloud' and desktop_online then
    return jsonb_build_object('ok', true, 'claimed', null, 'deferred_to_desktop', true);
  end if;

  select *
    into claimed
    from edupi.chat_messages
   where workspace_id = target_workspace
     and role = 'assistant'
     and status = 'queued'
   order by seq asc
   for update skip locked
   limit 1;

  if not found then
    return jsonb_build_object('ok', true, 'claimed', null, 'deferred_to_desktop', false);
  end if;

  update edupi.chat_messages
     set status = 'streaming',
         runner_kind = p_runner_kind,
         runner_id = btrim(p_runtime_id),
         updated_at = now()
   where workspace_id = target_workspace
     and message_id = claimed.message_id
   returning * into claimed;

  select * into session_row
    from edupi.chat_sessions
   where workspace_id = target_workspace
     and session_id = claimed.session_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'message_id', m.message_id,
      'role', m.role,
      'content', m.content,
      'status', m.status,
      'created_at', m.created_at
    ) order by m.seq asc
  ), '[]'::jsonb)
    into history_json
    from edupi.chat_messages m
   where m.workspace_id = target_workspace
     and m.session_id = claimed.session_id
     and m.seq < claimed.seq;

  return jsonb_build_object(
    'ok', true,
    'claimed', to_jsonb(claimed),
    'session', to_jsonb(session_row),
    'history', history_json
  );
end;
$$;

revoke all on function edupi.enqueue_mobile_chat_turn(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function edupi.enqueue_mobile_chat_turn(uuid, uuid, text, text, text, text, text) to service_role;

revoke all on function edupi.claim_mobile_chat_turn(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function edupi.claim_mobile_chat_turn(uuid, uuid, text, text) to service_role;

grant select on edupi.chat_runtimes, edupi.chat_sessions, edupi.chat_messages, edupi.mobile_push_tokens, edupi.reminder_notifications to authenticated;
grant all on edupi.chat_runtimes, edupi.chat_sessions, edupi.chat_messages, edupi.mobile_push_tokens, edupi.reminder_notifications to service_role;
grant usage, select on all sequences in schema edupi to service_role;
