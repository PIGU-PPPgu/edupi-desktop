import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { validReminderAction } = await jiti.import("./edupi-reminder-action.ts");
const { updateReminderStore } = await jiti.import("./edupi-reminder-store.ts");

test("validReminderAction accepts read_all with wildcard id", () => {
  assert.equal(validReminderAction({ id: "*", type: "read_all" }), true);
});

test("updateReminderStore read_all marks active unread reminders read atomically and stays idempotent", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "edupi-reminders-read-all-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "reminders.json");
  const snapshot = {
    a: { taskId: "task-1", title: "教案已准备好", completion: "ready", identity: "id-1" },
    b: { taskId: "task-2", title: "今日简报", completion: "brief", identity: "id-2" },
  };

  const initial = await updateReminderStore(file, snapshot, undefined, 1_700_000_000_000);
  assert.equal(initial.items.filter((item) => !item.read).length, 2);

  const afterFirst = await updateReminderStore(file, snapshot, { id: "*", type: "read_all" }, 1_700_000_005_000);
  assert.equal(afterFirst.items.filter((item) => !item.read).length, 0);
  assert.equal(afterFirst.items.every((item) => item.read === true && item.handled === false), true);

  // Calling read_all again when nothing is unread must stay idempotent and never throw.
  const afterSecond = await updateReminderStore(file, snapshot, { id: "*", type: "read_all" }, 1_700_000_010_000);
  assert.equal(afterSecond.items.filter((item) => !item.read).length, 0);
});
