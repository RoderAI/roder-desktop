import { Popover } from "@base-ui/react/popover";
import { nativeBrowserOverlayRef } from "@/lib/native-browser-overlays";
import { Slider } from "@base-ui/react/slider";
import { Check, Layers3, Search, Settings2, Sparkles, X, Zap } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { BackendIcon } from "@/components/agent-backend-picker";
import { useModelPickerSelection, type ModelPickerSelectionInput } from "@/components/composer-controls";
import { ProviderLogo } from "@/components/provider-logo";
import { DropdownTriggerChevron, dropdownMenuTriggerVariants } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { chooseModelPickerItem, type ModelPickerItem } from "@/lib/model-picker";
import { modelLogoProvider } from "@/lib/model-logo-provider";
import { displayModelName } from "@/lib/roder-models";
import {
  buildHarnessCatalog,
  effortName,
  effortShortName,
  filterHarnessCatalog,
  harnessEntryKey,
  harnessLabel,
  supportsFastMode,
  type HarnessEntry,
  type HarnessGroup,
} from "@/lib/unified-model-picker";
import { cn } from "@/lib/utils";
import type { AgentBackendId, ReasoningEffort, RoderModel } from "@/types/roder";

export type UnifiedModelPickerProps = ModelPickerSelectionInput & {
  disabled?: boolean;
  /** Why models on other harnesses cannot be chosen right now; omit when they can. */
  harnessLockedReason?: string;
  fastMode: boolean;
  onChange: (model: string, provider?: string) => void;
  onAutoChange: (optionId: string) => void;
  onReasoningChange: (reasoning: ReasoningEffort) => void;
  onFastModeChange: (enabled: boolean) => void;
};

const rowSelector = "[data-unified-model-row]:not(:disabled)";

