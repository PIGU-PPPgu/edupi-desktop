-- Cloud Agent Harness: Workspace Skills, Remote HTTP MCP Servers, and Chat Harness Preferences

create table if not exists edupi.workspace_skills (
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  skill_id text not null,
  name text not null,
  description text not null default '',
  content text not null default '',
  source text not null default 'custom' check (source in ('builtin', 'desktop_sync', 'custom')),
  enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, skill_id)
);

create index if not exists workspace_skills_workspace_enabled_idx
  on edupi.workspace_skills (workspace_id, enabled, updated_at desc);

create table if not exists edupi.workspace_mcp_servers (
  workspace_id uuid not null references edupi.workspaces(id) on delete cascade,
  server_id text not null,
  name text not null,
  transport text not null default 'http' check (transport in ('http', 'stdio_desktop_only')),
  url text,
  headers_json jsonb not null default '{}'::jsonb check (jsonb_typeof(headers_json) = 'object'),
  enabled boolean not null default true,
  cached_tools jsonb not null default '[]'::jsonb check (jsonb_typeof(cached_tools) = 'array'),
  last_error text,
  last_synced_at timestamptz,
  source text not null default 'custom' check (source in ('preset', 'desktop_sync', 'custom')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, server_id)
);

create index if not exists workspace_mcp_servers_workspace_enabled_idx
  on edupi.workspace_mcp_servers (workspace_id, enabled, updated_at desc);

alter table edupi.workspace_ai_settings
  add column if not exists tool_preset text not null default 'full'
  check (tool_preset in ('full', 'teaching_only', 'none'));

alter table edupi.workspace_skills enable row level security;
alter table edupi.workspace_mcp_servers enable row level security;

-- Keep MCP auth headers private to service_role Edge Function (Edge Function masks sensitive headers)
revoke all on edupi.workspace_skills from public, anon, authenticated;
grant all on edupi.workspace_skills to service_role;

revoke all on edupi.workspace_mcp_servers from public, anon, authenticated;
grant all on edupi.workspace_mcp_servers to service_role;

-- Ensure service_role has full access to facts, classroom_objects, and materials for Cloud Harness tools
grant select, insert, update, delete on edupi.facts, edupi.classroom_objects, edupi.materials to service_role;
