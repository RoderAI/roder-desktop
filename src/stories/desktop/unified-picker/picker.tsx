import { Popover } from "@base-ui/react/popover";
import { Slider } from "@base-ui/react/slider";
import { Switch } from "@base-ui/react/switch";
import { ArrowDownUp, ArrowRight, Check, ChevronDown, CornerDownLeft, Layers3, Search, X, Zap } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import roderAppIcon from "@/assets/roder-app-icon.png";
import { ProviderLogo } from "@/components/provider-logo";
import { modelLogoProvider } from "@/lib/model-logo-provider";
import { cn } from "@/lib/utils";
import { concepts, type PickerConcept } from "./concepts";
import {
  defaultSelection,
  efforts,
  findPickerModels,
  harnesses,
  harnessIds,
  matchesPickerQuery,
  modelSearchText,
  pickerModels,
  presets,
  selectPickerModel,
  setPickerFastMode,
  type Harness,
  type PickerModel,
  type PickerSelection,
} from "./fixture";

type Effort = PickerSelection["effort"];
type ChooseModel = (model: PickerModel, effort?: Effort) => void;
type Controls = { selection: PickerSelection; choose: ChooseModel; onFastModeChange: (enabled: boolean) => void };

function HarnessMark({ harness }: { harness: Harness }) {
  return (
    <span className="up-mark">
      {harness === "roder" ? <img src={roderAppIcon} alt="" draggable={false} /> : <ProviderLogo provider={harness} />}
    </span>
  );
}

function ModelMark({ model }: { model: PickerModel }) {
  return <ProviderLogo provider={modelLogoProvider(model)} />;
}

function SearchField({
  value,
  onChange,
  palette = false,
}: {
  value: string;
  onChange: (value: string) => void;
  palette?: boolean;
}) {
  const label = palette ? "Search combinations" : "Search models";
  return (
    <label className="up-search">
      <Search size={15} aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={palette ? navigatePalette : undefined}
      />
    </label>
  );
}

function HarnessFilters({
  value,
  onChange,
  includeAll,
  rail,
}: {
  value: Harness | undefined;
  onChange: (value: Harness | undefined) => void;
  includeAll?: boolean;
  rail?: boolean;
}) {
  const options = includeAll ? [undefined, ...harnessIds] : harnessIds;
  return (
    <div className={rail ? "up-rail" : "up-filters"} role="group" aria-label="Filter by harness">
      {options.map((harness) => {
        const label = harness ? harnesses[harness].label : "All harnesses";
        return (
          <button
            type="button"
            key={harness ?? "all"}
            aria-pressed={value === harness}
            aria-label={label}
            title={label}
            onClick={() => onChange(harness)}
          >
            {harness ? <HarnessMark harness={harness} /> : <Layers3 size={15} aria-hidden="true" />}
            {!rail && <span>{harness ? harnesses[harness].short : "All"}</span>}
          </button>
        );
      })}
    </div>
  );
}

function ModelRow({
  model,
  selected,
  onClick,
  expanded,
  controls,
  next,
}: {
  model: PickerModel;
  selected: boolean;
  onClick: () => void;
  expanded?: boolean;
  controls?: string;
  next?: boolean;
}) {
  return (
    <button
      type="button"
      className="up-row"
      data-selected={selected || undefined}
      aria-pressed={expanded === undefined && !next ? selected : undefined}
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
    >
      <ModelMark model={model} />
      <span className="up-row-name">{model.name}</span>
      {next ? (
        <ArrowRight size={14} aria-hidden="true" />
      ) : expanded !== undefined ? (
        <ChevronDown size={14} className={expanded ? "up-rotated" : undefined} aria-hidden="true" />
      ) : selected ? (
        <Check size={15} className="up-check" aria-hidden="true" />
      ) : null}
    </button>
  );
}

function ModelList({
  models,
  group = true,
  renderModel,
}: {
  models: PickerModel[];
  group?: boolean;
  renderModel: (model: PickerModel) => ReactNode;
}) {
  if (!models.length) return <p className="up-empty">No matching models</p>;
  if (!group) return <div className="up-models">{models.map(renderModel)}</div>;
  return (
    <div className="up-models">
      {harnessIds.map((harness) => {
        const items = models.filter((model) => model.harness === harness);
        return items.length > 0 ? (
          <section key={harness} aria-label={harnesses[harness].label}>
            <h3 className="up-group-label">{harnesses[harness].label}</h3>
            {items.map(renderModel)}
          </section>
        ) : null;
      })}
    </div>
  );
}

