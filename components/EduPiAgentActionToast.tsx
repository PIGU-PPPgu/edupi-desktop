"use client";

import { useEffect, useState } from "react";

export type EduPiAgentActionNotice = {
  id: string;
  label: string;
  previousSearch: string | null;
  closeDrawerOnUndo?: boolean;
};

type Props = {
  notice: EduPiAgentActionNotice | null;
  onUndo: (notice: EduPiAgentActionNotice) => void;
  onDismiss: () => void;
};

const AUTO_DISMISS_MS = 5_500;

export function EduPiAgentActionToast({ notice, onUndo, onDismiss }: Props) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!notice || paused) return;
    const timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notice, paused, onDismiss]);

  if (!notice) return null;

  return (
    <div
      className="edupi-agent-action-toast"
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="edupi-agent-action-toast__dot" aria-hidden="true" />
      <span className="edupi-agent-action-toast__text">EduPi {notice.label}</span>
      {notice.previousSearch !== null ? (
        <button
          type="button"
          className="edupi-agent-action-toast__undo"
          onClick={() => onUndo(notice)}
        >
          返回上页
        </button>
      ) : null}
      <button
        type="button"
        className="edupi-agent-action-toast__close"
        aria-label="关闭操作提示"
        title="关闭"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
