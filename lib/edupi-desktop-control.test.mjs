import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { validateDesktopCommand, desktopControlLabel } = await jiti.import("./edupi-desktop-control.ts");

test("desktop control accepts only allowlisted EduPi navigation commands", () => {
  assert.deepEqual(validateDesktopCommand({ action: "navigate", view: "calendar" }), { action: "navigate", view: "calendar" });
  assert.deepEqual(validateDesktopCommand({ action: "navigate", view: "teaching" }), { action: "navigate", view: "teaching" });
  assert.deepEqual(validateDesktopCommand({ action: "navigate", view: "homeroom" }), { action: "navigate", view: "homeroom" });
  assert.deepEqual(validateDesktopCommand({ action: "navigate", view: "workspace" }), { action: "navigate", view: "workspace" });
  assert.deepEqual(validateDesktopCommand({ action: "open_task", taskId: "task-a", stage: "evidence" }), { action: "open_task", taskId: "task-a", stage: "evidence" });
  assert.deepEqual(validateDesktopCommand({ action: "open_document", documentId: "daily:2026-09-08" }), { action: "open_document", documentId: "daily:2026-09-08" });
  assert.throws(() => validateDesktopCommand({ action: "open_document", documentId: "../../secret" }));
  assert.deepEqual(validateDesktopCommand({ action: "open_file", relativePath: ".edupi/output/教案.docx" }), { action: "open_file", relativePath: ".edupi/output/教案.docx" });
  assert.deepEqual(validateDesktopCommand({ action: "open_file", relativePath: "./.edupi/output/课前讲义.md" }), { action: "open_file", relativePath: ".edupi/output/课前讲义.md" });
  assert.deepEqual(validateDesktopCommand({ action: "open_student", student: "王小明" }), { action: "open_student", student: "王小明" });
  assert.deepEqual(validateDesktopCommand({ action: "open_proactive" }), { action: "open_proactive" });
  assert.deepEqual(validateDesktopCommand({ action: "open_reminders" }), { action: "open_reminders" });
  assert.deepEqual(validateDesktopCommand({ action: "open_context" }), { action: "open_context" });
  assert.deepEqual(validateDesktopCommand({ action: "set_inspector", open: true }), { action: "set_inspector", open: true });
  assert.deepEqual(validateDesktopCommand({ action: "show_window" }), { action: "show_window" });
  assert.equal(desktopControlLabel({ action: "navigate", view: "calendar" }), "已打开「日程」");
  assert.equal(desktopControlLabel({ action: "open_file", relativePath: ".edupi/output/教案.docx" }), "已打开文件「教案.docx」");
  assert.equal(desktopControlLabel({ action: "open_student", student: "王小明" }), "已打开学生档案「王小明」");
});

test("desktop control rejects arbitrary script, selector, review, and malformed task actions", () => {
  for (const value of [
    { action: "eval", script: "location.reload()" },
    { action: "click", selector: "button" },
    { action: "review", taskId: "task-a", decision: "accept" },
    { action: "open_task", taskId: "" },
    { action: "open_task", taskId: "task-a", stage: "delete" },
    { action: "open_file", relativePath: "/etc/passwd" },
    { action: "open_file", relativePath: ".edupi/../.ssh/id_rsa" },
    { action: "open_file", relativePath: "notes/secret.md" },
    { action: "open_file", relativePath: ".edupi\\output\\a.docx" },
    { action: "open_student", student: "" },
    { action: "open_student", student: "../王小明" },
    { action: "open_student", student: "<script>" },
    { action: "navigate", view: "models" },
  ]) {
    assert.throws(() => validateDesktopCommand(value), /不支持|无效|不能为空/);
  }
});