/** One composer control for harness, model, thinking effort and Fast mode. */
export function UnifiedModelPicker(props: UnifiedModelPickerProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [harnessFilter, setHarnessFilter] = useState<AgentBackendId | undefined>();
  const searchRef = useRef<HTMLInputElement>(null);
  const scrolledToSelection = useRef(false);
  const { activeBackend, selectAgentBackend, navigate, groups, selectedModelItem, selectedAutoItem, shownReasoning } =
    useModelPickerSelection(props);

  const catalog = buildHarnessCatalog(groups, activeBackend);
  const shown = filterHarnessCatalog(catalog, query, harnessFilter);
  const selection = describeSelection(activeBackend, selectedModelItem, selectedAutoItem);
  const { efforts, fastModeAvailable, name: triggerName } = selection;
  const fastModeOn = props.fastMode && fastModeAvailable;
  const isSelected = (entry: HarnessEntry) => entry.key === selection.key;

  function choose(entry: HarnessEntry): void {
    if (props.fastMode && !supportsFastMode(entry)) props.onFastModeChange(false);
    chooseModelPickerItem(entry.item, {
      onChange: props.onChange,
      onAutoChange: props.onAutoChange,
      onCrossBackendChange: (backend, model, provider) => {
        void (async () => {
          if (backend !== activeBackend) await selectAgentBackend(backend);
          props.onChange(model, provider);
        })();
      },
      onProviderSetup: (provider) => openProviderSettings(provider),
    });
  }

  function openProviderSettings(provider?: string): void {
    setOpen(false);
    void navigate({
      to: "/settings/$section",
      params: { section: "providers" },
      search: (previous) => (provider ? { ...previous, setupProvider: provider } : previous),
    });
  }

  function moveFocus(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const list = event.currentTarget.closest("[data-unified-model-picker]");
    const rows = Array.from(list?.querySelectorAll<HTMLElement>(rowSelector) ?? []);
    if (rows.length === 0) return;
    event.preventDefault();
    const from = rows.indexOf(event.currentTarget);
    if (event.key === "ArrowUp" && from <= 0) {
      searchRef.current?.focus();
      return;
    }
    const next = from < 0 ? 0 : Math.min(from + (event.key === "ArrowDown" ? 1 : -1), rows.length - 1);
    rows[next]?.focus();
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        scrolledToSelection.current = false;
        setQuery("");
        setHarnessFilter(undefined);
      }}
    >
      <Popover.Trigger
        disabled={props.disabled}
        data-unified-model-picker-trigger=""
        className={cn(
          dropdownMenuTriggerVariants({ variant: "pill" }),
          "min-w-0 max-w-full gap-1.5 px-2 text-sm @[520px]:px-2.5 @[520px]:text-base",
        )}
        aria-label={`Choose model and effort: ${triggerName} on ${harnessLabel(activeBackend)}${
          efforts.length > 0 ? `, ${effortName(shownReasoning)} effort` : ""
        }${fastModeOn ? ", Fast mode on" : ""}`}
        title={`${triggerName} on ${harnessLabel(activeBackend)}`}
      >
        <TriggerContent
          selection={selection}
          harness={activeBackend}
          effort={effortShortName(shownReasoning)}
          fastMode={fastModeOn}
        />
        <DropdownTriggerChevron className="size-3.5 @[520px]:size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Backdrop
          ref={nativeBrowserOverlayRef}
          className="model-picker-backdrop fixed inset-0 z-50 bg-black/15 dark:bg-black/45"
        />
        <Popover.Positioner side="top" align="end" sideOffset={8} collisionPadding={12} className="z-50">
          <Popover.Popup
            data-unified-model-picker=""
            initialFocus={searchRef}
            className="model-picker-popup relative flex h-[min(21rem,var(--available-height))] w-[min(36.5rem,var(--available-width),calc(100vw-1.5rem))] overflow-hidden rounded-2xl bg-popover text-base font-medium text-popover-foreground shadow-2xl ring-1 ring-foreground/15 outline-none max-[40rem]:h-[min(27.5rem,var(--available-height))] max-[40rem]:flex-col"
          >
            <Popover.Title className="sr-only">Model and effort</Popover.Title>
            <div className="flex min-h-0 min-w-0 flex-[1.25] max-[40rem]:flex-1">
              <HarnessRail
                harnesses={catalog.map((group) => group.harness)}
                value={harnessFilter}
                onChange={setHarnessFilter}
                onManage={() => openProviderSettings()}
              />
              <div className="flex min-h-0 min-w-0 flex-1 flex-col pb-2">
                <label className="mx-1.5 mt-3 mb-1 flex h-9 shrink-0 items-center gap-2 rounded-lg bg-muted/50 px-2.5 text-muted-foreground max-[40rem]:mr-12">
                  <Search className="size-4 shrink-0" aria-hidden="true" />
                  <input
                    ref={searchRef}
                    type="search"
                    aria-label="Search models"
                    placeholder="Search models"
                    value={query}
                    className="h-full min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
                    onChange={(event) => setQuery(event.currentTarget.value)}
                    onKeyDown={moveFocus}
                  />
                </label>
                <ModelList
                  groups={shown}
                  emptyLabel={
                    catalog.length === 0 ? "Set up a provider in Settings to choose models" : "No matching models"
                  }
                  showGroupLabels={!harnessFilter}
                  lockedReason={(entry) => (entry.harness !== activeBackend ? props.harnessLockedReason : undefined)}
                  isSelected={isSelected}
                  selectedRowRef={(node) => {
                    if (node && !scrolledToSelection.current) {
                      scrolledToSelection.current = true;
                      node.scrollIntoView({ block: "nearest" });
                    }
                  }}
                  onChoose={choose}
                  onKeyDown={moveFocus}
                />
              </div>
            </div>
            <ModelSettings
              title={triggerName}
              harness={activeBackend}
              model={selectedAutoItem ? undefined : selectedModelItem}
              auto={selection.auto}
              efforts={efforts}
              effort={shownReasoning}
              fastMode={fastModeOn}
              fastModeAvailable={fastModeAvailable}
              onEffortChange={props.onReasoningChange}
              onFastModeChange={props.onFastModeChange}
            />
            <Popover.Close
              aria-label="Close model picker"
              title="Close"
              className="absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X className="size-4" aria-hidden="true" />
            </Popover.Close>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

type SelectionSummary = {
  key: string | undefined;
  name: string;
  model: RoderModel | undefined;
  auto: boolean;
  efforts: ReasoningEffort[];
  fastModeAvailable: boolean;
};

function describeSelection(
  harness: AgentBackendId,
  model: RoderModel | undefined,
  auto: ModelPickerItem | undefined,
): SelectionSummary {
  if (auto?.type === "auto") {
    return {
      key: harnessEntryKey(harness, auto),
      name: auto.option.label,
      model: undefined,
      auto: true,
      efforts: [],
      fastModeAvailable: false,
    };
  }
  if (!model) {
    return { key: undefined, name: "Choose a model", model, auto: false, efforts: [], fastModeAvailable: false };
  }
  const item: ModelPickerItem = { type: "model", model };
  return {
    key: harnessEntryKey(harness, item),
    name: displayModelName(model),
    model,
    auto: false,
    efforts: (model.reasoningEfforts ?? []).filter(Boolean),
    fastModeAvailable: supportsFastMode({ harness, item }),
  };
}

