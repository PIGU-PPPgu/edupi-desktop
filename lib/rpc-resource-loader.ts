import { DefaultResourceLoader, type ExtensionFactory, type ResourceLoader } from "@earendil-works/pi-coding-agent";

type LoaderOptions = ConstructorParameters<typeof DefaultResourceLoader>[0];
export type RpcToolMode = { disabled: boolean; exactToolNames?: string[] };

export function rpcResourceOptions(base: LoaderOptions, mode: RpcToolMode, hostFactories: ExtensionFactory[] = []): LoaderOptions {
  return {
    ...base,
    ...(mode.disabled ? {
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      additionalExtensionPaths: [],
      additionalSkillPaths: [],
      additionalPromptTemplatePaths: [],
      additionalThemePaths: [],
      appendSystemPromptOverride: () => [],
    } : {}),
    extensionFactories: [
      ...hostFactories,
      ...(mode.disabled ? [] : base.extensionFactories ?? []),
      (pi) => {
        // Reload re-registers direct custom tools even without extensions.
        // Keep the host's empty-tool choice effective after that registration.
        pi.on("session_start", () => {
          if (mode.disabled) pi.setActiveTools([]);
          else if (mode.exactToolNames) pi.setActiveTools(mode.exactToolNames);
        });
        pi.on("before_agent_start", () => {
          if (!mode.disabled) {
            if (mode.exactToolNames) pi.setActiveTools(mode.exactToolNames);
            return undefined;
          }
          pi.setActiveTools([]);
          return { systemPrompt: "" };
        });
      },
    ],
  };
}

/** Keep separate loaders so tool-free reloads never rediscover extensions. */
export function createRpcResourceLoader(
  initial: ResourceLoader,
  options: LoaderOptions | (() => LoaderOptions),
  mode: RpcToolMode,
  hostFactories: ExtensionFactory[] = [],
): ResourceLoader {
  const resolveOptions = (): LoaderOptions => (typeof options === "function" ? options() : options);
  const skillPathsSignature = (opts: LoaderOptions): string =>
    JSON.stringify(opts?.additionalSkillPaths ?? []);
  let current = initial;
  let enabled = mode.disabled ? undefined : initial;
  let disabled = mode.disabled ? initial : undefined;
  let enabledSkillSig = mode.disabled ? null : skillPathsSignature(resolveOptions());
  return {
    getExtensions: () => current.getExtensions(),
    getSkills: () => current.getSkills(),
    getPrompts: () => current.getPrompts(),
    getThemes: () => current.getThemes(),
    getAgentsFiles: () => current.getAgentsFiles(),
    getSystemPrompt: () => current.getSystemPrompt(),
    getSystemPromptSource: () => current.getSystemPromptSource(),
    getAppendSystemPrompt: () => current.getAppendSystemPrompt(),
    getAppendSystemPromptSources: () => current.getAppendSystemPromptSources(),
    extendResources: (paths) => { if (!mode.disabled) current.extendResources(paths); },
    async reload(reloadOptions) {
      const latestOptions = resolveOptions();
      const latestSkillSig = skillPathsSignature(latestOptions);
      let next = mode.disabled ? disabled : enabled;
      const skillPathsChanged = !mode.disabled && enabled !== undefined && latestSkillSig !== enabledSkillSig;
      if (!next || skillPathsChanged) {
        // A loaded SDK loader clears its extension cache on reload. Before the
        // first enable or when dynamic skill roots change, clear cached extensions
        // through an existing loader without running stale third-party factories.
        if (!mode.disabled && disabled) await disabled.reload(reloadOptions);
        next = new DefaultResourceLoader(rpcResourceOptions(latestOptions, mode, hostFactories));
        if (mode.disabled) {
          disabled = next;
        } else {
          enabled = next;
          enabledSkillSig = latestSkillSig;
        }
      }
      await next.reload(reloadOptions);
      current = next;
    },
  };
}