function EffortControls({
  selection,
  onChange,
  appearance = "pills",
}: {
  selection: PickerSelection;
  onChange: (effort: Effort) => void;
  appearance?: "pills" | "scale" | "cards";
}) {
  const { model, effort } = selection;
  const labelId = useId();
  return (
    <div className={cn("up-effort", `up-effort-${appearance}`)}>
      <div className="up-effort-heading">
        <span id={labelId}>Thinking effort</span>
        <strong>{efforts[effort].label}</strong>
      </div>
      <div className="up-effort-options" role="group" aria-labelledby={labelId}>
        {model.efforts.map((option) => (
          <button key={option} type="button" aria-pressed={option === effort} onClick={() => onChange(option)}>
            {appearance === "scale" && <span className="up-tick" aria-hidden="true" />}
            <span>{efforts[option].label}</span>
            {appearance === "cards" && <small>{efforts[option].description}</small>}
            {appearance === "cards" && option === effort && <Check className="up-check" size={14} aria-hidden="true" />}
          </button>
        ))}
      </div>
      {appearance === "scale" && <p>{efforts[effort].description}</p>}
    </div>
  );
}

function SelectedModel({ model }: { model: PickerModel }) {
  return (
    <div className="up-selected-model">
      <ModelMark model={model} />
      <div>
        <strong>{model.name}</strong>
        <small>{harnesses[model.harness].label}</small>
      </div>
    </div>
  );
}

function SidecarSettings({ selection, choose, onFastModeChange }: Controls) {
  const { model, effort, fastMode } = selection;
  const speedId = useId();
  const speedHintId = useId();
  const activeStop = model.efforts.indexOf(effort);

  return (
    <>
      <SelectedModel model={model} />
      <div className="up-effort up-effort-drag">
        <div className="up-effort-heading">
          <span>Thinking effort</span>
          {model.efforts.length === 1 && <strong>{efforts[effort].label}</strong>}
        </div>
        {model.efforts.length > 1 ? (
          <Slider.Root
            min={0}
            max={model.efforts.length - 1}
            step={1}
            largeStep={1}
            value={activeStop}
            onValueChange={(index) => choose(model, model.efforts[index])}
            thumbAlignment="center"
          >
            <Slider.Control className="up-slider-control">
              <Slider.Track className="up-slider-track">
                <Slider.Indicator className="up-slider-progress" />
                <div className="up-slider-marks" aria-hidden="true">
                  {model.efforts.map((option, index) => (
                    <span key={option} data-filled={index <= activeStop || undefined} />
                  ))}
                </div>
                <Slider.Thumb
                  className="up-slider-thumb"
                  getAriaLabel={() => "Thinking effort"}
                  getAriaValueText={(_, index) => efforts[model.efforts[index]].label}
                />
              </Slider.Track>
            </Slider.Control>
            <div className="up-slider-labels" aria-hidden="true">
              {model.efforts.map((option, index) => (
                <span
                  key={option}
                  data-active={option === effort || undefined}
                  style={{ insetInlineStart: `${(index / (model.efforts.length - 1)) * 100}%` }}
                >
                  {efforts[option].label}
                </span>
              ))}
            </div>
          </Slider.Root>
        ) : (
          <p>This model has one effort level.</p>
        )}
      </div>
      <div className="up-speed">
        <span className="up-speed-icon" data-active={fastMode || undefined}>
          <Zap size={15} aria-hidden="true" />
        </span>
        <div className="up-speed-copy">
          <span id={speedId}>Fast mode</span>
          <small id={speedHintId} className={model.supportsFastMode ? "sr-only" : undefined}>
            {model.supportsFastMode ? "Prioritize faster responses." : "Unavailable for this model"}
          </small>
        </div>
        <Switch.Root
          className="up-speed-switch"
          checked={fastMode}
          disabled={!model.supportsFastMode}
          onCheckedChange={onFastModeChange}
          aria-labelledby={speedId}
          aria-describedby={speedHintId}
        >
          <Switch.Thumb className="up-speed-thumb" />
        </Switch.Root>
      </div>
    </>
  );
}

