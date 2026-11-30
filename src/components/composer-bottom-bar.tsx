import { Popover } from "@base-ui/react/popover";
import { ArrowUp, Check, GitFork, Loader2, Mic, Network, Plus, SlidersHorizontal, Square } from "lucide-react";
import { AgentBackendPicker } from "@/components/agent-backend-picker";
import { CloudMachinePicker, ThreadExecutionMachine } from "@/components/cloud-machine-picker";
import {
  ComposerAgentSwarmModeMenuItem,
  ComposerAttachMenuItems,
  ComposerMcpServersMenuItem,
  ComposerSkillsMenuItem,
  ModelPicker,
  pickerMenuSurfaceClassName,
} from "@/components/composer-controls";
import { NewWorktreeCheckbox } from "@/components/new-worktree-controls";
import { PiSessionControls } from "@/components/pi-session-controls";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { reasoningEffortsFor, resolveReasoningEffort } from "@/lib/roder-models";
import { cn } from "@/lib/utils";
import type {
  AgentBackendId,
  InferenceRoutingOptionDescriptor,
  ModelSelectionMode,
  ReasoningEffort,
  RoderModel,
  RoderThread,
} from "@/types/roder";

export type ComposerBottomBarProps = {
  activeThreadId: string;
  activeThread?: RoderThread;
  activeBackend: AgentBackendId;
  roderAgentThread: boolean;
  busy: boolean;
  queueBusy: boolean;
  canSubmit: boolean;
  isPiThread: boolean;
  showNativeForkButton: boolean;
  forking: boolean;
  agentSwarmMode: boolean;
  agentSwarmModeAvailable: boolean;
  models: RoderModel[];
  routingOptions: InferenceRoutingOptionDescriptor[];
  selectedModel: string;
  selectedModelProvider: string;
  selectedSelectionMode: ModelSelectionMode;
  selectedReasoning: ReasoningEffort;
  isRecording: boolean;
  isTranscribing: boolean;
  onToggleAgentSwarmMode: () => void;
  onInsertCompletionTrigger: (trigger: string) => void;
  onOpenSketch: () => void;
  onUploadFile: () => void;
  onToggleRecording: () => void;
  onForkThread: () => void;
  onSelectedModelChange: (model: string, provider?: string) => void;
  onSelectedAutoModelChange: (optionId: string) => void;
  onSelectedReasoningChange: (reasoning: ReasoningEffort) => void;
  onSubmit: () => void;
  onStop: () => void;
};

