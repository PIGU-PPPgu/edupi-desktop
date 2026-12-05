-- M41 EduPi Core fc89b3bc Parity Closure Migration
-- Adds canonical cloud state tables for Core daemon protocols so iPhone & Desktop stay 100% aligned:
--   1. edupi.core_schedule_conflicts       (schedule_conflicts_read / schedule_conflict_resolve)
--   2. edupi.core_material_schedule_links  (material_schedule_read / material_schedule_apply)
--   3. edupi.core_lesson_reflections       (owner_reflection_* structured lifecycle & revision history)
--   4. edupi.core_parent_confirmations     (owner_parent_recipient_* / parent_communication_internal_draft)
--   5. edupi.core_preparation_runs         (prepare_task / preparation_execution_read / cancel / retry)
--   6. edupi.core_usage_preferences        (teacher_usage_consent_set / erase_all / read)
--   7. edupi.core_rpc_bridge_queue         (live Desktop Core Runtime RPC bridge + attention/feedback sync)

create table if not exists edupi.core_schedule_conflicts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  conflict_key text not null,
  kind text not null default 'schedule_overlap',
  severity text not null default 'medium',
  title text not null,
  summary text not null default '',
  event_date date,
  day_of_week smallint,
  period text,
  source_a jsonb not null default '{}'::jsonb,
  source_b jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution_strategy text,
  resolution_note text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, conflict_key)
);

create index if not exists idx_core_schedule_conflicts_ws_status
  on edupi.core_schedule_conflicts (workspace_id, status, updated_at desc);

create table if not exists edupi.core_material_schedule_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  material_id text not null,
  target_kind text not null check (target_kind in ('timetable', 'calendar')),
  target_id text not null,
  target_label text not null default '',
  lesson_date date,
  class_name text,
  subject text,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, material_id, target_kind, target_id)
);

create index if not exists idx_core_material_schedule_links_ws
  on edupi.core_material_schedule_links (workspace_id, target_kind, target_id);

create table if not exists edupi.core_lesson_reflections (
  reflection_id text not null,
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  lesson_title text not null,
  class_name text not null default '',
  subject text not null default '',
  lesson_date date not null default current_date,
  timetable_slot_id text,
  stage text not null default 'registered' check (stage in ('registered', 'completion_captured', 'content_captured', 'reviewed')),
  completion_status text not null default 'pending' check (completion_status in ('pending', 'completed', 'partial', 'rescheduled', 'cancelled')),
  completion_note text not null default '',
  evidence_summary text not null default '',
  reflection_content text not null default '',
  next_adjustments jsonb not null default '[]'::jsonb,
  review_decision text check (review_decision is null or review_decision in ('accepted', 'modified', 'rejected')),
  review_note text,
  revision integer not null default 1,
  history jsonb not null default '[]'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, reflection_id)
);

create index if not exists idx_core_lesson_reflections_ws_date
  on edupi.core_lesson_reflections (workspace_id, lesson_date desc, updated_at desc);

create table if not exists edupi.core_parent_confirmations (
  confirmation_id text not null,
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  student_id text,
  student_name text not null,
  class_name text not null default '',
  recipient_label text not null default '家长',
  channel_hint text not null default 'wechat_copy',
  parent_question text not null default '',
  message_draft text not null default '',
  evidence_refs jsonb not null default '[]'::jsonb,
  checklist jsonb not null default '[]'::jsonb,
  status text not null default 'pending_confirm' check (status in ('pending_confirm', 'recipient_confirmed', 'cancelled')),
  external_send boolean not null default false check (external_send = false),
  confirmed_by uuid,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, confirmation_id)
);

create index if not exists idx_core_parent_confirmations_ws_status
  on edupi.core_parent_confirmations (workspace_id, status, updated_at desc);

create table if not exists edupi.core_preparation_runs (
  run_id text not null,
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  task_id text,
  work_case_id text,
  title text not null,
  class_name text not null default '',
  subject text not null default '',
  target_date date,
  capability_id text,
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'cancelled', 'failed')),
  attempt integer not null default 1,
  input_json jsonb not null default '{}'::jsonb,
  deliverables_json jsonb not null default '[]'::jsonb,
  evidence_gaps jsonb not null default '[]'::jsonb,
  error_message text,
  external_send boolean not null default false check (external_send = false),
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, run_id)
);

create index if not exists idx_core_preparation_runs_ws_status
  on edupi.core_preparation_runs (workspace_id, status, updated_at desc);

create table if not exists edupi.core_usage_preferences (
  workspace_id uuid primary key references edupi.workspaces(id) on delete cascade,
  consent_enabled boolean not null default false,
  consent_scope text not null default 'none' check (consent_scope in ('none', 'local_only', 'product_improvement')),
  usage_events jsonb not null default '[]'::jsonb,
  last_erased_at timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists edupi.core_rpc_bridge_queue (
  request_id text not null,
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  operation text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'claimed', 'completed', 'failed', 'expired')),
  claimed_by_runtime text,
  response_json jsonb,
  error_message text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, request_id)
);

create index if not exists idx_core_rpc_bridge_queue_ws_status
  on edupi.core_rpc_bridge_queue (workspace_id, status, created_at asc);

