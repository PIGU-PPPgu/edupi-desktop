"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { openExternal } from "@/lib/desktop-native";
import type { PublicQuestionBankStatus, QuestionBankProviderId } from "@/lib/edupi-question-bank-mcp";

type ApiResponse = {
  ok?: boolean;
  error?: string;
  flow?: PublicQuestionBankStatus["pendingFlow"];
  providers?: PublicQuestionBankStatus[];
  toolCount?: number;
};

async function dataUrlToPngBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

export function EduPiQuestionBankCard() {
  const [providers, setProviders] = useState<PublicQuestionBankStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [errorBanner, setErrorBanner] = useState("");
  const [apiKeyDraft, setApiKeyDraft] = useState("");

  const loadStatuses = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await fetch("/api/edupi/question-banks", { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;
      if (!response.ok || !data?.ok || !Array.isArray(data.providers)) {
        if (!silent) setErrorBanner(data?.error || "暂时无法读取题库连接状态");
        return;
      }
      setProviders(data.providers);
      setErrorBanner("");
    } catch {
      if (!silent) setErrorBanner("暂时无法读取题库连接状态");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatuses(false);
  }, [loadStatuses]);

  const hasPendingFlow = providers.some(
    (item) => item.pendingFlow && (item.pendingFlow.status === "waiting" || item.pendingFlow.status === "exchanging"),
  );

  useEffect(() => {
    if (!hasPendingFlow) return;
    const timer = window.setInterval(() => {
      void loadStatuses(true);
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [hasPendingFlow, loadStatuses]);

  const setProviderFeedback = useCallback((provider: QuestionBankProviderId, message: string) => {
    setFeedback((prev) => ({ ...prev, [provider]: message }));
  }, []);

  const startOAuth = useCallback(async (provider: QuestionBankProviderId) => {
    setBusyProvider(provider);
    setProviderFeedback(provider, "");
    try {
      const response = await fetch("/api/edupi/question-banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start_oauth", provider }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;
      if (Array.isArray(data?.providers)) setProviders(data.providers);
      if (!response.ok || !data?.ok || !data.flow?.authorizeUrl) {
        setProviderFeedback(provider, data?.error || "无法发起授权，请稍后重试");
        return;
      }
      setProviderFeedback(provider, "已在浏览器打开登录授权页，支持微信扫码或手机号登录，完成后将自动同步。");
      void openExternal(data.flow.authorizeUrl).catch(() => {
        setProviderFeedback(provider, "请点击下方「在浏览器打开授权页」完成登录。");
      });
    } catch {
      setProviderFeedback(provider, "发起授权失败，请检查网络连接");
    } finally {
      setBusyProvider(null);
    }
  }, [setProviderFeedback]);

  const testConnection = useCallback(async (provider: QuestionBankProviderId) => {
    setBusyProvider(provider);
    setProviderFeedback(provider, "");
    try {
      const response = await fetch("/api/edupi/question-banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", provider }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;
      if (Array.isArray(data?.providers)) setProviders(data.providers);
      if (!response.ok || !data?.ok) {
        setProviderFeedback(provider, data?.error || "连接检测失败");
        return;
      }
      setProviderFeedback(provider, `连接正常，可用 ${data.toolCount ?? 0} 个题库工具。`);
    } catch {
      setProviderFeedback(provider, "连接检测失败");
    } finally {
      setBusyProvider(null);
    }
  }, [setProviderFeedback]);

  const disconnect = useCallback(async (provider: QuestionBankProviderId) => {
    setBusyProvider(provider);
    setProviderFeedback(provider, "");
    try {
      const response = await fetch("/api/edupi/question-banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disconnect", provider }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;
      if (Array.isArray(data?.providers)) setProviders(data.providers);
      setProviderFeedback(provider, response.ok && data?.ok ? "已断开连接" : (data?.error || "断开失败"));
    } catch {
      setProviderFeedback(provider, "断开失败");
    } finally {
      setBusyProvider(null);
    }
  }, [setProviderFeedback]);

  const submitApiKey = useCallback(async (event: FormEvent, provider: QuestionBankProviderId) => {
    event.preventDefault();
    const trimmed = apiKeyDraft.trim();
    if (!trimmed) {
      setProviderFeedback(provider, "请先粘贴 MCP 密钥");
      return;
    }
    setBusyProvider(provider);
    setProviderFeedback(provider, "");
    try {
      const response = await fetch("/api/edupi/question-banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_api_key", provider, apiKey: trimmed }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;
      if (Array.isArray(data?.providers)) setProviders(data.providers);
      if (!response.ok || !data?.ok) {
        setProviderFeedback(provider, data?.error || "密钥校验失败");
        return;
      }
      setApiKeyDraft("");
      setProviderFeedback(provider, "密钥校验通过，已直连 21世纪教育题库。");
    } catch {
      setProviderFeedback(provider, "密钥校验失败");
    } finally {
      setBusyProvider(null);
    }
  }, [apiKeyDraft, setProviderFeedback]);

  const copyQrImage = useCallback(async (provider: QuestionBankProviderId, qrDataUrl: string) => {
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const blob = await dataUrlToPngBlob(qrDataUrl);
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setProviderFeedback(provider, "二维码图片已复制到剪贴板，可直接粘贴发送。");
        return;
      }
      setProviderFeedback(provider, "当前环境不支持复制图片，请点击「保存二维码」。");
    } catch {
      setProviderFeedback(provider, "复制图片失败，可改用「保存二维码」。");
    }
  }, [setProviderFeedback]);

  const downloadQrImage = useCallback((provider: QuestionBankProviderId, qrDataUrl: string) => {
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `edupi-${provider}-oauth-qr.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setProviderFeedback(provider, "已保存二维码图片。");
  }, [setProviderFeedback]);

  const copyAuthorizeUrl = useCallback(async (provider: QuestionBankProviderId, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setProviderFeedback(provider, "授权链接已复制，请在本机浏览器打开登录。");
    } catch {
      setProviderFeedback(provider, "复制链接失败");
    }
  }, [setProviderFeedback]);

  return (
    <section className="edupi-qb-section" aria-label="题库与教学资源">
      <header className="edupi-qb-section__head">
        <div>
          <h2>题库与教学资源</h2>
          <p>连接后，EduPi 在备课与对话中可直接搜真题、组卷和检索课件教案。</p>
        </div>
        <button type="button" onClick={() => void loadStatuses(false)} disabled={loading}>
          {loading ? "读取中…" : "刷新"}
        </button>
      </header>

      {errorBanner ? <p className="edupi-qb-error" role="alert">{errorBanner}</p> : null}

      <div className="edupi-qb-grid">
        {providers.map((item) => {
          const busy = busyProvider === item.id;
          const pending = item.pendingFlow;
          const message = feedback[item.id] || item.lastError || pending?.error || "";
          return (
            <article key={item.id} className="edupi-qb-card" data-qb-provider={item.id}>
              <div className="edupi-qb-card__top">
                <div>
                  <h3>{item.name}</h3>
                  <p>{item.tagline}</p>
                </div>
                <span className={`edupi-qb-badge${item.connected ? " is-connected" : pending ? " is-pending" : ""}`}>
                  {item.connected
                    ? item.authMode === "api_key" ? "已连接 · 密钥" : "已连接"
                    : pending ? "等待授权" : "未连接"}
                </span>
              </div>

              {item.connected ? (
                <div className="edupi-qb-card__meta">
                  <span>{item.toolCount > 0 ? `${item.toolCount} 个可用工具` : "连接就绪"}</span>
                  {item.tools.length > 0 ? (
                    <small>{item.tools.slice(0, 4).map((t) => t.name).join(" · ")}</small>
                  ) : null}
                </div>
              ) : null}

              <div className="edupi-qb-card__actions">
                {item.connected ? (
                  <>
                    <button type="button" disabled={busy} onClick={() => void testConnection(item.id)}>
                      {busy ? "检测中…" : "测试连接"}
                    </button>
                    <button type="button" disabled={busy} onClick={() => void disconnect(item.id)}>
                      断开连接
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="edupi-admin-primary"
                      disabled={busy}
                      onClick={() => void startOAuth(item.id)}
                    >
                      {busy ? "正在发起授权…" : pending ? "重新发起授权" : "打开浏览器扫码授权"}
                    </button>
                    {pending ? (
                      <button type="button" disabled={busy} onClick={() => void disconnect(item.id)}>
                        取消
                      </button>
                    ) : null}
                  </>
                )}
              </div>

              {pending && !item.connected ? (
                <div className="edupi-qb-pending">
                  <div className="edupi-qb-pending__qr">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pending.qrDataUrl} alt={`${item.shortName}授权二维码`} width={132} height={132} />
                  </div>
                  <div className="edupi-qb-pending__body">
                    <strong>{pending.status === "exchanging" ? "正在换取授权凭证…" : "等待浏览器完成登录授权…"}</strong>
                    <p>请在本机浏览器中微信扫码或输入手机号登录，回调到本机后将自动完成连接。</p>
                    <div className="edupi-qb-pending__btns">
                      <button type="button" onClick={() => void openExternal(pending.authorizeUrl)}>
                        在浏览器打开
                      </button>
                      <button type="button" onClick={() => void copyAuthorizeUrl(item.id, pending.authorizeUrl)}>
                        复制链接
                      </button>
                      <button type="button" onClick={() => void copyQrImage(item.id, pending.qrDataUrl)}>
                        复制二维码
                      </button>
                      <button type="button" onClick={() => downloadQrImage(item.id, pending.qrDataUrl)}>
                        保存二维码
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {item.supportsApiKey && !item.connected ? (
                <details className="edupi-qb-apikey">
                  <summary>使用校网通 MCP 密钥直连</summary>
                  <form onSubmit={(event) => void submitApiKey(event, item.id)}>
                    <input
                      type="password"
                      value={apiKeyDraft}
                      onChange={(event) => setApiKeyDraft(event.target.value)}
                      placeholder="粘贴 21世纪教育 MCP API Key"
                      autoComplete="off"
                    />
                    <button type="submit" disabled={busy || !apiKeyDraft.trim()}>
                      {busy ? "验证中…" : "保存并验证"}
                    </button>
                  </form>
                </details>
              ) : null}

              {message ? (
                <p className={`edupi-qb-feedback${item.lastError || pending?.error ? " is-error" : ""}`} role="status">
                  {message}
                </p>
              ) : (
                <p className="edupi-qb-note">{item.note}</p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