function TriggerContent(props: {
  selection: SelectionSummary;
  harness: AgentBackendId;
  effort: string;
  fastMode: boolean;
}): React.JSX.Element {
  const { selection } = props;
  return (
    <>
      {selection.auto ? (
        <Sparkles className="size-4 shrink-0 text-muted-foreground" />
      ) : selection.model ? (
        <ModelLogo model={selection.model} />
      ) : (
        <BackendIcon backend={props.harness} />
      )}
      <span className="min-w-0 truncate">{selection.name}</span>
      {selection.efforts.length > 0 && (
        <span className="hidden shrink-0 text-muted-foreground @[420px]:inline">{props.effort}</span>
      )}
      {props.fastMode && <Zap className="size-3.5 shrink-0 fill-current text-primary" aria-hidden="true" />}
    </>
  );
}

function ModelList(props: {
  groups: HarnessGroup[];
  emptyLabel: string;
  showGroupLabels: boolean;
  lockedReason: (entry: HarnessEntry) => string | undefined;
  isSelected: (entry: HarnessEntry) => boolean;
  selectedRowRef: (node: HTMLButtonElement | null) => void;
  onChoose: (entry: HarnessEntry) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}): React.JSX.Element {
  if (props.groups.length === 0) {
    return <p className="px-3.5 py-4 text-muted-foreground">{props.emptyLabel}</p>;
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2.5 pl-1.5">
      {props.groups.map((group) => (
        <section key={group.harness} aria-label={group.label}>
          {props.showGroupLabels && (
            <h3 className="px-2 pt-2.5 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {group.label}
            </h3>
          )}
          {group.entries.map((entry) => {
            const selected = props.isSelected(entry);
            const locked = props.lockedReason(entry);
            return (
              <button
                key={entry.key}
                ref={selected ? props.selectedRowRef : undefined}
                type="button"
                data-unified-model-row=""
                aria-pressed={selected}
                disabled={Boolean(locked)}
                title={locked}
                className={cn(
                  "flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left outline-none hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
                  selected && "bg-primary/12 hover:bg-primary/15",
                )}
                onClick={() => props.onChoose(entry)}
                onKeyDown={props.onKeyDown}
              >
                {entry.item.type === "auto" ? (
                  <Sparkles className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ModelLogo model={entry.item.model} />
                )}
                <span className="min-w-0 flex-1 truncate">
                  {entry.item.type === "auto" ? entry.item.option.label : displayModelName(entry.item.model)}
                </span>
                {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function ModelLogo({ model }: { model: RoderModel }): React.JSX.Element {
  return (
    <ProviderLogo
      provider={modelLogoProvider({ ...model, modelProvider: model.upstreamProvider || model.modelProvider })}
    />
  );
}

function HarnessRail(props: {
  harnesses: AgentBackendId[];
  value: AgentBackendId | undefined;
  onChange: (value: AgentBackendId | undefined) => void;
  onManage: () => void;
}): React.JSX.Element {
  const railButton =
    "grid size-8 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-pressed:bg-primary/12 aria-pressed:text-primary";
  return (
    <div className="flex w-12 shrink-0 flex-col items-center gap-1 pt-3 pb-2.5 pl-1.5">
      <div role="group" aria-label="Filter by harness" className="flex flex-col items-center gap-1">
        {[undefined, ...props.harnesses].map((harness) => {
          const label = harness ? harnessLabel(harness) : "All harnesses";
          return (
            <button
              key={harness ?? "all"}
              type="button"
              aria-pressed={props.value === harness}
              aria-label={label}
              title={label}
              className={railButton}
              onClick={() => props.onChange(harness)}
            >
              {harness ? <BackendIcon backend={harness} /> : <Layers3 className="size-4" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="Manage harnesses in Settings"
        title="Manage harnesses in Settings"
        className={cn(railButton, "mt-auto")}
        onClick={props.onManage}
      >
        <Settings2 className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function ModelSettings(props: {
  title: string;
  harness: AgentBackendId;
  model: RoderModel | undefined;
  auto: boolean;
  efforts: ReasoningEffort[];
  effort: ReasoningEffort;
  fastMode: boolean;
  fastModeAvailable: boolean;
  onEffortChange: (effort: ReasoningEffort) => void;
  onFastModeChange: (enabled: boolean) => void;
}): React.JSX.Element {
  const effortLabelId = useId();
  const fastLabelId = useId();
  const { efforts, effort } = props;
  const activeStop = Math.max(0, efforts.indexOf(effort));
  // Six stops do not fit as labels; keep the ends and the current value.
  const showStopLabel = (index: number) => efforts.length <= 5 || index === 0 || index === efforts.length - 1;

  return (
    <aside
      aria-label="Model settings"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-muted/30 px-4 pt-4 pb-3.5 max-[40rem]:flex-none max-[40rem]:pt-3"
    >
      <div className="mb-6 flex min-w-0 items-center gap-2.5 pr-7 max-[40rem]:mb-3">
        {props.auto ? (
          <Sparkles className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : props.model ? (
          <ModelLogo model={props.model} />
        ) : null}
        <div className="min-w-0">
          <p className="truncate font-semibold">{props.title}</p>
          <p className="truncate text-sm text-muted-foreground">{harnessLabel(props.harness)}</p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span id={effortLabelId} className="text-sm text-foreground">
          Thinking effort
        </span>
        {efforts.length > 0 && <span className="text-sm text-muted-foreground">{effortName(effort)}</span>}
      </div>
      {props.auto ? (
        <p className="mt-1.5 text-sm font-normal text-muted-foreground">Auto routing picks the effort for each turn.</p>
      ) : efforts.length < 2 ? (
        <p className="mt-1.5 text-sm font-normal text-muted-foreground">
          {efforts.length === 0 ? "This model has no effort setting." : "This model has one effort level."}
        </p>
      ) : (
        <Slider.Root
          min={0}
          max={efforts.length - 1}
          step={1}
          largeStep={1}
          value={activeStop}
          thumbAlignment="center"
          aria-labelledby={effortLabelId}
          onValueChange={(index) => {
            const next = efforts[index];
            if (next && next !== effort) props.onEffortChange(next);
          }}
        >
          <Slider.Control className="mx-6 flex h-8 cursor-pointer touch-none items-center">
            <Slider.Track className="relative h-1 w-full rounded-full bg-foreground/10">
              <Slider.Indicator className="h-full rounded-full bg-primary" />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -inset-x-0.5 flex items-center justify-between"
              >
                {efforts.map((option, index) => (
                  <span
                    key={option}
                    className={cn(
                      "size-1 rounded-full",
                      index <= activeStop ? "bg-primary-foreground/80" : "bg-muted-foreground/60",
                    )}
                  />
                ))}
              </div>
              <Slider.Thumb
                getAriaLabel={() => "Thinking effort"}
                getAriaValueText={(_, index) => effortName(efforts[index] ?? effort)}
                className="size-3.5 cursor-grab rounded-full bg-white shadow-sm ring-1 ring-primary outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background data-[dragging]:cursor-grabbing data-[dragging]:ring-4 data-[dragging]:ring-primary/25"
              />
            </Slider.Track>
          </Slider.Control>
          <div aria-hidden="true" className="relative mx-6 h-4 text-xs text-muted-foreground">
            {efforts.map((option, index) =>
              showStopLabel(index) || index === activeStop ? (
                <span
                  key={option}
                  className={cn(
                    "absolute -translate-x-1/2 whitespace-nowrap",
                    index === activeStop && "font-semibold text-foreground",
                  )}
                  style={{ insetInlineStart: `${(index / (efforts.length - 1)) * 100}%` }}
                >
                  {effortShortName(option)}
                </span>
              ) : null,
            )}
          </div>
        </Slider.Root>
      )}

      <div className="mt-6 flex items-center gap-2.5 max-[40rem]:mt-3">
        <Zap
          className={cn("size-4 shrink-0", props.fastMode ? "fill-current text-primary" : "text-muted-foreground")}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p id={fastLabelId} className="text-sm text-foreground">
            Fast mode
          </p>
          <p className="text-xs font-normal text-muted-foreground">
            {props.fastModeAvailable ? "Faster replies at a higher price" : "OpenAI models on Roder only"}
          </p>
        </div>
        <Switch
          checked={props.fastMode}
          disabled={!props.fastModeAvailable}
          aria-labelledby={fastLabelId}
          onCheckedChange={props.onFastModeChange}
        />
      </div>
    </aside>
  );
}