export function ComposerBottomBar(props: ComposerBottomBarProps): React.JSX.Element {
  const { activeThreadId, activeThread, activeBackend, busy, queueBusy } = props;
  const selectedModelItem =
    props.models.find(
      (model) => model.id === props.selectedModel && model.modelProvider === props.selectedModelProvider,
    ) ?? (!props.selectedModelProvider ? props.models.find((model) => model.id === props.selectedModel) : undefined);
  const selectionMode = props.selectedSelectionMode;
  const isAutoMode =
    selectionMode.type === "auto" && props.routingOptions.some((option) => option.id === selectionMode.optionId);
  const reasoningChoices = reasoningEffortsFor(selectedModelItem);
  const shownReasoning = resolveReasoningEffort(selectedModelItem, props.selectedReasoning) ?? props.selectedReasoning;
  const showCompactReasoning = !isAutoMode && reasoningChoices.length > 0;

  return (
    <div
      data-composer-bottom-bar=""
      className="mt-1 flex min-w-0 flex-nowrap items-center justify-between gap-1.5 @[600px]:gap-2"
    >
      <div
        data-composer-controls-strip=""
        className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden @[600px]:gap-1.5"
      >
        <DropdownMenu>
          <DropdownMenuTrigger
            variant="unstyled"
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon" }),
              "size-7 shrink-0 rounded-full text-muted-foreground data-[popup-open]:bg-accent data-[popup-open]:text-foreground @[520px]:size-8",
            )}
            aria-label="Add input"
            title="Add input"
          >
            <Plus className="size-3.5 @[520px]:size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-48">
            <DropdownMenuGroup>
              <ComposerAgentSwarmModeMenuItem
                enabled={props.agentSwarmMode}
                available={props.agentSwarmModeAvailable}
                onToggle={props.onToggleAgentSwarmMode}
              />
              <ComposerSkillsMenuItem onSelect={() => props.onInsertCompletionTrigger("$")} />
              <ComposerMcpServersMenuItem onSelect={() => props.onInsertCompletionTrigger("@")} />
              <ComposerAttachMenuItems onOpenSketch={props.onOpenSketch} onUploadFile={props.onUploadFile} />
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {props.agentSwarmMode && (
          <Button
            type="button"
            variant="ghost"
            className="h-7 min-w-0 max-w-28 shrink rounded-full bg-primary/10 px-1.5 text-sm text-primary hover:bg-primary/15 hover:text-primary @[420px]:px-2 @[520px]:max-w-44 @[520px]:px-2.5 @[520px]:text-base"
            aria-pressed="true"
            title="Agent Swarm mode is on for this thread"
            onClick={props.onToggleAgentSwarmMode}
          >
            <Network className="size-3.5 shrink-0 @[520px]:size-4" />
            <span className="hidden truncate @[420px]:inline">Agent Swarm</span>
          </Button>
        )}

        <div className="hidden min-w-0 items-center gap-1.5 @[600px]:flex">
          {activeThreadId ? (
            <ThreadExecutionMachine threadId={activeThreadId} />
          ) : (
            <>
              <CloudMachinePicker disabled={busy || activeBackend !== "roder"} />
              <NewWorktreeCheckbox disabled={busy || queueBusy || activeBackend !== "roder"} />
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center @[600px]:hidden">
          <Popover.Root>
            <Popover.Trigger
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "size-7 shrink-0 rounded-full text-muted-foreground data-[popup-open]:bg-accent data-[popup-open]:text-foreground",
              )}
              aria-label="Workspace and execution options"
              title="Workspace and execution options"
            >
              <SlidersHorizontal className="size-3.5" />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner align="start" side="top" sideOffset={8} className="z-50">
                <Popover.Popup
                  aria-label="Workspace and execution options"
                  className="flex min-w-60 flex-col gap-2.5 rounded-xl bg-popover p-3 text-base text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none"
                >
                  <div className="flex flex-col gap-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Workspace options
                    </p>
                    {activeThreadId ? (
                      <ThreadExecutionMachine threadId={activeThreadId} />
                    ) : (
                      <>
                        <CloudMachinePicker disabled={busy || activeBackend !== "roder"} className="max-w-full" />
                        <NewWorktreeCheckbox disabled={busy || queueBusy || activeBackend !== "roder"} />
                      </>
                    )}
                  </div>

                  <div
                    data-composer-compact-secondary-options=""
                    className="flex flex-col gap-2 border-t border-border pt-2"
                  >
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Session options</p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm text-muted-foreground">Backend</span>
                      <AgentBackendPicker disabled={busy || props.roderAgentThread} />
                    </div>
                    {showCompactReasoning && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm text-muted-foreground">Thinking</span>
                        <CompactReasoningPicker
                          choices={reasoningChoices}
                          selected={shownReasoning}
                          onChange={props.onSelectedReasoningChange}
                        />
                      </div>
                    )}
                    {props.isPiThread && activeThread && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm text-muted-foreground">Session tree</span>
                        <PiSessionControls
                          key={`compact-${activeThread.id}`}
                          threadId={activeThread.id}
                          turnId={activeThread.status.activeTurnId ?? null}
                          busy={busy}
                        />
                      </div>
                    )}
                    {props.showNativeForkButton && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 w-full justify-start gap-2 rounded-lg px-2 text-sm text-foreground hover:bg-accent/60"
                        disabled={busy || props.forking}
                        aria-label="Fork thread"
                        title="Fork thread into a new branch"
                        onClick={props.onForkThread}
                      >
                        {props.forking ? (
                          <Loader2 className="size-3.5 shrink-0 animate-spin" />
                        ) : (
                          <GitFork className="size-3.5 shrink-0" />
                        )}
                        <span>Fork thread</span>
                      </Button>
                    )}
                  </div>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        </div>

        <div className="ml-auto flex min-w-0 shrink items-center gap-1 overflow-hidden @[520px]:gap-1.5">
          <div
            data-composer-inline-backend=""
            className="hidden min-w-0 shrink items-center @[420px]:flex [&_button]:min-w-0 [&_button]:max-w-full [&_span]:max-w-16 @[520px]:[&_span]:max-w-24"
          >
            <AgentBackendPicker disabled={busy || props.roderAgentThread} />
          </div>

          {props.isPiThread && activeThread && (
            <div data-composer-inline-pi="" className="hidden shrink-0 items-center @[420px]:flex">
              <PiSessionControls
                key={activeThread.id}
                threadId={activeThread.id}
                turnId={activeThread.status.activeTurnId ?? null}
                busy={busy}
              />
            </div>
          )}

          {props.showNativeForkButton && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-composer-inline-fork=""
              className="hidden size-7 shrink-0 rounded-full text-muted-foreground hover:text-foreground @[420px]:inline-flex @[520px]:size-8"
              disabled={busy || props.forking}
              aria-label="Fork thread"
              title="Fork thread into a new branch"
              onClick={props.onForkThread}
            >
              {props.forking ? <Loader2 className="size-3.5 animate-spin" /> : <GitFork className="size-3.5" />}
            </Button>
          )}

          <div
            data-composer-model-picker=""
            className="min-w-0 shrink overflow-hidden [&>div]:min-w-0 [&>div>button]:min-w-0 [&>div>button]:max-w-full [&>div>button]:truncate [&>div>button:nth-of-type(2)]:hidden @[420px]:[&>div>button:nth-of-type(2)]:inline-flex @[420px]:[&>div>button:nth-of-type(2)]:shrink"
          >
            <ModelPicker
              disabled={Boolean(activeThreadId) && activeBackend === "claude-code"}
              models={props.models}
              routingOptions={props.routingOptions}
              selectedModel={props.selectedModel}
              selectedModelProvider={props.selectedModelProvider}
              selectedSelectionMode={props.selectedSelectionMode}
              selectedReasoning={props.selectedReasoning}
              onChange={props.onSelectedModelChange}
              onAutoChange={props.onSelectedAutoModelChange}
              onReasoningChange={props.onSelectedReasoningChange}
            />
          </div>
        </div>
      </div>

      <div data-composer-pinned-actions="" className="flex shrink-0 items-center gap-1 @[520px]:gap-1.5">
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "size-7 shrink-0 rounded-full @[520px]:size-8",
            props.isRecording
              ? "bg-destructive/10 text-destructive animate-pulse hover:bg-destructive/20 hover:text-destructive"
              : "text-muted-foreground",
          )}
          aria-label={props.isRecording ? "Stop recording" : "Record voice prompt"}
          onClick={props.onToggleRecording}
          disabled={props.isTranscribing}
        >
          {props.isTranscribing ? (
            <Loader2 className="size-3.5 animate-spin @[520px]:size-4" />
          ) : (
            <Mic className="size-3.5 @[520px]:size-4" />
          )}
        </Button>
        <SubmitOrStopButton busy={busy} canSubmit={props.canSubmit} onSubmit={props.onSubmit} onStop={props.onStop} />
      </div>
    </div>
  );
}