function StandardPicker({
  concept,
  selection,
  choose,
  onFastModeChange,
}: Controls & {
  concept: "sidecar" | "dock" | "tabs" | "detail" | "inline";
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Harness | undefined>(concept === "tabs" ? selection.model.harness : undefined);
  const [expandedModel, setExpandedModel] = useState<string | null>(selection.model.id);
  const modelId = useId();
  const sidecar = concept === "sidecar";
  const twoPane = sidecar || concept === "detail";
  const inline = concept === "inline";
  const tabs = concept === "tabs";
  const shown = findPickerModels(query, filter);
  const effort = (appearance?: "scale" | "cards") => (
    <EffortControls
      selection={selection}
      onChange={(value) => choose(selection.model, value)}
      appearance={appearance}
    />
  );

  return (
    <div className={cn("up-standard", twoPane && "up-two-pane")}>
      <div className={cn("up-browser", sidecar && "up-with-rail")}>
        {sidecar && <HarnessFilters value={filter} onChange={setFilter} includeAll rail />}
        <div className="up-browser-content">
          {tabs && <HarnessFilters value={filter} onChange={setFilter} />}
          <SearchField value={query} onChange={setQuery} />
          <ModelList
            models={shown}
            group={!tabs}
            renderModel={(model) => {
              const expanded = expandedModel === model.id && model.id === selection.model.id;
              const inlineId = `${modelId}-${model.id}`;
              return (
                <div key={model.id} className={inline && expanded ? "up-expanded" : undefined}>
                  <ModelRow
                    model={model}
                    selected={model.id === selection.model.id}
                    expanded={inline ? expanded : undefined}
                    controls={inline && expanded ? inlineId : undefined}
                    onClick={() => {
                      choose(model);
                      if (inline) setExpandedModel(expanded ? null : model.id);
                    }}
                  />
                  {inline && expanded && <div id={inlineId}>{effort()}</div>}
                </div>
              );
            }}
          />
        </div>
      </div>
      {twoPane ? (
        <aside className="up-inspector" aria-label="Selected model settings">
          {sidecar ? (
            <SidecarSettings {...{ selection, choose, onFastModeChange }} />
          ) : (
            <>
              <SelectedModel model={selection.model} />
              {effort("cards")}
            </>
          )}
        </aside>
      ) : (
        !inline && <div className="up-dock">{effort(tabs ? "scale" : undefined)}</div>
      )}
    </div>
  );
}

const steps = ["Harness", "Model", "Effort"] as const;

function GuidedPicker({ selection, choose }: Controls) {
  const [draft, setDraft] = useState(selection);
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState("");
  const focusTarget = useRef<HTMLHeadingElement>(null);
  const prompts = ["Choose the harness", "Choose the model", "Set thinking effort"];

  function goTo(index: number) {
    setStep(index);
    focusTarget.current?.focus();
  }

  return (
    <div className="up-guided">
      <nav className="up-steps" aria-label="Configuration steps">
        {steps.map((name, index) => (
          <button
            key={name}
            type="button"
            aria-current={index === step ? "step" : undefined}
            onClick={() => goTo(index)}
          >
            <span>{index + 1}</span> {name}
          </button>
        ))}
      </nav>
      <div className="up-guided-body">
        <h3 ref={focusTarget} tabIndex={-1}>
          {prompts[step]}
        </h3>
        {step === 0 &&
          harnessIds.map((harness) => (
            <button
              key={harness}
              type="button"
              className="up-row"
              data-selected={draft.model.harness === harness || undefined}
              onClick={() => {
                const model = draft.model.harness === harness ? draft.model : findPickerModels("", harness)[0];
                setDraft(selectPickerModel(draft, model));
                setQuery("");
                goTo(1);
              }}
            >
              <HarnessMark harness={harness} />
              <span className="up-row-name">
                {harnesses[harness].label}
                <small>{harnesses[harness].description}</small>
              </span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          ))}
        {step === 1 && (
          <>
            <SearchField value={query} onChange={setQuery} />
            <ModelList
              models={findPickerModels(query, draft.model.harness)}
              group={false}
              renderModel={(model) => (
                <ModelRow
                  key={model.id}
                  model={model}
                  selected={model.id === draft.model.id}
                  next
                  onClick={() => {
                    setDraft(selectPickerModel(draft, model));
                    goTo(2);
                  }}
                />
              )}
            />
          </>
        )}
        {step === 2 && (
          <>
            <SelectedModel model={draft.model} />
            <EffortControls
              selection={draft}
              onChange={(effort) => setDraft(selectPickerModel(draft, draft.model, effort))}
              appearance="cards"
            />
          </>
        )}
      </div>
      <footer className="up-guided-footer">
        <span>{step === 0 ? "Changes apply at the last step." : harnesses[draft.model.harness].label}</span>
        {step === 2 && (
          <Popover.Close className="up-action" onClick={() => choose(draft.model, draft.effort)}>
            Apply
          </Popover.Close>
        )}
      </footer>
    </div>
  );
}

function PresetPicker({ selection, choose, onFastModeChange }: Controls) {
  const [custom, setCustom] = useState(false);
  return (
    <>
      <div className="up-switcher" role="group" aria-label="Configuration mode">
        <button type="button" aria-pressed={!custom} onClick={() => setCustom(false)}>
          Presets
        </button>
        <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}>
          Custom
        </button>
      </div>
      {custom ? (
        <StandardPicker concept="dock" {...{ selection, choose, onFastModeChange }} />
      ) : (
        <div className="up-presets">
          {presets.map(({ title, model, effort }) => {
            const selected = model.id === selection.model.id && effort === selection.effort;
            return (
              <Popover.Close
                key={title}
                className="up-row"
                aria-current={selected || undefined}
                data-selected={selected || undefined}
                onClick={() => choose(model, effort)}
              >
                <ModelMark model={model} />
                <span className="up-row-name">
                  {title}
                  <small>
                    {model.name} / {harnesses[model.harness].label}
                  </small>
                </span>
                <span className="up-effort-badge">{efforts[effort].label}</span>
                {selected && <Check className="up-check" size={14} aria-hidden="true" />}
              </Popover.Close>
            );
          })}
        </div>
      )}
    </>
  );
}

