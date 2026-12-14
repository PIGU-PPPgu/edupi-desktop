/**
 * M85-C: Domain route module — Workspace UI Sandbox Config & Classroom Studios
 * (Points, Duty, Seating, Mentor Pairs, Comments AI & Parent Meeting).
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import {
  appendMentorEvidenceToComments,
  applyAiGeneratedCommentDraft,
  assignSeatStudent,
  buildDefaultStudioFromRoster,
  checkZeroNameLeak,
  computeSnapshotStaleness,
  confirmSeatingState,
  isStudioKind,
  makeStudioId,
  mutatePointsState,
  reconfigureSeatingLayout,
  recordMentorCheckin,
  redeemPointsReward,
  saveStudentCommentState,
  setMentorGroupRoles,
  StudioLogicError,
  swapDutySlots,
  swapSeatingPositions,
  syncMentorGroupsFromSeating,
  toggleDutySlot,
  undoMentorCheckin,
  undoPointsLastLog,
  VALID_STUDIO_KINDS,
  type ClassroomStudioKind,
  type ClassroomStudioRow,
} from "./classroom-studios.ts";
import { isOwnerIdentity } from "./crypto-quota.ts";
import {
  runDutyReflexCloud,
  runMentorCheckinReflexCloud,
  runPointsReflexCloud,
} from "./ingest-reflex.ts";
import { mergeWorkspaceUiConfig, normalizeWorkspaceUiConfig } from "./workspace-ui-config.ts";
import type { CloudLlmConfigLike } from "./l4-engine.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface ClassroomStudiosRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  resolveCloudLlmConfig: (
    adminDb: AdminDb,
    workspaceId: string,
    userEmail?: string | null,
  ) => Promise<CloudLlmConfigLike | null>;
}

export async function handleClassroomStudiosPost(
  action: string | null,
  body: Record<string, unknown>,
  context: WorkspaceContext,
  deps: ClassroomStudiosRouteDeps,
): Promise<Response | null> {
  const { text, resolveCloudLlmConfig } = deps;

  if (action === "workspace_ui_config_update") {
    const isOwner = isOwnerIdentity(context.workspaceId, context.user.email);
    const reset = body.reset === true;
    const patch =
      body.patch && typeof body.patch === "object" && !Array.isArray(body.patch)
        ? (body.patch as Record<string, unknown>)
        : body.config && typeof body.config === "object" && !Array.isArray(body.config)
          ? (body.config as Record<string, unknown>)
          : body;
    const { data: existing } = await context.adminDb
      .from("workspace_ui_config")
      .select("config_json, revision")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();
    const nextConfig = mergeWorkspaceUiConfig(existing?.config_json, patch, {
      workspaceId: context.workspaceId,
      isOwner,
      reset,
    });
    const nextRev = Number(existing?.revision || 0) + 1;
    const nowIso = new Date().toISOString();
    const { data: saved, error: saveErr } = await context.adminDb
      .from("workspace_ui_config")
      .upsert(
        {
          workspace_id: context.workspaceId,
          config_json: nextConfig,
          revision: nextRev,
          updated_by: context.user.id,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id" },
      )
      .select("config_json, revision, updated_at")
      .single();
    if (saveErr) {
      throw new ApiError(500, "ui_config_save_failed", `保存工作区界面配置失败：${saveErr.message}`);
    }
    return json({
      ok: true,
      workspace_id: context.workspaceId,
      revision: Number(saved?.revision || nextRev),
      updated_at: saved?.updated_at || nowIso,
      config: normalizeWorkspaceUiConfig(saved?.config_json ?? nextConfig, {
        workspaceId: context.workspaceId,
        isOwner,
      }),
      external_send: false,
    });
  }

  // ---- M72.5 / M77 Native Classroom Studios (points / duty / seating / comments / parent_meeting / mentor_pair) ----
  const isClassroomStudioAction =
    action === "classroom_studio_upsert" ||
    action === "classroom_studio_init_from_roster" ||
    action === "classroom_points_mutate" ||
    action === "classroom_points_redeem" ||
    action === "classroom_points_undo" ||
    action === "classroom_duty_toggle" ||
    action === "classroom_duty_swap" ||
    action === "classroom_seating_swap" ||
    action === "classroom_seating_toggle_lock" ||
    action === "classroom_seating_set_podium" ||
    action === "classroom_seating_configure_layout" ||
    action === "classroom_seating_confirm" ||
    action === "classroom_seating_assign" ||
    action === "classroom_comment_save" ||
    action === "classroom_comment_ai_generate" ||
    action === "classroom_mentor_sync_groups" ||
    action === "classroom_mentor_set_roles" ||
    action === "classroom_mentor_checkin" ||
    action === "classroom_mentor_undo" ||
    action === "classroom_mentor_push_comments";

  if (isClassroomStudioAction) {
    const collectWorkspaceStudentNames = async (targetClassName?: string): Promise<string[]> => {
      const names = new Set<string>();
      const { data: profRows } = await context.adminDb
        .from("student_profiles")
        .select("name, class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(800);
      for (const row of (profRows || []) as Array<{ name?: string; class_name?: string }>) {
        const n = String(row.name || "").trim();
        if (n.length >= 2) names.add(n);
      }
      let q = context.adminDb
        .from("classroom_studios")
        .select("kind, state_json")
        .eq("workspace_id", context.workspaceId)
        .in("kind", ["points", "seating", "comments", "duty"]);
      if (targetClassName) q = q.eq("class_name", targetClassName);
      const { data: stRows } = await q.limit(40);
      for (const row of (stRows || []) as Array<{ kind?: string; state_json?: Record<string, unknown> }>) {
        const st = row.state_json || {};
        const arr = Array.isArray(st.students) ? st.students : [];
        for (const item of arr) {
          if (item && typeof item === "object") {
            const n = String((item as Record<string, unknown>).name || "").trim();
            if (n.length >= 2) names.add(n);
          }
        }
        if (row.kind === "duty" && Array.isArray(st.slots)) {
          for (const sl of st.slots) {
            if (sl && typeof sl === "object" && Array.isArray((sl as Record<string, unknown>).assignments)) {
              for (const a of (sl as Record<string, unknown>).assignments as Array<Record<string, unknown>>) {
                const n = String(a?.name || "").trim();
                if (n.length >= 2) names.add(n);
              }
            }
          }
        }
      }
      return Array.from(names);
    };

    const loadAndMutateStudio = async (
      kind: ClassroomStudioKind,
      className: string,
      mutator: (state: Record<string, unknown>) => {
        state: Record<string, unknown>;
        extra?: Record<string, unknown>;
      },
      afterSave?: (nextState: Record<string, unknown>) => Promise<Record<string, unknown> | void>,
    ) => {
      const { data: existing, error: readErr } = await context.adminDb
        .from("classroom_studios")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("class_name", className)
        .eq("kind", kind)
        .maybeSingle();
      if (readErr) throw new ApiError(500, "db_error", `读取班务数据失败：${readErr.message}`);
      if (!existing) throw new ApiError(404, "studio_not_found", `未找到 ${className} 的该项班务数据`);
      const row = existing as ClassroomStudioRow;
      const expectedRev = typeof body.expected_revision === "number" ? Math.trunc(body.expected_revision) : null;
      if (expectedRev !== null && row.revision !== expectedRev) {
        return json(
          {
            ok: false,
            error: "revision_conflict",
            code: "revision_conflict",
            message: "云端数据已有更新，请刷新后重试",
            current_revision: row.revision,
            external_send: false,
          },
          409,
        );
      }
      const { state: nextState, extra } = mutator(row.state_json || {});
      const { data: updated, error: updErr } = await context.adminDb
        .from("classroom_studios")
        .update({
          revision: row.revision + 1,
          state_json: nextState,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("studio_id", row.studio_id)
        .eq("revision", row.revision)
        .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
        .maybeSingle();
      if (updErr) throw new ApiError(500, "db_error", `保存班务数据失败：${updErr.message}`);
      if (!updated) {
        return json(
          {
            ok: false,
            error: "revision_conflict",
            code: "revision_conflict",
            message: "检测到并发修改，请刷新后重试",
            external_send: false,
          },
          409,
        );
      }
      let afterExtra: Record<string, unknown> = {};
      if (afterSave) {
        try {
          const r = await afterSave(nextState);
          if (r && typeof r === "object") afterExtra = r;
        } catch (rfxErr) {
          console.warn(`[classroom_studio:${kind}] afterSave reflex skipped:`, rfxErr);
        }
      }
      return json({
        ok: true,
        studio: updated,
        ...(extra || {}),
        ...afterExtra,
        external_send: false,
      });
    };

    try {
      const className = text(body.class_name, 64);
      if (!className) {
        throw new ApiError(400, "missing_class_name", "请指定班级名称");
      }

      if (action === "classroom_studio_upsert") {
        if (!isStudioKind(body.kind)) {
          throw new ApiError(400, "invalid_kind", "不支持的班务工具类型");
        }
        const kind = body.kind;
        const stateJson = body.state_json;
        if (!stateJson || typeof stateJson !== "object" || Array.isArray(stateJson)) {
          throw new ApiError(400, "invalid_state", "班务数据格式无效");
        }
        const rawBytes = new TextEncoder().encode(JSON.stringify(stateJson)).length;
        if (rawBytes > 2 * 1024 * 1024) {
          throw new ApiError(413, "payload_too_large", "单份班务数据不能超过 2 MB");
        }
        if (kind === "parent_meeting") {
          const knownNames = await collectWorkspaceStudentNames();
          const gate = checkZeroNameLeak(stateJson, knownNames);
          if (!gate.ok) {
            return json(
              {
                ok: false,
                error: "privacy_name_leak",
                code: "privacy_name_leak",
                message: `家长会数据检测到 ${gate.leakedCount} 处学生姓名，已拦截保存`,
                leaked_count: gate.leakedCount,
                external_send: false,
              },
              422,
            );
          }
        }
        const schemaVersion = typeof body.schema_version === "number"
          ? Math.max(1, Math.min(10, Math.trunc(body.schema_version)))
          : kind === "seating"
            ? 2
            : 1;
        const stateRec = stateJson as Record<string, unknown>;
        const snapRaw = text(body.snapshot_as_of, 32) ||
          text(stateRec.snapshotAsOf, 32) ||
          text(stateRec.generatedAt, 32) ||
          null;
        const source = text(body.source, 32) || "mobile_app";
        const studioId = makeStudioId(className, kind);

        const { data: existing } = await context.adminDb
          .from("classroom_studios")
          .select("revision")
          .eq("workspace_id", context.workspaceId)
          .eq("class_name", className)
          .eq("kind", kind)
          .maybeSingle();
        const nextRev = existing ? Number(existing.revision || 1) + 1 : 1;

        const { data: saved, error: saveErr } = await context.adminDb
          .from("classroom_studios")
          .upsert(
            {
              workspace_id: context.workspaceId,
              studio_id: studioId,
              class_name: className,
              kind,
              schema_version: schemaVersion,
              revision: nextRev,
              source,
              snapshot_as_of: snapRaw,
              state_json: stateRec,
              updated_by: context.user.id,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "workspace_id,class_name,kind" },
          )
          .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
          .single();
        if (saveErr) throw new ApiError(500, "db_error", `写入班务数据失败：${saveErr.message}`);
        return json({
          ok: true,
          studio: {
            ...saved,
            staleness: kind === "parent_meeting" ? computeSnapshotStaleness(saved.snapshot_as_of) : null,
          },
          external_send: false,
        });
      }

      if (action === "classroom_studio_init_from_roster") {
        const { data: rosterRows, error: rErr } = await context.adminDb
          .from("student_profiles")
          .select("name")
          .eq("workspace_id", context.workspaceId)
          .eq("class_name", className)
          .is("deleted_at", null)
          .order("name", { ascending: true })
          .limit(120);
        if (rErr) throw new ApiError(500, "db_error", `读取班级名册失败：${rErr.message}`);
        const names = (rosterRows || [])
          .map((r) => String((r as { name?: string }).name || "").trim())
          .filter(Boolean);
        if (names.length === 0) {
          throw new ApiError(400, "empty_roster", `未找到 ${className} 的学生名单`);
        }
        const kindsToInit = Array.isArray(body.kinds)
          ? body.kinds.filter((k): k is ClassroomStudioKind => isStudioKind(k))
          : [...VALID_STUDIO_KINDS];
        const createdKinds: string[] = [];
        for (const kind of kindsToInit) {
          const { data: exists } = await context.adminDb
            .from("classroom_studios")
            .select("studio_id")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", kind)
            .maybeSingle();
          if (exists) continue;
          const st = buildDefaultStudioFromRoster(className, kind, names);
          const { error: insErr } = await context.adminDb.from("classroom_studios").insert({
            workspace_id: context.workspaceId,
            studio_id: makeStudioId(className, kind),
            class_name: className,
            kind,
            schema_version: kind === "seating" ? 2 : 1,
            revision: 1,
            source: "edupi_roster",
            snapshot_as_of: new Date().toISOString().slice(0, 10),
            state_json: st,
            updated_by: context.user.id,
          });
          if (insErr) throw new ApiError(500, "db_error", `初始化 ${kind} 失败：${insErr.message}`);
          createdKinds.push(kind);
        }
        return json({ ok: true, class_name: className, created_kinds: createdKinds, student_count: names.length, external_send: false });
      }

      if (action === "classroom_points_mutate") {
        const scope = body.scope === "group" ? "group" : "student";
        const target = text(body.target, 64) || "";
        const targets = Array.isArray(body.targets)
          ? body.targets.map((t) => String(t || "").trim()).filter(Boolean).slice(0, 80)
          : undefined;
        const delta = Number(body.delta);
        const reason = text(body.reason, 80) || "";
        return await loadAndMutateStudio(
          "points",
          className,
          (st) => ({
            state: mutatePointsState(st, { scope, target, targets, delta, reason }),
          }),
          async (nextState) => {
            const reflex = await runPointsReflexCloud(context.adminDb, context.workspaceId, {
              className,
              scope,
              target,
              targets,
              delta,
              reason,
              pointsState: nextState,
            });
            return { reflex };
          },
        );
      }

      if (action === "classroom_points_redeem") {
        const studentName = text(body.student_name, 64) || "";
        const rewardId = text(body.reward_id, 64) || undefined;
        const rewardName = text(body.reward_name, 64) || undefined;
        const cost = typeof body.cost === "number" ? body.cost : undefined;
        return await loadAndMutateStudio("points", className, (st) => ({
          state: redeemPointsReward(st, { studentName, rewardId, rewardName, cost }),
        }));
      }

      if (action === "classroom_points_undo") {
        const logId = text(body.log_id, 80) || undefined;
        return await loadAndMutateStudio("points", className, (st) => {
          const { state: next, undone } = undoPointsLastLog(st, logId);
          return { state: next, extra: { undone } };
        });
      }

      if (action === "classroom_duty_toggle") {
        const slotIndex = Number(body.slot_index);
        const done = typeof body.done === "boolean" ? body.done : undefined;
        const note = typeof body.note === "string" ? body.note : undefined;
        return await loadAndMutateStudio(
          "duty",
          className,
          (st) => ({
            state: toggleDutySlot(st, { slotIndex, done, note }),
          }),
          async (nextState) => {
            const reflex = await runDutyReflexCloud(context.adminDb, context.workspaceId, {
              className,
              slotIndex,
              done,
              note: note ?? null,
              dutyState: nextState,
            });
            return { reflex };
          },
        );
      }

      if (action === "classroom_duty_swap") {
        const indexA = Number(body.index_a);
        const indexB = Number(body.index_b);
        const reason = text(body.reason, 60) || undefined;
        return await loadAndMutateStudio("duty", className, (st) => ({
          state: swapDutySlots(st, { indexA, indexB, reason }),
        }));
      }

      if (action === "classroom_seating_swap") {
        const srcGi = Number(body.src_gi);
        const srcPos = Number(body.src_pos);
        const dstGi = Number(body.dst_gi);
        const dstPos = Number(body.dst_pos);
        const forceLocked = body.force_locked === true;
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: swapSeatingPositions(st, { srcGi, srcPos, dstGi, dstPos, forceLocked }),
        }));
      }

      if (action === "classroom_seating_toggle_lock") {
        const studentName = text(body.student_name, 64) || "";
        if (!studentName) throw new ApiError(400, "missing_student", "请指定学生姓名");
        return await loadAndMutateStudio("seating", className, (st) => {
          const next = JSON.parse(JSON.stringify(st)) as Record<string, unknown>;
          const locked = new Set(Array.isArray(next.lockedNames) ? next.lockedNames.map((n) => String(n)) : []);
          if (locked.has(studentName)) locked.delete(studentName);
          else locked.add(studentName);
          next.lockedNames = Array.from(locked);
          return { state: next, extra: { locked: locked.has(studentName) } };
        });
      }

      if (action === "classroom_seating_set_podium") {
        const podiumPos = body.podium_pos === "top" ? "top" : "bottom";
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: { ...st, podiumPos },
        }));
      }

      if (action === "classroom_seating_configure_layout") {
        const layoutMode = body.layout_mode === "desk" ? "desk" : "group";
        const colsPerRow = typeof body.cols_per_row === "number" ? body.cols_per_row : undefined;
        const groupSize = typeof body.group_size === "number" ? body.group_size : undefined;
        const groupCount = typeof body.group_count === "number" ? body.group_count : undefined;
        const podiumPos = body.podium_pos === "top" || body.podium_pos === "bottom" ? body.podium_pos : undefined;
        const mode = body.mode === "clear" || body.mode === "balanced" ? body.mode : "preserve";
        const markConfirmed = body.mark_confirmed !== false;
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: reconfigureSeatingLayout(st, {
            layoutMode,
            colsPerRow,
            groupSize,
            groupCount,
            podiumPos,
            mode,
            markConfirmed,
          }),
        }));
      }

      if (action === "classroom_seating_confirm") {
        const confirmed = body.confirmed !== false;
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: confirmSeatingState(st, { confirmed }),
        }));
      }

      if (action === "classroom_seating_assign") {
        const studentIndex = Number(body.student_index);
        const dstGi = Number(body.dst_gi);
        const dstPos = Number(body.dst_pos);
        return await loadAndMutateStudio("seating", className, (st) => ({
          state: assignSeatStudent(st, { studentIndex, dstGi, dstPos }),
        }));
      }

      if (action === "classroom_mentor_sync_groups") {
        const [{ data: seatRow }, { data: mentorRow }] = await Promise.all([
          context.adminDb
            .from("classroom_studios")
            .select("state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "seating")
            .maybeSingle(),
          context.adminDb
            .from("classroom_studios")
            .select("studio_id, revision, state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "mentor_pair")
            .maybeSingle(),
        ]);

        let nextState: Record<string, unknown>;
        const seatJson = seatRow?.state_json as Record<string, unknown> | undefined;
        if (seatJson && Array.isArray(seatJson.groups) && seatJson.groups.length > 0) {
          nextState = syncMentorGroupsFromSeating(
            (mentorRow?.state_json as Record<string, unknown>) || { className, version: 1, pairs: [], logs: [] },
            seatJson,
          );
        } else {
          const { data: rosterRows } = await context.adminDb
            .from("student_profiles")
            .select("name")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .is("deleted_at", null)
            .order("name", { ascending: true })
            .limit(120);
          const names = (rosterRows || [])
            .map((r) => String((r as { name?: string }).name || "").trim())
            .filter(Boolean);
          if (names.length === 0) {
            throw new ApiError(400, "empty_seating_and_roster", `请先完成 ${className} 座位分组或导入学生名单`);
          }
          nextState = buildDefaultStudioFromRoster(className, "mentor_pair", names);
          if (mentorRow?.state_json && Array.isArray((mentorRow.state_json as Record<string, unknown>).logs)) {
            nextState.logs = (mentorRow.state_json as Record<string, unknown>).logs;
          }
        }
        const nextRev = mentorRow ? Number(mentorRow.revision || 1) + 1 : 1;
        const { data: saved, error: saveErr } = await context.adminDb
          .from("classroom_studios")
          .upsert(
            {
              workspace_id: context.workspaceId,
              studio_id: mentorRow?.studio_id || makeStudioId(className, "mentor_pair"),
              class_name: className,
              kind: "mentor_pair",
              schema_version: 1,
              revision: nextRev,
              source: "seating_sync",
              snapshot_as_of: new Date().toISOString().slice(0, 10),
              state_json: nextState,
              updated_by: context.user.id,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "workspace_id,class_name,kind" },
          )
          .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
          .single();
        if (saveErr) throw new ApiError(500, "db_error", `同步师徒小组失败：${saveErr.message}`);
        return json({ ok: true, studio: saved, external_send: false });
      }

      if (action === "classroom_mentor_set_roles") {
        const groupIndex = Number(body.group_index);
        const mentors = Array.isArray(body.mentors)
          ? body.mentors.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 12)
          : [];
        const apprentices = Array.isArray(body.apprentices)
          ? body.apprentices.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 12)
          : undefined;
        return await loadAndMutateStudio("mentor_pair", className, (st) => ({
          state: setMentorGroupRoles(st, { groupIndex, mentors, apprentices }),
        }));
      }

      if (action === "classroom_mentor_checkin") {
        const groupIndex = Number(body.group_index);
        const rubricId = text(body.rubric_id, 32) || "help";
        const label = text(body.label, 32) || "师徒互助";
        const actor = body.actor === "mentor" || body.actor === "apprentice" ? body.actor : "both";
        const actorName = text(body.actor_name, 40) || "";
        const partnerName = text(body.partner_name, 40) || undefined;
        const topic = text(body.topic, 120) || undefined;
        const delta = typeof body.delta === "number" && Number.isFinite(body.delta) ? Math.round(body.delta) : 1;
        const syncPoints = body.sync_points === true && delta !== 0;

        let pointsLogId: string | undefined;
        let pointsSynced = false;
        if (syncPoints && actorName) {
          const { data: ptRow } = await context.adminDb
            .from("classroom_studios")
            .select("studio_id, revision, state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "points")
            .maybeSingle();
          if (ptRow?.state_json) {
            try {
              const reasonText = topic ? `师徒·${label}：${topic.slice(0, 32)}` : `师徒·${label}`;
              const nextPt = mutatePointsState(ptRow.state_json as Record<string, unknown>, {
                scope: "student",
                target: actorName,
                delta,
                reason: reasonText,
              });
              const topLog = Array.isArray(nextPt.logs) ? (nextPt.logs[0] as { id?: string } | undefined) : undefined;
              const { error: ptErr } = await context.adminDb
                .from("classroom_studios")
                .update({
                  revision: Number(ptRow.revision || 1) + 1,
                  state_json: nextPt,
                  updated_by: context.user.id,
                  updated_at: new Date().toISOString(),
                })
                .eq("workspace_id", context.workspaceId)
                .eq("studio_id", ptRow.studio_id)
                .eq("revision", ptRow.revision);
              if (!ptErr) {
                pointsLogId = topLog?.id;
                pointsSynced = true;
              }
            } catch {
              // Student missing from points roster — still record mentor check-in cleanly
            }
          }
        }

        return await loadAndMutateStudio(
          "mentor_pair",
          className,
          (st) => {
            const { state: next, entry } = recordMentorCheckin(st, {
              groupIndex,
              rubricId,
              label,
              actor,
              actorName,
              partnerName,
              topic,
              delta: syncPoints ? delta : undefined,
              pointsLogId,
            });
            return { state: next, extra: { entry, points_synced: pointsSynced } };
          },
          async (nextState) => {
            const reflex = await runMentorCheckinReflexCloud(context.adminDb, context.workspaceId, {
              className,
              groupIndex,
              label,
              actorName,
              partnerName: partnerName || null,
              topic: topic || null,
              delta: typeof delta === "number" ? delta : null,
              pointsSynced,
              mentorState: nextState,
            });
            return { reflex };
          },
        );
      }

      if (action === "classroom_mentor_undo") {
        const logId = text(body.log_id, 80) || undefined;
        let linkedPointsLogId: string | undefined;
        const resp = await loadAndMutateStudio("mentor_pair", className, (st) => {
          const { state: next, undone } = undoMentorCheckin(st, logId);
          linkedPointsLogId = undone.pointsLogId;
          return { state: next, extra: { undone } };
        });
        if (resp.status === 200 && linkedPointsLogId && body.sync_points !== false) {
          const { data: ptRow } = await context.adminDb
            .from("classroom_studios")
            .select("studio_id, revision, state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "points")
            .maybeSingle();
          if (ptRow?.state_json) {
            try {
              const { state: nextPt } = undoPointsLastLog(ptRow.state_json as Record<string, unknown>, linkedPointsLogId);
              await context.adminDb
                .from("classroom_studios")
                .update({
                  revision: Number(ptRow.revision || 1) + 1,
                  state_json: nextPt,
                  updated_by: context.user.id,
                  updated_at: new Date().toISOString(),
                })
                .eq("workspace_id", context.workspaceId)
                .eq("studio_id", ptRow.studio_id)
                .eq("revision", ptRow.revision);
            } catch {
              // Ignore if points log was already undone separately
            }
          }
        }
        return resp;
      }

      if (action === "classroom_mentor_push_comments") {
        const { data: mentorRow } = await context.adminDb
          .from("classroom_studios")
          .select("state_json")
          .eq("workspace_id", context.workspaceId)
          .eq("class_name", className)
          .eq("kind", "mentor_pair")
          .maybeSingle();
        if (!mentorRow?.state_json) {
          throw new ApiError(404, "studio_not_found", `未找到 ${className} 的师徒提问记录`);
        }
        return await loadAndMutateStudio("comments", className, (commentState) => {
          const res = appendMentorEvidenceToComments(commentState, mentorRow.state_json as Record<string, unknown>);
          return {
            state: res.state,
            extra: { appended_count: res.appendedCount, touched_students: res.touchedStudents },
          };
        });
      }

      if (action === "classroom_comment_save") {
        const studentName = text(body.student_name, 64) || "";
        const comment = typeof body.comment === "string" ? body.comment : undefined;
        const approved = typeof body.approved === "boolean" ? body.approved : undefined;
        return await loadAndMutateStudio("comments", className, (st) => {
          const { state: next, lint } = saveStudentCommentState(st, { studentName, comment, approved });
          return { state: next, extra: { lint } };
        });
      }

      if (action === "classroom_comment_ai_generate") {
        const requestedNames = Array.isArray(body.student_names)
          ? body.student_names.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 10)
          : text(body.student_name, 64)
            ? [text(body.student_name, 64)]
            : [];
        if (requestedNames.length === 0) {
          throw new ApiError(400, "missing_student", "请指定至少 1 名学生（单批最多 10 名）");
        }
        const tone = body.tone === "strict" ? "strict" : "warm";
        const lengthMode = body.length === "short" ? "short" : "standard";
        const force = body.force === true;
        const extraHint = text(body.extra_hint, 120) || "";
        const targetRange = lengthMode === "short" ? "85–110 字" : "120–155 字";

        const [
          { data: commentRow, error: cErr },
          { data: ptRow },
          { data: mentorRow },
          { data: evRows },
          { data: skillRow },
        ] = await Promise.all([
          context.adminDb
            .from("classroom_studios")
            .select("*")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "comments")
            .maybeSingle(),
          context.adminDb
            .from("classroom_studios")
            .select("state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "points")
            .maybeSingle(),
          context.adminDb
            .from("classroom_studios")
            .select("state_json")
            .eq("workspace_id", context.workspaceId)
            .eq("class_name", className)
            .eq("kind", "mentor_pair")
            .maybeSingle(),
          context.adminDb
            .from("student_events")
            .select("kind, summary, topic, observed_on, student_labels")
            .eq("workspace_id", context.workspaceId)
            .is("deleted_at", null)
            .order("observed_on", { ascending: false })
            .limit(120),
          context.adminDb
            .from("workspace_skills")
            .select("content")
            .eq("workspace_id", context.workspaceId)
            .eq("enabled", true)
            .ilike("skill_id", "%student-comments%")
            .limit(1)
            .maybeSingle(),
        ]);

        if (cErr) throw new ApiError(500, "db_error", `读取评语工作室失败：${cErr.message}`);
        if (!commentRow) throw new ApiError(404, "studio_not_found", `未找到 ${className} 的评语数据`);

        const row = commentRow as ClassroomStudioRow;
        const stateObj = (row.state_json || {}) as Record<string, unknown>;
        const allStudents = Array.isArray(stateObj.students)
          ? (stateObj.students as Array<Record<string, unknown>>)
          : [];

        const skippedApproved: string[] = [];
        const targetsToGen: Array<{ name: string; record: Record<string, unknown>; lowEvidence: boolean; packet: Record<string, unknown> }> = [];

        const ptStudents = Array.isArray((ptRow?.state_json as Record<string, unknown> | undefined)?.students)
          ? ((ptRow!.state_json as Record<string, unknown>).students as Array<Record<string, unknown>>)
          : [];
        const mentorLogs = Array.isArray((mentorRow?.state_json as Record<string, unknown> | undefined)?.logs)
          ? ((mentorRow!.state_json as Record<string, unknown>).logs as Array<Record<string, unknown>>)
          : [];
        const dbEvents = (evRows || []) as Array<{
          kind?: string;
          summary?: string;
          topic?: string;
          observed_on?: string;
          student_labels?: unknown;
        }>;

        for (const name of requestedNames) {
          const rec = allStudents.find((s) => String(s.name || "").trim() === name);
          if (!rec) continue;
          if (rec.approved === true && !force) {
            skippedApproved.push(name);
            continue;
          }
          const ev = (rec.evidence && typeof rec.evidence === "object" ? rec.evidence : {}) as Record<string, unknown>;
          const traits = Array.isArray(ev.traits) ? ev.traits.slice(0, 6) : [];
          const events = Array.isArray(ev.events) ? ev.events.slice(0, 8) : [];
          const insights = Array.isArray(ev.insights) ? ev.insights.slice(0, 4) : [];
          const errorPatterns = Array.isArray(ev.errorPatterns) ? ev.errorPatterns.slice(0, 4) : [];
          const trajectory = Array.isArray(ev.trajectory) ? ev.trajectory.slice(0, 4) : [];
          const strengths = Array.isArray(rec.strengths) ? rec.strengths.slice(0, 4) : [];
          const improvements = Array.isArray(rec.improvements) ? rec.improvements.slice(0, 4) : [];
          const extraEv = dbEvents
            .filter((e) => {
              if (!e.summary) return false;
              const labels = Array.isArray(e.student_labels) ? e.student_labels.map((x) => String(x || "")) : [];
              return labels.some((l) => l.trim() === name) || String(e.summary).includes(name);
            })
            .slice(0, 6)
            .map((e) => `${String(e.observed_on || "").slice(0, 10)} ${String(e.summary || "").slice(0, 80)}`);
          const ptRec = ptStudents.find((p) => String(p.name || "").trim() === name);
          const mLogs = mentorLogs
            .filter((m) => String(m.actorName || "") === name || String(m.partnerName || "") === name)
            .slice(0, 5)
            .map((m) => `${String(m.label || "")}${m.topic ? `(${String(m.topic).slice(0, 24)})` : ""}`);

          const factCount =
            traits.length +
            events.length +
            insights.length +
            errorPatterns.length +
            trajectory.length +
            strengths.length +
            improvements.length +
            extraEv.length +
            mLogs.length +
            (Number(ptRec?.total || 0) !== 0 ? 1 : 0);

          targetsToGen.push({
            name,
            record: rec,
            lowEvidence: factCount < 2,
            packet: {
              name,
              strengths,
              improvements,
              progress: String(rec.progress || "").slice(0, 120),
              traits,
              events: [...events, ...extraEv].slice(0, 10),
              insights,
              error_patterns: errorPatterns,
              trajectory,
              points_total: ptRec ? Number(ptRec.total || 0) : null,
              mentor_pair_records: mLogs,
              previous_draft: String(rec.comment || "").slice(0, 200) || null,
              low_evidence: factCount < 2,
            },
          });
        }

        if (targetsToGen.length === 0) {
          return json({
            ok: true,
            studio: row,
            generated: [],
            skipped_approved: skippedApproved,
            low_evidence_names: [],
            external_send: false,
          });
        }

        const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
        if (!llmCfg || !llmCfg.apiKey) {
          throw new ApiError(503, "llm_not_configured", "请先在「设置 → AI 模型与密钥」配置可用模型后再生成评语");
        }

        const skillGuide = String((skillRow as { content?: string } | null)?.content || "").slice(0, 1100);
        const toneInstruction =
          tone === "strict"
            ? "语气严谨务实、克制鼓励，指出具体可改进动作，不夸大。"
            : "语气温暖平实、像班主任面对面写给学生与家长的话，有具体画面感。";
        const systemPrompt = [
          "你是经验丰富的中学班主任，负责根据真实在校证据撰写个性化学生评语。",
          toneInstruction,
          `硬性要求：`,
          `1. 每条评语严格控制在 ${targetRange}（中文字符数）。`,
          `2. 严禁出现任何其他同学姓名（防串档）。`,
          `3. 严禁标签化/伤害性词语（笨、懒惰、差生、学渣、拖后腿、屡教不改、垫底等）。`,
          `4. 严禁套话与万能结尾（未来可期、再接再厉、更上一层楼、希望孩子越来越好、相信在老师和家长的共同努力下、如有任何问题欢迎随时联系、继续加油吧、表现优秀+态度认真叠词）。`,
          `5. 多名学生同时生成时，每条句式、开头、收尾必须明显不同，避免 2-gram 雷同。`,
          `6. 若某学生 low_evidence=true（证据偏少），严禁编造未提供的考试分数、奖项、职务或具体事件，只平实概括已有信息，并留出班主任补充空间。`,
          extraHint ? `7. 班主任本次补充要求：${extraHint}` : "",
          skillGuide ? `\n参考校本评语风格指南（节选）：\n${skillGuide}` : "",
          `\n必须严格输出 JSON 对象：{"comments":[{"name":"学生姓名","comment":"评语正文"}]}，不要输出 Markdown 代码块或多余解释。`,
        ]
          .filter(Boolean)
          .join("\n");

        const userPrompt = JSON.stringify(
          {
            class_name: className,
            term: String(stateObj.term || "当前学期"),
            students: targetsToGen.map((t) => t.packet),
          },
          null,
          0,
        );

        const isDeepSeek =
          llmCfg.baseUrl.toLowerCase().includes("deepseek") || llmCfg.modelId.toLowerCase().includes("deepseek");
        const callLlm = async (structured: boolean): Promise<Response> => {
          const payload: Record<string, unknown> = {
            model: llmCfg.modelId,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            temperature: extraHint ? 0.85 : 0.72,
            max_tokens: structured ? Math.max(2200, targetsToGen.length * 420) : Math.max(4096, targetsToGen.length * 600),
          };
          if (structured) {
            payload.response_format = { type: "json_object" };
            if (isDeepSeek) payload.thinking = { type: "disabled" };
          }
          return await fetch(`${llmCfg.baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "EduPi-Cloud-Runtime/2.0",
              Authorization: `Bearer ${llmCfg.apiKey}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(55_000),
          });
        };

        let llmResp = await callLlm(true);
        if (llmResp.status === 400) {
          llmResp = await callLlm(false);
        }
        if (!llmResp.ok) {
          const errTxt = await llmResp.text().catch(() => "");
          throw new ApiError(502, "comment_llm_failed", `AI 生成评语失败 (HTTP ${llmResp.status}): ${errTxt.slice(0, 120)}`);
        }
        const llmData = (await llmResp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawText = String(llmData.choices?.[0]?.message?.content || "").trim();
        const cleaned = rawText
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();

        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(cleaned) as Record<string, unknown>;
        } catch {
          const start = cleaned.indexOf("{");
          const end = cleaned.lastIndexOf("}");
          if (start >= 0 && end > start) {
            parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
          }
        }
        if (!parsed) {
          throw new ApiError(502, "comment_llm_invalid_json", "AI 返回格式异常，请重试");
        }

        const outMap = new Map<string, string>();
        if (Array.isArray(parsed.comments)) {
          for (const item of parsed.comments) {
            if (!item || typeof item !== "object") continue;
            const rec = item as Record<string, unknown>;
            const n = String(rec.name || "").trim();
            const c = String(rec.comment || "").trim();
            if (n && c) outMap.set(n, c);
          }
        } else if (typeof parsed.comment === "string" && targetsToGen.length === 1) {
          outMap.set(targetsToGen[0].name, parsed.comment.trim());
        }

        let nextState = stateObj;
        const generated: Array<{ name: string; comment: string; low_evidence: boolean; lint: unknown }> = [];
        const lowEvidenceNames: string[] = [];
        for (const t of targetsToGen) {
          const genText = outMap.get(t.name);
          if (!genText) continue;
          const res = applyAiGeneratedCommentDraft(nextState, {
            studentName: t.name,
            comment: genText,
            force,
            lowEvidence: t.lowEvidence,
          });
          nextState = res.state;
          if (!res.skippedApproved) {
            if (t.lowEvidence) lowEvidenceNames.push(t.name);
            generated.push({
              name: t.name,
              comment: genText,
              low_evidence: t.lowEvidence,
              lint: res.lint,
            });
          } else {
            skippedApproved.push(t.name);
          }
        }

        const { data: updated, error: updErr } = await context.adminDb
          .from("classroom_studios")
          .update({
            revision: row.revision + 1,
            state_json: nextState,
            updated_by: context.user.id,
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("studio_id", row.studio_id)
          .eq("revision", row.revision)
          .select("studio_id, class_name, kind, schema_version, revision, source, snapshot_as_of, state_json, updated_at")
          .maybeSingle();
        if (updErr) throw new ApiError(500, "db_error", `保存 AI 评语草稿失败：${updErr.message}`);
        if (!updated) {
          return json(
            {
              ok: false,
              error: "revision_conflict",
              code: "revision_conflict",
              message: "评语数据已有并发更新，请刷新后重试",
              external_send: false,
            },
            409,
          );
        }
        return json({
          ok: true,
          studio: updated,
          generated,
          skipped_approved: skippedApproved,
          low_evidence_names: lowEvidenceNames,
          external_send: false,
        });
      }
    } catch (err) {
      if (err instanceof StudioLogicError) {
        return json(
          {
            ok: false,
            error: err.code,
            code: err.code,
            message: err.message,
            ...(err.details || {}),
            external_send: false,
          },
          err.status,
        );
      }
      throw err;
    }
  }

  return null;
}