function CompactReasoningPicker(props: {
  choices: ReasoningEffort[];
  selected: ReasoningEffort;
  onChange: (reasoning: ReasoningEffort) => void;
}): React.JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        variant="pill"
        chevronClassName="size-3.5"
        className="min-w-0 max-w-full gap-1 px-2 text-sm"
        aria-label={`Choose thinking effort: ${compactReasoningLabel(props.selected)}`}
      >
        <span className="truncate">{compactReasoningLabel(props.selected)}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" sideOffset={8} className={pickerMenuSurfaceClassName}>
        <DropdownMenuGroup>
          {props.choices.map((reasoning) => (
            <DropdownMenuItem
              key={reasoning}
              selected={reasoning === props.selected}
              className="h-9 text-base"
              onSelect={() => props.onChange(reasoning)}
            >
              <span className="min-w-0 flex-1">{compactReasoningName(reasoning)}</span>
              {reasoning === props.selected && <Check className="size-3.5 text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function compactReasoningLabel(reasoning: ReasoningEffort): string {
  if (reasoning === "medium") return "Med";
  if (reasoning === "xhigh") return "xHigh";
  if (reasoning === "ultra") return "Ultra";
  return reasoning.slice(0, 1).toUpperCase() + reasoning.slice(1);
}

function compactReasoningName(reasoning: ReasoningEffort): string {
  if (reasoning === "xhigh") return "Extra high";
  if (reasoning === "ultra") return "Ultra";
  return reasoning.slice(0, 1).toUpperCase() + reasoning.slice(1);
}

export function SubmitOrStopButton(props: {
  busy: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  onStop: () => void;
}): React.JSX.Element {
  const disabled = !props.busy && !props.canSubmit;
  const stopsActiveRun = props.busy && !props.canSubmit;

  return (
    <Button
      variant="ghost"
      size="icon"
      className="composer-submit-button size-7 shrink-0 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground @[520px]:size-8"
      aria-label={stopsActiveRun ? "Stop inference" : props.busy ? "Queue message" : "Send message"}
      disabled={disabled}
      data-state={stopsActiveRun ? "stop" : props.busy ? "queue" : "send"}
      onClick={stopsActiveRun ? props.onStop : props.onSubmit}
    >
      {stopsActiveRun ? (
        <Square className="size-3 fill-current @[520px]:size-3.5" />
      ) : (
        <ArrowUp className="size-3.5 @[520px]:size-4" />
      )}
    </Button>
  );
}