function navigatePalette(event: KeyboardEvent<HTMLInputElement | HTMLButtonElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const root = event.currentTarget.closest("[data-palette]");
  const buttons = Array.from(root?.querySelectorAll<HTMLElement>("[data-combination]") ?? []);
  if (!buttons.length) return;
  event.preventDefault();
  const from = buttons.indexOf(event.currentTarget);
  if (event.key === "ArrowUp" && from === 0) {
    root?.querySelector("input")?.focus();
    return;
  }
  const index =
    from < 0 ? (event.key === "ArrowDown" ? 0 : buttons.length - 1) : from + (event.key === "ArrowDown" ? 1 : -1);
  buttons[Math.min(index, buttons.length - 1)]?.focus();
}

function CommandPicker({ selection, choose }: Controls) {
  const [query, setQuery] = useState("");
  const combinations = pickerModels
    .flatMap((model) => model.efforts.map((effort) => ({ model, effort })))
    .filter(({ model, effort }) => matchesPickerQuery(query, `${modelSearchText(model)} ${efforts[effort].label}`));
  return (
    <div className="up-command" data-palette>
      <SearchField value={query} onChange={setQuery} palette />
      <div className="up-models">
        {combinations.map(({ model, effort }) => {
          const selected = model.id === selection.model.id && effort === selection.effort;
          return (
            <Popover.Close
              key={`${model.id}-${effort}`}
              className="up-row"
              data-combination
              aria-current={selected || undefined}
              data-selected={selected || undefined}
              onClick={() => choose(model, effort)}
              onKeyDown={navigatePalette}
            >
              <ModelMark model={model} />
              <span className="up-row-name">
                {model.name}
                <small>{harnesses[model.harness].label}</small>
              </span>
              <span className="up-effort-badge">{efforts[effort].label}</span>
              {selected && <Check className="up-check" size={14} aria-hidden="true" />}
            </Popover.Close>
          );
        })}
        {!combinations.length && <p className="up-empty">No matching combinations</p>}
      </div>
      <footer className="up-command-footer">
        <span>
          <kbd>
            <ArrowDownUp size={12} aria-label="Arrow keys" />
          </kbd>{" "}
          Navigate
        </span>
        <span>
          <kbd>
            <CornerDownLeft size={12} aria-label="Enter" />
          </kbd>{" "}
          Select
        </span>
        <span>{combinations.length} matches</span>
      </footer>
    </div>
  );
}

