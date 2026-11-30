"use client";

import { useState, type FormEvent } from "react";
import type { EducationContract, TeacherTask } from "@/lib/edupi-education-contract";
import type { EduPiKernelState } from "@/lib/edupi-kernel-client";
import type { TeacherContextSnapshot } from "@/lib/edupi-onboarding-types";
import { buildHomeQuickCommands, collectReadyDeliverables, type ReadyDeliverableItem } from "@/lib/edupi-ready-deliverables";

type Props = {
  data: EducationContract;
  context: TeacherContextSnapshot | null;
  kernelState: EduPiKernelState;
  today: string;
  runningAgentCount: number;
  onSendAgent: (prompt: string) => void;
  onOpenFile: (path: string) => void;
  onTaskDetail: (task: TeacherTask) => void;
  onOpenWorkspace: () => void;
};

export function EduPiHomeCommandCenter({
  data,
  context,
  kernelState,
  today,
  runningAgentCount,
  onSendAgent,
  onOpenFile,
  onTaskDetail,
  onOpenWorkspace,
}: Props) {
  const [command, setCommand] = useState("");
  const readyItems = collectReadyDeliverables(data, today, 3);
  const quickCommands = buildHomeQuickCommands(data, context, readyItems.length);
  const activePreparation = runningAgentCount > 0
    || kernelState.running > 0
    || (data.workCases ?? []).some((item) => item.currentState === "queued" || item.currentState === "running");

  const submitCommand = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (!trimmed) return;
    setCommand("");
    onSendAgent(trimmed);
  };

  const openDeliverable = (item: ReadyDeliverableItem) => {
    if (item.filePath) {
      onOpenFile(item.filePath);
      return;
    }
    if (item.task) onTaskDetail(item.task);
  };

  return (
    <section className="edupi-home-agent-hero" aria-label="EduPi 主控台">
      <form className="edupi-home-command-bar" onSubmit={submitCommand}>
        <span className="edupi-home-command-bar__spark" aria-hidden="true">✦</span>
        <input
          type="text"
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          placeholder="直接告诉 EduPi 要做什么，例如“备下一节课并打开”“查看王小明档案”…"
          aria-label="向 EduPi 下达指令"
          maxLength={600}
        />
        <button type="submit" className="edupi-home-command-bar__submit" disabled={!command.trim()}>
          让 EduPi 办
        </button>
      </form>
      <div className="edupi-home-command-chips" role="group" aria-label="常用指令">
        {quickCommands.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="edupi-home-command-chip"
            onClick={() => onSendAgent(chip.prompt)}
          >
            {chip.label}
          </button>
        ))}
        {activePreparation ? (
          <span className="edupi-home-command-pulse" role="status">
            <i aria-hidden="true" />
            后台正在提前准备…
          </span>
        ) : null}
      </div>
      {readyItems.length > 0 ? (
        <section className="edupi-ready-tray" aria-labelledby="edupi-ready-tray-title">
          <header className="edupi-ready-tray__header">
            <div>
              <span className="edupi-ready-tray__dot" aria-hidden="true" />
              <h2 id="edupi-ready-tray-title">已替你备好</h2>
              <em>{readyItems.length} 份可直接用</em>
            </div>
            <button type="button" onClick={onOpenWorkspace}>全部任务 ›</button>
          </header>
          <div className="edupi-ready-tray__grid">
            {readyItems.map((item) => (
              <article className="edupi-ready-card" key={item.id}>
                <div className="edupi-ready-card__meta">
                  <span className={`edupi-ready-card__badge is-${item.kind}`}>{item.badge}</span>
                </div>
                <strong className="edupi-ready-card__title">{item.title}</strong>
                <p className="edupi-ready-card__summary">{item.subtitle}</p>
                <div className="edupi-ready-card__actions">
                  <button
                    type="button"
                    className="is-primary"
                    onClick={() => openDeliverable(item)}
                  >
                    直接打开
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendAgent(item.refinePrompt)}
                  >
                    让 AI 微调
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </section>
  );
}