-- RLS Policies matching workspace membership boundary
alter table edupi.core_schedule_conflicts enable row level security;
alter table edupi.core_material_schedule_links enable row level security;
alter table edupi.core_lesson_reflections enable row level security;
alter table edupi.core_parent_confirmations enable row level security;
alter table edupi.core_preparation_runs enable row level security;
alter table edupi.core_usage_preferences enable row level security;
alter table edupi.core_rpc_bridge_queue enable row level security;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'core_schedule_conflicts',
    'core_material_schedule_links',
    'core_lesson_reflections',
    'core_parent_confirmations',
    'core_preparation_runs',
    'core_usage_preferences',
    'core_rpc_bridge_queue'
  ] loop
    execute format('drop policy if exists %I on edupi.%I', tbl || '_member_all', tbl);
    execute format(
      'create policy %I on edupi.%I for all to authenticated using (edupi.is_workspace_member(workspace_id)) with check (edupi.is_workspace_member(workspace_id))',
      tbl || '_member_all',
      tbl
    );
    execute format('grant select, insert, update, delete on edupi.%I to authenticated, service_role', tbl);
  end loop;
end $$;

-- ============================================================================
-- M41 Security & 10-User Beta Readiness:
--   8. workspace_ai_settings: AES-256-GCM encrypted voice/image BYOK columns
--   9. edupi.workspace_beta_quotas: Owner exemption + BYOK enforcement + Voice quotas
--  10. edupi.app_releases: Plain-language ("说人话版") in-app changelog & update prompts
-- ============================================================================
alter table edupi.workspace_ai_settings
  add column if not exists voice_openai_api_key text,
  add column if not exists voice_qwen_api_key text,
  add column if not exists image_api_key text,
  add column if not exists encryption_version integer not null default 1;

create table if not exists edupi.workspace_beta_quotas (
  workspace_id uuid primary key references edupi.workspaces(id) on delete cascade,
  billing_tier text not null default 'beta_byok' check (billing_tier in ('owner', 'beta_byok', 'beta_sponsored')),
  require_byok boolean not null default true,
  voice_trial_limit integer not null default 3 check (voice_trial_limit >= 0),
  voice_calls_used integer not null default 0 check (voice_calls_used >= 0),
  voice_daily_limit integer not null default 3 check (voice_daily_limit >= 0),
  voice_calls_today integer not null default 0 check (voice_calls_today >= 0),
  voice_today_date date not null default current_date,
  invite_label text,
  invited_by uuid,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table edupi.workspace_beta_quotas enable row level security;
drop policy if exists workspace_beta_quotas_member_select on edupi.workspace_beta_quotas;
create policy workspace_beta_quotas_member_select
  on edupi.workspace_beta_quotas
  for select to authenticated
  using (edupi.is_workspace_member(workspace_id));
grant select on edupi.workspace_beta_quotas to authenticated;
grant select, insert, update, delete on edupi.workspace_beta_quotas to service_role;

-- Guarantee owner's primary workspace is ALWAYS unrestricted ('owner', require_byok=false)
insert into edupi.workspace_beta_quotas (
  workspace_id, billing_tier, require_byok, voice_trial_limit, voice_daily_limit, invite_label
)
select id, 'owner', false, 999999, 999999, 'Owner 主工作区（永久豁免）'
from edupi.workspaces
where id = '03993cf6-eb11-4039-a161-09060a5a2d85'::uuid
on conflict (workspace_id) do update
  set billing_tier = 'owner',
      require_byok = false,
      voice_trial_limit = 999999,
      voice_daily_limit = 999999,
      updated_at = now();

create table if not exists edupi.app_releases (
  build_number integer primary key,
  version text not null,
  title text not null,
  summary text not null,
  highlights jsonb not null default '[]'::jsonb,
  force_prompt boolean not null default false,
  testflight_url text,
  published_at timestamptz not null default now()
);

alter table edupi.app_releases enable row level security;
drop policy if exists app_releases_auth_read on edupi.app_releases;
create policy app_releases_auth_read
  on edupi.app_releases
  for select to authenticated
  using (true);
grant select on edupi.app_releases to authenticated;
grant select, insert, update, delete on edupi.app_releases to service_role;

insert into edupi.app_releases (build_number, version, title, summary, highlights, force_prompt, testflight_url)
values (
  34,
  '1.0.0',
  '班级引擎、教学技能库与安全密钥全面升级',
  '把 Core 专业班级算法、47 项教学技能与内测密钥加密保护装进手机，每次更新还会用大白话告诉你新变化。',
  '[
    {"icon":"chart.bar.xaxis","title":"成绩增值分析 + 智能排座/排班","desc":"手机直接跑 Core 同源成绩增值评价、性别均衡排座与轮值排班，支持保存、版本回滚和一键发布任务。"},
    {"icon":"sparkles","title":"47 项教学技能 + 4 大官方能力包","desc":"涵盖家校沟通、学情分析、课后复盘草稿、安全总结等全套教学模板，对话框和技能库随时一键调用。"},
    {"icon":"checkmark.shield","title":"家长防错发确认 & R04 溯源回忆","desc":"查学生历史自带原文证据与同名确认，起草家长消息先核对收件人，绝不串档、绝不自动外发。"},
    {"icon":"lock.shield","title":"API 密钥 AES-256 加密保护","desc":"支持分别填写自己的对话/语音/生图 Key，服务端加密落库不存明文；学生档案还支持历史版本一键恢复。"}
  ]'::jsonb,
  false,
  'itms-beta://'
)
on conflict (build_number) do update
  set version = excluded.version,
      title = excluded.title,
      summary = excluded.summary,
      highlights = excluded.highlights,
      published_at = now();

