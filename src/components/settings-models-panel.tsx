import { Check, RotateCcw, Search } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatIpcError } from "@/lib/ipc-error";
import { roderIpc } from "@/lib/roder-ipc";
import { groupModelsByProvider, modelKey, providerName, visibleModelIdsFor } from "@/lib/roder-models";
import { utilityModels } from "@/lib/utility-model";
import { useRoderStore } from "@/stores/roder-store";
import type { RoderModel } from "@/types/roder";
import { cn } from "@/lib/utils";

const MAX_U32 = 4_294_967_295;

export function parseContextWindowOverride(
  raw: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (!/^\d+$/u.test(trimmed)) {
    return { ok: false, error: "Enter a whole number of tokens, or leave empty for automatic." };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_U32) {
    return { ok: false, error: "Context window must be a positive integer." };
  }
  return { ok: true, value: parsed };
}

export function ModelsSettingsPanel(): React.JSX.Element {
  const models = useRoderStore((state) => state.models);
  const providers = useRoderStore((state) => state.providers);
  const selectedModel = useRoderStore((state) => state.selectedModel);
  const selectedModelProvider = useRoderStore((state) => state.selectedModelProvider);
  const hiddenModelIds = useRoderStore((state) => state.hiddenModelIds);
  const setModelVisibility = useRoderStore((state) => state.setModelVisibility);
  const resetVisibleModels = useRoderStore((state) => state.resetVisibleModels);
  const utilityModel = useRoderStore((state) => state.utilityModel);
  const setUtilityModel = useRoderStore((state) => state.setUtilityModel);

  const [query, setQuery] = useState("");
  const [contextWindowDraft, setContextWindowDraft] = useState("");
  const [savedContextWindow, setSavedContextWindow] = useState<number | null>(null);
  const [contextWindowBusy, setContextWindowBusy] = useState(false);
  const [contextWindowSaved, setContextWindowSaved] = useState(false);
  const [contextWindowError, setContextWindowError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void roderIpc
      .settings()
      .then((settings) => {
        if (!mounted) return;
        const current = settings.model_context_window ?? null;
        setSavedContextWindow(current);
        setContextWindowDraft(current !== null ? String(current) : "");
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  async function saveContextWindowOverride(nextRaw: string): Promise<void> {
    const parsed = parseContextWindowOverride(nextRaw);
    if (!parsed.ok) {
      setContextWindowError(parsed.error);
      setContextWindowSaved(false);
      return;
    }
    setContextWindowBusy(true);
    setContextWindowError(null);
    setContextWindowSaved(false);
    try {
      const result = await roderIpc.setModelContextWindow(parsed.value);
      const nextValue = result.model_context_window ?? null;
      setSavedContextWindow(nextValue);
      setContextWindowDraft(nextValue !== null ? String(nextValue) : "");
      setContextWindowSaved(true);
    } catch (err) {
      setContextWindowError(formatIpcError(err));
    } finally {
      setContextWindowBusy(false);
    }
  }

  const visibleIds = visibleModelIdsFor(models, hiddenModelIds);
  const visibleSet = new Set(visibleIds);
  const filteredModels = filterModels(models, query);
  const grouped = groupModelsByProvider(filteredModels);
  const customised = hiddenModelIds.length > 0;
  const utilityOptions = [
    { value: "auto", label: "Automatic (lightweight)" },
    { value: "off", label: "Off" },
    ...utilityModels(models).map((model) => ({
      value: modelKey(model),
      label: `${model.displayName || model.name || model.id} (${providerName(model.modelProvider)})`,
    })),
  ];
  if (!utilityOptions.some((option) => option.value === utilityModel)) {
    utilityOptions.push({ value: utilityModel, label: `${utilityModel} (unavailable)` });
  }

  const savedDraftText = savedContextWindow !== null ? String(savedContextWindow) : "";
  const contextWindowDirty = contextWindowDraft.trim() !== savedDraftText;

  return (
    <section className="rounded-xl bg-card shadow-sm ring-1 ring-border/70">
      <header className="flex items-start justify-between gap-6 border-b border-border px-5 py-4">
        <div>
          <h1 className="text-base font-medium">Models</h1>
          <p className="mt-1 text-base text-muted-foreground">
            {visibleIds.length} of {models.length} configured models shown in the composer
          </p>
        </div>
        <Button variant="ghost" size="sm" disabled={!customised} onClick={resetVisibleModels}>
          <RotateCcw className="size-3.5" />
          Show all
        </Button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <div id="utility-model-label" className="text-base font-medium">
            Utility model
          </div>
          <p id="utility-model-help" className="mt-1 text-base text-muted-foreground">
            Creates a short sidebar title from the opening message. Automatic may use another configured provider.
          </p>
        </div>
        <Select items={utilityOptions} value={utilityModel} onValueChange={(value) => value && setUtilityModel(value)}>
          <SelectTrigger
            aria-labelledby="utility-model-label"
            aria-describedby="utility-model-help"
            className="w-auto max-w-full ring-1 ring-border"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72 overflow-y-auto">
            {utilityOptions.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2 border-b border-border px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <label htmlFor="model-context-window-input" className="text-base font-medium">
              Model context window
            </label>
            <p className="mt-1 text-base text-muted-foreground">
              Override the context token limit for models. Leave empty for the automatic model default.
            </p>
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void saveContextWindowOverride(contextWindowDraft);
            }}
          >
            <input
              id="model-context-window-input"
              type="number"
              inputMode="numeric"
              min={1}
              step={1024}
              value={contextWindowDraft}
              disabled={contextWindowBusy}
              placeholder="Auto (default)"
              aria-label="Model context window override"
              className="h-8 w-40 rounded-lg border border-border bg-background px-3 font-mono text-sm text-foreground outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              onChange={(event) => {
                setContextWindowDraft(event.currentTarget.value);
                setContextWindowError(null);
                setContextWindowSaved(false);
              }}
            />
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={contextWindowBusy || (!contextWindowDirty && contextWindowSaved)}
            >
              {contextWindowSaved && !contextWindowDirty ? <Check className="size-3.5" /> : null}
              {contextWindowBusy ? "Saving" : contextWindowSaved && !contextWindowDirty ? "Saved" : "Apply"}
            </Button>
            {savedContextWindow !== null && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={contextWindowBusy}
                onClick={() => void saveContextWindowOverride("")}
              >
                Reset
              </Button>
            )}
          </form>
        </div>
        {contextWindowError && (
          <p role="alert" className="text-sm text-destructive">
            {contextWindowError}
          </p>
        )}
      </div>

      <div className="flex h-12 items-center gap-3 border-b border-border px-5">
        <Search className="size-4 text-muted-foreground" />
        <input
          value={query}
          aria-label="Search models"
          className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
          placeholder="Search models"
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </div>

      {models.length === 0 ? (
        <div className="px-5 py-8 text-base text-muted-foreground">
          {providers.length > 0
            ? "No models are available for configured providers. Set up a provider on the Providers page."
            : "No providers or models loaded from the app-server."}
        </div>
      ) : filteredModels.length === 0 ? (
        <div className="px-5 py-8 text-base text-muted-foreground">No matching models.</div>
      ) : (
        <div className="divide-y divide-border">
          {grouped.map((group) => (
            <section key={group.provider} className="px-5 py-4">
              <h2 className="mb-2 text-base font-medium text-muted-foreground">
                {formatModelGroupHeading(group.provider)}
              </h2>
              <div className="space-y-1">
                {group.models.map((model) => {
                  const key = modelKey(model);
                  const visible = visibleSet.has(key);
                  return (
                    <ModelVisibilityRow
                      key={key}
                      model={model}
                      selected={model.id === selectedModel && model.modelProvider === selectedModelProvider}
                      visible={visible}
                      disabled={visible && visibleIds.length <= 1}
                      onToggle={() => setModelVisibility(key, !visible)}
                    />
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

export function ModelVisibilityRow({
  model,
  selected,
  visible,
  disabled,
  onToggle,
}: {
  model: RoderModel;
  selected: boolean;
  visible: boolean;
  disabled: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const switchId = useId();
  const label = model.displayName || model.name || model.id;

  return (
    <div
      className={cn(
        "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors",
        visible ? "text-foreground hover:bg-accent/70" : "text-muted-foreground hover:bg-accent/40",
      )}
    >
      <Switch
        id={switchId}
        checked={visible}
        disabled={disabled}
        aria-label={`Show ${label} in composer`}
        onCheckedChange={() => onToggle()}
      />
      <label htmlFor={switchId} className={cn("min-w-0 flex-1", !disabled && "cursor-pointer")}>
        <div className="flex items-center gap-2">
          <span className="truncate text-base">{label}</span>
          {selected && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-sm text-muted-foreground">Selected</span>
          )}
        </div>
        {model.description && (
          <div className="mt-0.5 truncate text-base text-muted-foreground">{model.description}</div>
        )}
      </label>
      {visible && <Check className="size-4 shrink-0 text-primary" />}
    </div>
  );
}

function formatModelGroupHeading(provider: string): string {
  const normalized = provider.trim().toLowerCase();
  if (normalized === "claude-code") return "Claude Code";
  if (normalized === "roder-cloud") return "Roder Cloud";
  if (normalized === "opencode-go") return "OpenCode Go";
  if (normalized === "xiaomi-mimo") return "Xiaomi MiMo";
  if (normalized === "kimi-code") return "Kimi Code";
  return providerName(provider);
}

function filterModels(models: RoderModel[], query: string): RoderModel[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return models;
  }
  return models.filter((model) =>
    `${model.displayName ?? ""} ${model.name} ${model.id} ${model.modelProvider}`.toLowerCase().includes(needle),
  );
}
