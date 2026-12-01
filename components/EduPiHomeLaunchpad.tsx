"use client";

import type { TeacherTask } from "@/lib/edupi-education-contract";
import { taskDisplayTitle, taskKey, taskTypeLabel, type WorkbenchView } from "@/lib/edupi-workbench";

type ArtworkKind = "chat" | "teaching" | "students" | "materials" | "workspace" | "calendar" | "insights";

const services: Array<{ title: string; view: WorkbenchView; art: ArtworkKind }> = [
  { title: "课前准备", view: "teaching", art: "teaching" },
  { title: "学生档案", view: "students", art: "students" },
  { title: "材料整理", view: "materials", art: "materials" },
];
const boards: Array<{ title: string; view: WorkbenchView; art: ArtworkKind }> = [
  { title: "工作区", view: "workspace", art: "workspace" },
  { title: "日程", view: "calendar", art: "calendar" },
  { title: "观察与洞察", view: "insights", art: "insights" },
];

function Arrow() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>;
}

function ServiceGlyph({ kind }: { kind: ArtworkKind }) {
  return (
    <span className={`edupi-bento-glyph is-${kind}`} aria-hidden="true">
      {kind === "chat" ? (
        <svg viewBox="0 0 64 64" fill="none">
          <circle cx="32" cy="32" r="28" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1.2" strokeDasharray="10 6" />
          <path d="M19 25c8-2.4 18-2.4 26 0M26 25v18M38 25v13.5c0 4 1.8 5.2 5 3.6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : kind === "teaching" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21V5.5Z" />
          <path d="M8.5 8h7M8.5 12h5" />
          <path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" />
        </svg>
      ) : kind === "students" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9.5" cy="8.5" r="3.5" />
          <path d="M3.5 19.5c.8-3.6 3.1-5.5 6-5.5s5.2 1.9 6 5.5" />
          <circle cx="17" cy="9.5" r="2.2" />
          <path d="M17.4 14.3c1.8.4 3 1.7 3.6 4.2" />
        </svg>
      ) : kind === "materials" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H10l2 2h5.5A2.5 2.5 0 0 1 20 9.5v8A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5v-10Z" />
          <path d="M9 13.5h6M12 10.5v6" />
        </svg>
      ) : kind === "workspace" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
          <path d="M9.2 4v16M14.8 4v16M6.2 9h.1M11.9 9h.1M17.5 9h.1M6.2 13h.1M11.9 13h.1" />
        </svg>
      ) : kind === "calendar" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M8 3.2v3.6M16 3.2v3.6M3.5 10h17M8.5 14h2M13.5 14h2M8.5 17.5h2" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 19.5h16M6.5 16l3.8-4.2 3.2 2.4 4.5-6.7" />
          <circle cx="18" cy="7.5" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      )}
    </span>
  );
}

export function EduPiHomeLaunchpad({ tasks, tasksAvailable, scopeLabel, onNavigate, onOpenTask }: {
  tasks: TeacherTask[];
  tasksAvailable: boolean;
  scopeLabel: string;
  onNavigate: (view: WorkbenchView) => void;
  onOpenTask: (task: TeacherTask) => void;
}) {
  return <div className="edupi-home-launchpad">
    <div className="edupi-home-launchpad__top">
      <section className="edupi-home-start" aria-label="快捷开始">
        <ServiceGlyph kind="chat" />
        <div><h2>AI 协作</h2>{scopeLabel ? <p>{scopeLabel}</p> : null}</div>
        <button type="button" onClick={() => onNavigate("chat")}>打开对话 <Arrow /></button>
      </section>
      <section className="edupi-home-services" aria-labelledby="edupi-home-services-title">
        <header><h2 id="edupi-home-services-title">常用服务</h2></header>
        <div>
          {services.map((item) => (
            <button type="button" key={item.view} className={`is-${item.art}`} onClick={() => onNavigate(item.view)}>
              <ServiceGlyph kind={item.art} />
              <strong>{item.title}</strong>
              <span className="edupi-bento-corner" aria-hidden="true"><Arrow /></span>
            </button>
          ))}
        </div>
      </section>
    </div>
    <section className="edupi-home-recent" aria-labelledby="edupi-home-recent-title">
      <header><h2 id="edupi-home-recent-title">近期任务</h2><button type="button" onClick={() => onNavigate("workspace")}>全部任务 <Arrow /></button></header>
      {tasks.length ? <ul>{tasks.slice(0, 6).map((task, index) => <li key={taskKey(task)}><button type="button" aria-label={`打开任务：${taskDisplayTitle(task)}`} onClick={() => onOpenTask(task)}><span className={`edupi-home-task-orb is-${index % 3}`} aria-hidden="true"><i /><b /></span><span className="edupi-home-recent__text"><strong>{taskDisplayTitle(task)}</strong><small>{taskTypeLabel(task)}{task.dueDate ? ` · ${task.dueDate.slice(5).replace("-", "/")} 截止` : " · 日期待确认"}</small></span><span className="edupi-home-recent__arrow"><Arrow /></span></button></li>)}</ul> : <p className="edupi-home-recent__empty">{tasksAvailable ? "暂无待处理任务" : "任务暂不可用"}</p>}
    </section>
    <section className="edupi-home-boards" aria-labelledby="edupi-home-boards-title">
      <header><h2 id="edupi-home-boards-title">看板</h2></header>
      <div>{boards.map((item) => <button type="button" key={item.view} className={`is-${item.art}`} onClick={() => onNavigate(item.view)}><ServiceGlyph kind={item.art} /><strong>{item.title}</strong><span><Arrow /></span></button>)}</div>
    </section>
  </div>;
}
