import { Check, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { backendDisplayName } from "@/components/agent-backend-picker";
import {
  CompletionMenuCount,
  CompletionMenuList,
  CompletionMenuOption,
  CompletionMenuShell,
} from "@/components/composer-completion-popup";
import { Button } from "@/components/ui/button";
import { completionOptionId, moveCompletionIndex } from "@/lib/composer-completions";
import { formatModelRef, modelRefKey } from "@/lib/model-ref";
import { groupModelsByProvider, modelKey, providerName } from "@/lib/roder-models";
import type { AgentBackendId, RoderModel } from "@/types/roder";

type NativeModelPickerProps = {
  models: RoderModel[];
  otherBackendModels?: RoderModel[];
  selectedModel: string;
  selectedModelProvider: string;
  onDismiss: () => void;
  onSelect: (modelId: string, modelProvider: string, backend?: AgentBackendId) => void;
};

type IndexedPickerModel = {
  model: RoderModel;
  index: number;
  targetBackend?: AgentBackendId;
};

export function NativeModelPicker({
  models,
  otherBackendModels = [],
  selectedModel,
  selectedModelProvider,
  onDismiss,
  onSelect,
}: NativeModelPickerProps): React.JSX.Element | null {
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();
  const visibleActiveModels = filteredModels(models, query);
  const activeRefs = new Set(models.map((model) => modelRefKey(model)));
  const visibleOtherModels = filteredModels(
    otherBackendModels.filter((model) => !activeRefs.has(modelRefKey(model))),
    query,
  );
  const allVisibleEntries: IndexedPickerModel[] = [
    ...visibleActiveModels.map((model, index) => ({ model, index })),
    ...visibleOtherModels.map((model, offset) => ({
      model,
      index: visibleActiveModels.length + offset,
      targetBackend: model.backend ?? "roder",
    })),
  ];
  const modelGroups = groupModelsByProvider(
    visibleActiveModels.map((model, index) => ({
      model,
      index,
      modelProvider: model.modelProvider,
      upstreamProvider: model.upstreamProvider,
    })),
  );
  const otherEntries = allVisibleEntries.slice(visibleActiveModels.length);
  const activeIndex = boundedModelIndex(highlightedIndex, allVisibleEntries.length);

  useEffect(() => {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  return (
    <section
      className="pointer-events-auto absolute inset-x-0 bottom-full mb-2 mx-auto w-full max-w-3xl px-5"
      aria-label="Choose model"
    >
      <CompletionMenuShell surface="card" className="ring-border/70">
        <div className="flex h-11 items-center gap-2 border-b border-border/70 px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            aria-label="Search models"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onDismiss();
                return;
              }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (allVisibleEntries.length === 0) {
                  return;
                }
                setHighlightedIndex((index) =>
                  moveCompletionIndex(index, allVisibleEntries.length, event.key === "ArrowDown" ? "next" : "previous"),
                );
                return;
              }
              if (event.key === "Enter") {
                const entry = allVisibleEntries[activeIndex];
                if (entry) {
                  event.preventDefault();
                  onSelect(entry.model.id, entry.model.modelProvider, entry.targetBackend);
                }
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
            placeholder="Search models or backend/provider/model"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-7 rounded-full text-muted-foreground"
            aria-label="Close model picker"
            onClick={onDismiss}
          >
            <X className="size-4" />
          </Button>
        </div>

        <CompletionMenuList id={listboxId} ariaLabel="Model completions">
          {allVisibleEntries.length > 0 ? (
            <>
              {modelGroups.map((group) => (
                <div key={group.provider}>
                  <div className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {providerName(group.provider)}
                  </div>
                  {group.models.map(({ model, index }) => {
                    const active = index === activeIndex;
                    const selectedModelRow =
                      model.id === selectedModel && model.modelProvider === selectedModelProvider;
                    const providerMeta = model.upstreamProvider || model.modelProvider;
                    return (
                      <CompletionMenuOption
                        key={modelKey(model)}
                        id={completionOptionId(listboxId, index)}
                        index={index}
                        active={active}
                        className={selectedModelRow ? "text-foreground" : undefined}
                        onHighlight={setHighlightedIndex}
                        onClick={() => onSelect(model.id, model.modelProvider)}
                      >
                        <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                          <span className="font-medium">{modelName(model)}</span>
                          <span className="text-muted-foreground"> - {providerMeta}</span>
                        </span>
                        {selectedModelRow && <Check className="size-4 shrink-0 text-foreground" />}
                      </CompletionMenuOption>
                    );
                  })}
                </div>
              ))}
              {otherEntries.length > 0 && (
                <div key="other-connected-backends">
                  <div className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Other connected backends
                  </div>
                  {otherEntries.map(({ model, index, targetBackend }) => {
                    const active = index === activeIndex;
                    const canonicalRef = model.modelRef || formatModelRef(model);
                    return (
                      <CompletionMenuOption
                        key={`other:${modelRefKey(model)}`}
                        id={completionOptionId(listboxId, index)}
                        index={index}
                        active={active}
                        onHighlight={setHighlightedIndex}
                        onClick={() => onSelect(model.id, model.modelProvider, targetBackend)}
                      >
                        <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                          <span className="font-medium">{modelName(model)}</span>
                          <span className="text-muted-foreground"> - {canonicalRef}</span>
                        </span>
                        {targetBackend && (
                          <span className="shrink-0 rounded-md bg-muted/50 px-1.5 py-0.5 text-xs text-muted-foreground">
                            {backendDisplayName(targetBackend)}
                          </span>
                        )}
                      </CompletionMenuOption>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="px-3 py-4 text-base text-muted-foreground">
              {models.length === 0 && otherBackendModels.length === 0
                ? "Configure a provider in Settings to choose models"
                : "No matching models"}
            </div>
          )}
        </CompletionMenuList>
        {allVisibleEntries.length > 8 && <CompletionMenuCount>{allVisibleEntries.length} matches</CompletionMenuCount>}
      </CompletionMenuShell>
    </section>
  );
}

export function filterPickerModels(models: RoderModel[], query: string): RoderModel[] {
  return filteredModels(models, query);
}

function filteredModels(models: RoderModel[], query: string): RoderModel[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return models;
  }
  return models.filter((model) => {
    const canonicalRef = model.modelRef || formatModelRef(model);
    return `${model.displayName ?? ""} ${model.name} ${model.id} ${model.modelProvider} ${model.upstreamProvider ?? ""} ${model.backend ?? ""} ${canonicalRef}`
      .toLowerCase()
      .includes(normalizedQuery);
  });
}

function modelName(model: RoderModel): string {
  return model.displayName || model.name || model.id;
}

function boundedModelIndex(index: number, itemCount: number): number {
  return Math.max(0, Math.min(index, itemCount - 1));
}
