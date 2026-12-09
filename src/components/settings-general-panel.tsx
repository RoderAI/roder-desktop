import { Check, RefreshCw, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { BACKEND_ORDER, backendDisplayName } from "@/components/agent-backend-picker";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { BusySubmitAction } from "@/lib/busy-submit";
import { formatIpcError } from "@/lib/ipc-error";
import { useComposerPreferencesStore } from "@/stores/composer-preferences-store";
import {
  roderIpc,
  type HostedWebSearchMode,
  type SearchIndexStatus,
  type ShellSettings,
  type WebSearchSettings,
} from "@/lib/roder-ipc";
import {
  modelKey,
  providerName,
  reasoningEffortsFor,
  resolveReasoningEffort,
  selectedModelRecord as resolveSelectedModelRecord,
  visibleModelsFor,
} from "@/lib/roder-models";
import { useRoderStore } from "@/stores/roder-store";
import type {
  AgentBackendId,
  InferenceRoutingOptionDescriptor,
  ModelSelectionMode,
  ReasoningEffort,
  RoderModel,
} from "@/types/roder";
import { cn } from "@/lib/utils";

const FALLBACK_REASONING_OPTIONS: ReasoningEffort[] = ["low", "medium", "high", "xhigh", "ultra"];

const WEB_SEARCH_ITEMS: Record<HostedWebSearchMode, string> = {
  disabled: "Disabled",
  cached: "Cached",
  live: "Live",
};

const FALLBACK_SHELL_OPTIONS = ["/bin/zsh", "/bin/bash", "/bin/sh"];

export function generalReasoningOptionsFor(
  model: Pick<RoderModel, "reasoningEfforts"> | undefined,
  currentValue?: ReasoningEffort,
): ReasoningEffort[] {
  const declared = reasoningEffortsFor(model);
  if (declared.length > 0) {
    return declared;
  }
  if (currentValue && !FALLBACK_REASONING_OPTIONS.includes(currentValue)) {
    return [...FALLBACK_REASONING_OPTIONS, currentValue];
  }
  return FALLBACK_REASONING_OPTIONS;
}

export function effectiveGeneralReasoning(
  model: Pick<RoderModel, "defaultReasoningEffort" | "reasoningEfforts"> | undefined,
  currentValue: ReasoningEffort,
): ReasoningEffort {
  const resolved = resolveReasoningEffort(model, currentValue);
  return resolved ?? currentValue;
}

export function formatSearchIndexSummary(status: SearchIndexStatus | null): string {
  if (!status) {
    return "Status unavailable";
  }
  const stateLabel: Record<SearchIndexStatus["state"], string> = {
    disabled: "Disabled",
    missing: "Not built yet",
    building: "Building…",
    ready: "Ready",
    stale: "Stale",
    failed: "Failed",
    cleared: "Cleared",
  };
  const parts: string[] = [stateLabel[status.state] ?? status.state];
  if (typeof status.documentCount === "number") {
    parts.push(`${status.documentCount.toLocaleString()} ${status.documentCount === 1 ? "doc" : "docs"}`);
  }
  if (typeof status.indexBytes === "number" && status.indexBytes > 0) {
    parts.push(formatBytes(status.indexBytes));
  }
  return parts.join(" · ");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function GeneralSettingsPanel(): React.JSX.Element {
  const hydrated = useRoderStore((state) => state.hydrated);
  const allModels = useRoderStore((state) => state.models);
  const routingOptions = useRoderStore((state) => state.routingOptions);
  const hiddenModelIds = useRoderStore((state) => state.hiddenModelIds);
  const defaultModel = useRoderStore((state) => state.defaultModel);
  const defaultModelProvider = useRoderStore((state) => state.defaultModelProvider);
  const defaultSelectionMode = useRoderStore((state) => state.defaultSelectionMode);
  const defaultReasoning = useRoderStore((state) => state.defaultReasoning);
  const activeBackend = useRoderStore((state) => state.activeBackend);
  const agentBackends = useRoderStore((state) => state.agentBackends);
  const workspaces = useRoderStore((state) => state.workspaces);
  const selectedWorkspaceId = useRoderStore((state) => state.selectedWorkspaceId);
  const selectAgentBackend = useRoderStore((state) => state.selectAgentBackend);
  const setDefaultModel = useRoderStore((state) => state.setDefaultModel);
  const setDefaultAutoModel = useRoderStore((state) => state.setDefaultAutoModel);
  const setDefaultReasoning = useRoderStore((state) => state.setDefaultReasoning);
  const saveDefaults = useRoderStore((state) => state.saveDefaults);

  const [saving, setSaving] = useState(false);
  const [switchingBackend, setSwitchingBackend] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedWorkspace = workspaces.find((workspace) => workspace.id === selectedWorkspaceId);
  const workspacePath =
    selectedWorkspace?.roots.find((root) => root.id === selectedWorkspace.defaultRootId)?.path ??
    selectedWorkspace?.roots[0]?.path;

  const backendOrder = BACKEND_ORDER;
  const backendItems = Object.fromEntries(
    backendOrder.map((id) => [id, agentBackends[id]?.name ?? backendDisplayName(id)]),
  );

  async function handleSelectBackend(next: AgentBackendId): Promise<void> {
    if (next === activeBackend || switchingBackend) {
      return;
    }
    setSwitchingBackend(true);
    setError(null);
    try {
      await selectAgentBackend(next);
    } catch (backendError) {
      setError(formatIpcError(backendError));
    } finally {
      setSwitchingBackend(false);
    }
  }

  const models = visibleModelsFor(allModels, hiddenModelIds);
  const selectedModelRecord = resolveSelectedModelRecord(models, defaultModel, defaultModelProvider) ?? models[0];
  const modelItems = Object.fromEntries([
    ...routingOptions.map((option) => [autoModelValue(option), option.label]),
    ...models.map((model) => [modelValue(model), modelName(model)]),
  ]);
  const selectedAutoOption =
    defaultSelectionMode.type === "auto"
      ? routingOptions.find((option) => option.id === defaultSelectionMode.optionId)
      : undefined;
  const selectedValue = selectedAutoOption
    ? autoModelValue(selectedAutoOption)
    : selectedModelRecord
      ? modelValue(selectedModelRecord)
      : "";

  const reasoningModel = selectedAutoOption ? undefined : selectedModelRecord;
  const reasoningOptions = generalReasoningOptionsFor(reasoningModel, defaultReasoning);
  const effectiveReasoningValue = effectiveGeneralReasoning(reasoningModel, defaultReasoning);

  async function saveDefaultControls(): Promise<void> {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      if (effectiveReasoningValue !== defaultReasoning) {
        setDefaultReasoning(effectiveReasoningValue);
      }
      await saveDefaults();
      setSaved(true);
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
        <header className="flex items-start justify-between gap-4 border-b border-border px-4 py-3">
          <div>
            <h1 className="text-base font-medium">General</h1>
            <p className="mt-1 text-base text-muted-foreground">Defaults for threads without their own settings</p>
          </div>
          <Button variant="accent" size="sm" disabled={!hydrated || saving} onClick={() => void saveDefaultControls()}>
            {saved ? <Check className="size-3.5" /> : <Save className="size-3.5" />}
            {saving ? "Saving" : saved ? "Saved" : "Save defaults"}
          </Button>
        </header>

        <div className="divide-y divide-border px-4">
          <SettingsRow
            label="Agent backend"
            description={
              agentBackends[activeBackend]?.description ?? "Choose which agent runtime executes your sessions."
            }
          >
            <Select
              items={backendItems}
              value={activeBackend}
              disabled={switchingBackend}
              onValueChange={(value) => {
                const backend = backendOrder.find((id) => id === value);
                if (backend) {
                  void handleSelectBackend(backend);
                }
              }}
            >
              <SelectTrigger className="w-[220px] max-w-full border border-border bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {backendOrder.map((id) => {
                    const info = agentBackends[id];
                    const suffix =
                      id === "roder"
                        ? ""
                        : info?.connected
                          ? ` (${info.modelCount} ${info.modelCount === 1 ? "model" : "models"})`
                          : info?.runtimeInstalled
                            ? " (connect)"
                            : " (not installed)";
                    return (
                      <SelectItem key={id} value={id}>
                        {backendItems[id]}
                        {suffix}
                      </SelectItem>
                    );
                  })}
                </SelectGroup>
              </SelectContent>
            </Select>
          </SettingsRow>

          <SettingsRow label="Model" description={selectedModelDescription(defaultSelectionMode, selectedModelRecord)}>
            <Select
              items={modelItems}
              value={selectedValue}
              disabled={models.length === 0 && routingOptions.length === 0}
              onValueChange={(value) => {
                const autoOption = routingOptions.find((candidate) => autoModelValue(candidate) === value);
                if (autoOption) {
                  setDefaultAutoModel(autoOption.id);
                  return;
                }
                const model = models.find((candidate) => modelValue(candidate) === value);
                setDefaultModel(model?.id ?? "", model?.modelProvider);
                const nextReasoning = resolveReasoningEffort(model, defaultReasoning);
                if (nextReasoning && nextReasoning !== defaultReasoning) {
                  setDefaultReasoning(nextReasoning);
                }
              }}
            >
              <SelectTrigger className="w-[260px] max-w-full border border-border bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="w-[300px]">
                <SelectGroup>
                  {routingOptions.map((option) => (
                    <SelectItem key={autoModelValue(option)} value={autoModelValue(option)}>
                      {option.label}
                    </SelectItem>
                  ))}
                  {models.map((model) => (
                    <SelectItem key={modelValue(model)} value={modelValue(model)}>
                      {modelName(model)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </SettingsRow>

          <SettingsRow label="Reasoning" description="Thinking effort used when starting new turns">
            <Select
              items={Object.fromEntries(reasoningOptions.map((reasoning) => [reasoning, reasoningLabel(reasoning)]))}
              value={effectiveReasoningValue}
              onValueChange={(value) => setDefaultReasoning((value ?? "medium") as ReasoningEffort)}
            >
              <SelectTrigger className="w-[220px] max-w-full border border-border bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {reasoningOptions.map((reasoning) => (
                    <SelectItem key={reasoning} value={reasoning}>
                      {reasoningLabel(reasoning)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </SettingsRow>
        </div>

        {error && <div className="border-t border-border px-4 py-2 text-base text-destructive">{error}</div>}
      </section>

      <ComposerSettingsCard />

      <EngineRuntimeSettingsCard workspacePath={workspacePath} />
    </div>
  );
}

const BUSY_SUBMIT_ITEMS: Record<BusySubmitAction, string> = {
  queue: "Queue",
  steer: "Steer",
};

function ComposerSettingsCard(): React.JSX.Element {
  const busySubmitAction = useComposerPreferencesStore((state) => state.busySubmitAction);
  const setBusySubmitAction = useComposerPreferencesStore((state) => state.setBusySubmitAction);
  return (
    <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
      <header className="border-b border-border px-4 py-3">
        <h2 className="text-base font-medium">Composer</h2>
        <p className="mt-1 text-base text-muted-foreground">How messages behave while Roder is working</p>
      </header>
      <div className="divide-y divide-border px-4">
        <SettingsRow
          label="Send while running"
          description="Queue waits for the run to finish. Steer redirects it. Shift+Enter or Shift-click does the other."
        >
          <Select
            items={BUSY_SUBMIT_ITEMS}
            value={busySubmitAction}
            onValueChange={(value) => {
              if (value === "queue" || value === "steer") setBusySubmitAction(value);
            }}
          >
            <SelectTrigger
              aria-label="Send while running"
              className="w-[220px] max-w-full border border-border bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {(Object.keys(BUSY_SUBMIT_ITEMS) as BusySubmitAction[]).map((action) => (
                  <SelectItem key={action} value={action}>
                    {BUSY_SUBMIT_ITEMS[action]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingsRow>
      </div>
    </section>
  );
}

export function EngineRuntimeSettingsCard({ workspacePath }: { workspacePath?: string }): React.JSX.Element {
  const [refreshCount, setRefreshCount] = useState(0);
  const [settledRequest, setSettledRequest] = useState<string | null>(null);
  const [webSearch, setWebSearch] = useState<WebSearchSettings>({ mode: "cached" });
  const [searchIndexEnabled, setSearchIndexEnabled] = useState(false);
  const [indexStatus, setIndexStatus] = useState<SearchIndexStatus | null>(null);
  const [shellSettings, setShellSettings] = useState<ShellSettings>({ shell: "", options: [] });
  const [dynamicContextEnabled, setDynamicContextEnabled] = useState(false);
  const [busyControl, setBusyControl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const requestKey = `${workspacePath ?? ""}:${refreshCount}`;
  const loading = settledRequest !== requestKey;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [settingsResult, statusResult] = await Promise.all([
          roderIpc.settings(),
          roderIpc.searchIndexStatus(workspacePath).catch(() => null),
        ]);
        if (cancelled) return;
        if (settingsResult.web_search) {
          setWebSearch(settingsResult.web_search);
        }
        if (settingsResult.search_index) {
          setSearchIndexEnabled(settingsResult.search_index.enabled);
        }
        if (settingsResult.shell) {
          setShellSettings(settingsResult.shell);
        }
        if (typeof settingsResult.file_backed_dynamic_context === "boolean") {
          setDynamicContextEnabled(settingsResult.file_backed_dynamic_context);
        }
        if (statusResult?.status) {
          setIndexStatus(statusResult.status);
        }
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(formatIpcError(err));
        }
      } finally {
        if (!cancelled) {
          setSettledRequest(requestKey);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspacePath, requestKey]);

  function refreshRuntime(): void {
    setError(null);
    setRefreshCount((count) => count + 1);
  }

  async function handleWebSearchChange(nextMode: HostedWebSearchMode): Promise<void> {
    setBusyControl("web-search");
    setError(null);
    try {
      const result = await roderIpc.setWebSearch({ mode: nextMode });
      setWebSearch(result.web_search);
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      setBusyControl(null);
    }
  }

  async function handleSearchIndexToggle(enabled: boolean): Promise<void> {
    setBusyControl("search-index");
    setError(null);
    try {
      const result = await roderIpc.setSearchIndex(enabled);
      setSearchIndexEnabled(result.search_index.enabled);
      const statusResult = await roderIpc.searchIndexStatus(workspacePath).catch(() => null);
      if (statusResult?.status) {
        setIndexStatus(statusResult.status);
      }
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      setBusyControl(null);
    }
  }

  async function handleSearchIndexAction(action: "rebuild" | "clear"): Promise<void> {
    setBusyControl(`search-index-${action}`);
    setError(null);
    try {
      const result =
        action === "rebuild"
          ? await roderIpc.rebuildSearchIndex(workspacePath)
          : await roderIpc.clearSearchIndex(workspacePath);
      setIndexStatus(result.status);
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      setBusyControl(null);
    }
  }

  async function handleShellChange(nextShell: string): Promise<void> {
    setBusyControl("shell");
    setError(null);
    try {
      const result = await roderIpc.setShell(nextShell);
      setShellSettings(result.shell);
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      setBusyControl(null);
    }
  }

  async function handleDynamicContextToggle(enabled: boolean): Promise<void> {
    setBusyControl("dynamic-context");
    setError(null);
    try {
      const result = await roderIpc.setFileBackedDynamicContext(enabled);
      setDynamicContextEnabled(result.enabled);
    } catch (err) {
      setError(formatIpcError(err));
    } finally {
      setBusyControl(null);
    }
  }

  const shellOptions = Array.from(
    new Set([
      ...(shellSettings.shell ? [shellSettings.shell] : []),
      ...(shellSettings.options.length > 0 ? shellSettings.options : FALLBACK_SHELL_OPTIONS),
    ]),
  );
  const shellItems = Object.fromEntries(shellOptions.map((shell) => [shell, shell]));
  const currentShell = shellSettings.shell || shellOptions[0] || "";
  const indexActionBusy = busyControl === "search-index-rebuild" || busyControl === "search-index-clear";
  const webSearchDescription =
    webSearch.external_enabled && webSearch.external_provider
      ? `Hosted search mode (external provider active: ${webSearch.external_provider})`
      : "Control how the engine retrieves web results during turns";

  return (
    <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
      <header className="flex items-start justify-between gap-4 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-base font-medium">Engine Runtime</h2>
          <p className="mt-1 text-base text-muted-foreground">
            Live engine capabilities, indexing, and shell environment
          </p>
        </div>
        <Button variant="ghost" size="sm" disabled={loading || busyControl !== null} onClick={() => refreshRuntime()}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          Refresh
        </Button>
      </header>

      <div className="divide-y divide-border px-4">
        <SettingsRow label="Web search" description={webSearchDescription}>
          <Select
            items={WEB_SEARCH_ITEMS}
            value={webSearch.mode}
            disabled={loading || busyControl === "web-search"}
            onValueChange={(value) => {
              if (value === "disabled" || value === "cached" || value === "live") {
                void handleWebSearchChange(value);
              }
            }}
          >
            <SelectTrigger aria-label="Web search mode" className="w-[220px] max-w-full border border-border bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {(Object.keys(WEB_SEARCH_ITEMS) as HostedWebSearchMode[]).map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {WEB_SEARCH_ITEMS[mode]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingsRow>

        <div className="space-y-2.5 py-3">
          <div className="grid grid-cols-1 items-start gap-2 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-4">
            <div className="min-w-0">
              <div className="text-base font-medium">Semantic code index</div>
              <div className="mt-0.5 max-w-[440px] text-base text-muted-foreground">
                Index workspace files for faster semantic retrieval across turns
              </div>
            </div>
            <Switch
              aria-label="Enable semantic code index"
              checked={searchIndexEnabled}
              disabled={loading || busyControl === "search-index"}
              onCheckedChange={(next) => void handleSearchIndexToggle(next)}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/35 px-3 py-2">
            <div className="min-w-0 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{formatSearchIndexSummary(indexStatus)}</span>
              {indexStatus?.message ? <span className="ml-2">{indexStatus.message}</span> : null}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={loading || !searchIndexEnabled || indexActionBusy}
                onClick={() => void handleSearchIndexAction("rebuild")}
              >
                <RefreshCw className={cn("size-3.5", busyControl === "search-index-rebuild" && "animate-spin")} />
                Rebuild
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={loading || indexActionBusy}
                onClick={() => void handleSearchIndexAction("clear")}
              >
                <Trash2 className="size-3.5" />
                Clear
              </Button>
            </div>
          </div>
        </div>

        <SettingsRow label="Default shell" description="Command shell used for engine tool execution">
          <Select
            items={shellItems}
            value={currentShell}
            disabled={loading || busyControl === "shell" || shellOptions.length === 0}
            onValueChange={(value) => {
              if (value) {
                void handleShellChange(value);
              }
            }}
          >
            <SelectTrigger aria-label="Default shell" className="w-[220px] max-w-full border border-border bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {shellOptions.map((shell) => (
                  <SelectItem key={shell} value={shell}>
                    {shell}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingsRow>

        <SettingsRow
          label="File-backed dynamic context"
          description="Persist dynamic context artifacts to files to keep large prompts lean"
        >
          <Switch
            aria-label="Enable file-backed dynamic context"
            checked={dynamicContextEnabled}
            disabled={loading || busyControl === "dynamic-context"}
            onCheckedChange={(next) => void handleDynamicContextToggle(next)}
          />
        </SettingsRow>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-t border-border px-4 py-2 text-base text-destructive"
        >
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" onClick={() => refreshRuntime()}>
            Retry
          </Button>
        </div>
      )}
    </section>
  );
}

function SettingsRow({
  label,
  description,
  children,
}: {
  label: string;
  description: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-1 items-start gap-2 py-3 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-4">
      <div className="min-w-0">
        <div className="text-base font-medium">{label}</div>
        <div className="mt-0.5 max-w-[440px] text-base text-muted-foreground">{description}</div>
      </div>
      {children}
    </div>
  );
}

function modelName(model: RoderModel): string {
  return model.displayName || model.name || model.id;
}

function modelValue(model: RoderModel): string {
  return modelKey(model);
}

function autoModelValue(option: InferenceRoutingOptionDescriptor): string {
  return `auto:${option.id}`;
}

function selectedModelDescription(selectionMode: ModelSelectionMode, model: RoderModel | undefined): string {
  if (selectionMode.type === "auto") {
    return selectionMode.label || "Auto routing";
  }
  if (!model) {
    return "Models will appear after the app-server finishes loading.";
  }
  return `${providerName(model.modelProvider)} / ${model.id}`;
}

export function reasoningLabel(reasoning: ReasoningEffort): string {
  if (reasoning === "xhigh") {
    return "Extra high";
  }
  if (reasoning === "ultra") {
    return "Ultra";
  }
  if (reasoning === "none") {
    return "None";
  }
  if (reasoning === "minimal") {
    return "Minimal";
  }
  if (reasoning === "max") {
    return "Max";
  }
  return reasoning.slice(0, 1).toUpperCase() + reasoning.slice(1);
}
