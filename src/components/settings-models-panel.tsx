import { Check, RotateCcw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { groupModelsByProvider, modelKey, providerName, visibleModelIdsFor } from "@/lib/roder-models";
import { utilityModels } from "@/lib/utility-model";
import { useRoderStore } from "@/stores/roder-store";
import type { RoderModel } from "@/types/roder";
import { cn } from "@/lib/utils";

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

  const visibleIds = useMemo(() => visibleModelIdsFor(models, hiddenModelIds), [models, hiddenModelIds]);
  const visibleSet = useMemo(() => new Set(visibleIds), [visibleIds]);
  const filteredModels = useMemo(() => filterModels(models, query), [models, query]);
  const grouped = useMemo(() => groupModelsByProvider(filteredModels), [filteredModels]);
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

function ModelVisibilityRow({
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
  return (
    <button
      type="button"
      className={cn(
        "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors",
        visible ? "text-foreground hover:bg-accent/70" : "text-muted-foreground hover:bg-accent/40",
      )}
      disabled={disabled}
      onClick={onToggle}
    >
      <VisibilitySwitch checked={visible} disabled={disabled} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-base">{model.displayName || model.name || model.id}</span>
          {selected && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-base text-muted-foreground">Selected</span>
          )}
        </div>
        {model.description && (
          <div className="mt-0.5 truncate text-base text-muted-foreground">{model.description}</div>
        )}
      </div>
      {visible && <Check className="size-4 shrink-0 text-primary" />}
    </button>
  );
}

function VisibilitySwitch({ checked, disabled }: { checked: boolean; disabled: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        "relative h-6 w-10 shrink-0 rounded-full transition-colors",
        checked ? "bg-primary" : "bg-muted",
        disabled && "opacity-50",
      )}
    >
      <span
        className={cn(
          "absolute left-1 top-1 size-4 rounded-full bg-white transition-transform",
          checked && "translate-x-4",
        )}
      />
    </span>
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
