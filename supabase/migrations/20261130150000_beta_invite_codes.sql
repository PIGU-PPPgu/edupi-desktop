-- M47: Apple TestFlight Beta Invite Codes (Owner-Managed + Self-Service Activation)
-- Only the Owner can create/list/toggle invite codes and see who each code invited.
-- Invited testers self-create their own account (username OR email) using an invite code
-- and CANNOT invite others. Atomic RPC prevents race-condition over-redemption.

create table if not exists edupi.beta_invite_codes (
  code text primary key,
  label text,
  max_uses integer not null default 1 check (max_uses >= 1 and max_uses <= 500),
  used_count integer not null default 0 check (used_count >= 0),
  voice_trial_limit integer not null default 3 check (voice_trial_limit >= 0 and voice_trial_limit <= 50),
  require_byok boolean not null default true,
  is_active boolean not null default true,
  expires_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists edupi.beta_invite_redemptions (
  id uuid primary key default gen_random_uuid(),
  code text not null references edupi.beta_invite_codes(code) on delete cascade,
  workspace_id uuid,
  account_id uuid,
  account_name text not null,
  email text not null,
  display_name text,
  redeemed_at timestamptz not null default now()
);

create index if not exists idx_beta_invite_redemptions_code
  on edupi.beta_invite_redemptions(code, redeemed_at desc);

alter table edupi.beta_invite_codes enable row level security;
alter table edupi.beta_invite_redemptions enable row level security;

-- Lock down direct PostgREST access (Edge service_role only)
revoke all on table edupi.beta_invite_codes from anon, authenticated;
revoke all on table edupi.beta_invite_redemptions from anon, authenticated;
grant all on table edupi.beta_invite_codes to service_role;
grant all on table edupi.beta_invite_redemptions to service_role;

create or replace function edupi.claim_beta_invite_code(target_code text)
returns setof edupi.beta_invite_codes
language sql
security definer
set search_path = edupi, public
as $$
  update edupi.beta_invite_codes
     set used_count = used_count + 1,
         updated_at = now()
   where code = upper(trim(target_code))
     and is_active = true
     and used_count < max_uses
     and (expires_at is null or expires_at > now())
  returning *;
$$;

create or replace function edupi.release_beta_invite_code(target_code text)
returns void
language sql
security definer
set search_path = edupi, public
as $$
  update edupi.beta_invite_codes
     set used_count = greatest(0, used_count - 1),
         updated_at = now()
   where code = upper(trim(target_code));
$$;

revoke all on function edupi.claim_beta_invite_code(text) from public, anon, authenticated;
revoke all on function edupi.release_beta_invite_code(text) from public, anon, authenticated;
grant execute on function edupi.claim_beta_invite_code(text) to service_role;
grant execute on function edupi.release_beta_invite_code(text) to service_role;
