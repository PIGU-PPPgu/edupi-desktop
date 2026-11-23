-- Add transactional, idempotent student event creation RPC for mobile & desktop clients.
-- Validates workspace membership and resolves canonical student labels strictly by student_id
-- within the target workspace so homonyms and cross-class students never collide.

create or replace function edupi.create_student_event(
  target_workspace uuid,
  p_event_id text,
  p_kind text,
  p_student_ids text[],
  p_summary text,
  p_topic text default null,
  p_observed_on date default null,
  p_class_name text default null,
  p_source jsonb default '{"channel":"mobile"}'::jsonb,
  p_request_id text default gen_random_uuid()::text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, edupi
as $$
declare
  replay_row edupi.student_event_revisions%rowtype;
  existing_event edupi.student_events%rowtype;
  inserted_row edupi.student_events%rowtype;
  resolved_ids text[];
  resolved_labels text[];
  resolved_class text;
  canonical_topic_value text;
  now_ts timestamptz := now();
begin
  if not edupi.is_workspace_member(target_workspace) then
    raise exception using errcode = '42501', message = 'workspace_forbidden';
  end if;

  if p_event_id is null or btrim(p_event_id) = ''
     or p_kind not in ('learning', 'interaction')
     or p_summary is null or btrim(p_summary) = ''
     or p_student_ids is null or coalesce(array_length(p_student_ids, 1), 0) < 1
     or coalesce(array_length(p_student_ids, 1), 0) > 20 then
    raise exception using errcode = '22023', message = 'invalid_student_event';
  end if;

  select *
    into replay_row
    from edupi.student_event_revisions
   where workspace_id = target_workspace
     and request_id = p_request_id
   limit 1;
  if found then
    select *
      into existing_event
      from edupi.student_events
     where workspace_id = target_workspace
       and event_id = replay_row.event_id;
    return jsonb_build_object(
      'ok', true,
      'event_id', replay_row.event_id,
      'revision', replay_row.revision,
      'replayed', true,
      'external_send', false,
      'record', coalesce(to_jsonb(existing_event), replay_row.payload)
    );
  end if;

  -- Deduplicate while preserving input order and verify every student belongs to this workspace
  with requested as (
    select sid, min(ord) as first_ord
    from unnest(p_student_ids) with ordinality as u(sid, ord)
    where sid is not null and btrim(sid) <> ''
    group by sid
  ),
  matched as (
    select r.first_ord, sp.student_id, sp.name, sp.class_name
    from requested r
    join edupi.student_profiles sp
      on sp.workspace_id = target_workspace
     and sp.student_id = r.sid
     and sp.deleted_at is null
    order by r.first_ord asc
  )
  select
    array_agg(student_id order by first_ord),
    array_agg(name order by first_ord),
    case
      when count(distinct nullif(btrim(class_name), '')) = 1
        then max(nullif(btrim(class_name), ''))
      else null
    end
  into resolved_ids, resolved_labels, resolved_class
  from matched;

  if resolved_ids is null
     or array_length(resolved_ids, 1) <> (
       select count(distinct sid)
       from unnest(p_student_ids) as u(sid)
       where sid is not null and btrim(sid) <> ''
     ) then
    raise exception using errcode = 'P0002', message = 'student_not_found';
  end if;

  if p_topic is not null and btrim(p_topic) <> '' then
    select alias_row.canonical
      into canonical_topic_value
      from edupi.student_topic_aliases alias_row
     where alias_row.workspace_id = target_workspace
       and lower(alias_row.alias) = lower(btrim(p_topic))
     limit 1;
    if canonical_topic_value is null then
      canonical_topic_value := btrim(p_topic);
    end if;
  end if;

  insert into edupi.student_events (
    workspace_id,
    event_id,
    kind,
    student_ids,
    student_labels,
    class_name,
    canonical_topic,
    topic,
    summary,
    observed_on,
    recorded_at,
    updated_at,
    revision,
    source,
    history,
    external_send
  )
  values (
    target_workspace,
    btrim(p_event_id),
    p_kind,
    resolved_ids,
    resolved_labels,
    coalesce(nullif(btrim(p_class_name), ''), resolved_class),
    canonical_topic_value,
    nullif(btrim(p_topic), ''),
    btrim(p_summary),
    coalesce(p_observed_on, current_date),
    now_ts,
    now_ts,
    0,
    case
      when p_source is not null and jsonb_typeof(p_source) = 'object' then p_source
      else '{"channel":"mobile"}'::jsonb
    end,
    '[]'::jsonb,
    false
  )
  returning * into inserted_row;

  insert into edupi.student_event_revisions (
    workspace_id, event_id, revision, payload, request_id
  )
  values (
    target_workspace, inserted_row.event_id, 0, to_jsonb(inserted_row), p_request_id
  );

  return jsonb_build_object(
    'ok', true,
    'event_id', inserted_row.event_id,
    'revision', 0,
    'replayed', false,
    'external_send', false,
    'record', to_jsonb(inserted_row)
  );
end;
$$;

revoke all on function edupi.create_student_event(uuid, text, text, text[], text, text, date, text, jsonb, text) from public;
grant execute on function edupi.create_student_event(uuid, text, text, text[], text, text, date, text, jsonb, text) to authenticated, service_role;