function AccordionPicker({ selection, choose }: Controls) {
  const [expanded, setExpanded] = useState<Harness | null>(selection.model.harness);
  const id = useId();
  return (
    <>
      <div className="up-accordion">
        {harnessIds.map((harness) => {
          const models = findPickerModels("", harness);
          const open = expanded === harness;
          const panelId = `${id}-${harness}`;
          return (
            <section key={harness} className="up-accordion-section">
              <h3>
                <button
                  type="button"
                  className="up-row"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => setExpanded(open ? null : harness)}
                >
                  <HarnessMark harness={harness} />
                  <span className="up-row-name">{harnesses[harness].label}</span>
                  <span className="up-count">{models.length}</span>
                  <ChevronDown size={14} className={open ? "up-rotated" : undefined} aria-hidden="true" />
                </button>
              </h3>
              <div id={panelId} hidden={!open} className="up-accordion-models">
                {models.map((model) => (
                  <ModelRow
                    key={model.id}
                    model={model}
                    selected={selection.model.id === model.id}
                    onClick={() => choose(model)}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <div className="up-dock">
        <EffortControls selection={selection} onChange={(effort) => choose(selection.model, effort)} />
      </div>
    </>
  );
}

const matrixEfforts = Object.keys(efforts) as Effort[];

function MatrixPicker({ selection, choose }: Controls) {
  const [filter, setFilter] = useState<Harness | undefined>(selection.model.harness);
  const models = findPickerModels("", filter);
  return (
    <>
      <HarnessFilters value={filter} onChange={setFilter} includeAll />
      <div className="up-matrix-scroll">
        <table className="up-matrix">
          <caption className="sr-only">Choose a model and thinking effort</caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              {matrixEfforts.map((effort) => (
                <th key={effort} scope="col" title={efforts[effort].label}>
                  {efforts[effort].short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {models.map((model) => (
              <tr key={model.id}>
                <th scope="row">
                  <span className="up-matrix-model">
                    <ModelMark model={model} /> <span>{model.name}</span>
                  </span>
                  {filter === undefined && <small>{harnesses[model.harness].label}</small>}
                </th>
                {matrixEfforts.map((effort) => {
                  const selected = model.id === selection.model.id && effort === selection.effort;
                  return (
                    <td key={effort}>
                      {model.efforts.includes(effort) ? (
                        <button
                          type="button"
                          aria-label={`${model.name}, ${harnesses[model.harness].label}, ${efforts[effort].label}`}
                          aria-pressed={selected}
                          title={efforts[effort].label}
                          onClick={() => choose(model, effort)}
                        >
                          {selected ? <Check size={14} aria-hidden="true" /> : <span aria-hidden="true" />}
                        </button>
                      ) : (
                        <span className="up-unavailable" title="Unavailable">
                          –<span className="sr-only"> Unavailable</span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="up-matrix-note">Choose a cell to set both. A dash means that effort is unavailable.</p>
    </>
  );
}

function PickerBody({ concept, ...controls }: Controls & { concept: PickerConcept }) {
  switch (concept) {
    case "steps":
      return <GuidedPicker {...controls} />;
    case "presets":
      return <PresetPicker {...controls} />;
    case "command":
      return <CommandPicker {...controls} />;
    case "accordion":
      return <AccordionPicker {...controls} />;
    case "matrix":
      return <MatrixPicker {...controls} />;
    default:
      return <StandardPicker concept={concept} {...controls} />;
  }
}

export function usePickerSelection() {
  const [selection, setSelection] = useState(defaultSelection);
  const choose: ChooseModel = (model, effort) => setSelection((current) => selectPickerModel(current, model, effort));
  const onFastModeChange = (enabled: boolean) => setSelection((current) => setPickerFastMode(current, enabled));
  return { selection, choose, onFastModeChange };
}

export function UnifiedPicker({
  concept,
  selection,
  choose,
  onFastModeChange,
  startOpen,
}: Controls & { concept: PickerConcept; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const title = concepts[concept].title;
  const showFastMode = concept === "sidecar" && selection.fastMode;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className="up-trigger"
        aria-label={`Configure model, harness, and effort: ${modelSearchText(selection.model)}, ${efforts[selection.effort].label}${showFastMode ? ", Fast mode on" : ""}`}
      >
        <ModelMark model={selection.model} />
        <span className="up-trigger-name">{selection.model.name}</span>
        <small>{efforts[selection.effort].label}</small>
        {showFastMode && <Zap className="up-fast-indicator" size={13} aria-hidden="true" />}
        <ChevronDown className={open ? "up-rotated" : undefined} size={13} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={10} collisionPadding={12} className="up-positioner">
          <Popover.Popup
            className={cn("up-popup", `up-popup-${concept}`)}
            initialFocus={(interaction) => interaction === "keyboard"}
          >
            {concept === "sidecar" ? (
              <>
                <Popover.Title className="sr-only">Model &amp; effort</Popover.Title>
                <Popover.Close className="up-sidecar-close" aria-label="Close picker" title="Close picker">
                  <X size={15} aria-hidden="true" />
                </Popover.Close>
              </>
            ) : (
              <header className="up-popup-header">
                <Popover.Title>Model &amp; effort</Popover.Title>
                <span>{title}</span>
                <Popover.Close aria-label="Close picker" title="Close picker">
                  <X size={15} aria-hidden="true" />
                </Popover.Close>
              </header>
            )}
            <PickerBody {...{ concept, selection, choose, onFastModeChange }} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
