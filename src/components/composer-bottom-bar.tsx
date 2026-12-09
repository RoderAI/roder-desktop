import { Popover } from "@base-ui/react/popover";
import {
  ArrowUp,
  CornerDownRight,
  GitFork,
  ListPlus,
  Loader2,
  Mic,
  Network,
  Plus,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import { ThreadExecutionMachine } from "@/components/cloud-machine-picker";
import {
  ComposerAgentSwarmModeMenuItem,
  ComposerAttachMenuItems,
  ComposerMcpServersMenuItem,
  ComposerSkillsMenuItem,
} from "@/components/composer-controls";
import { WorkspaceSettingsButton } from "@/components/new-worktree-controls";
import { PiSessionControls } from "@/components/pi-session-controls";
import { UnifiedModelPicker } from "@/components/unified-model-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useShiftHeld } from "@/hooks/use-shift-held";
import { resolveBusySubmitAction, type BusySubmitAction } from "@/lib/busy-submit";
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
  fastMode: boolean;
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
  onFastModeChange: (enabled: boolean) => void;
  /** Preferred action while a run is active; Shift inverts it. Defaults to queue. */
  busySubmitAction?: BusySubmitAction;
  onSubmit: (options?: SubmitOptions) => void;
  onStop: () => void;
};

export function ComposerBottomBar(props: ComposerBottomBarProps): React.JSX.Element {
  const { activeThreadId, activeThread, activeBackend, busy, queueBusy } = props;
  const harnessLockedReason = props.roderAgentThread
    ? "This Roder thread keeps its harness"
    : busy
      ? "Switch harness when the current turn finishes"
      : undefined;
  const hasSessionOptions = (props.isPiThread && Boolean(activeThread)) || props.showNativeForkButton;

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

        {activeThreadId ? (
          <div className="hidden min-w-0 items-center gap-1.5 @[600px]:flex">
            <ThreadExecutionMachine threadId={activeThreadId} />
          </div>
        ) : (
          <WorkspaceSettingsButton
            machineDisabled={busy || activeBackend !== "roder"}
            worktreeDisabled={busy || queueBusy || activeBackend !== "roder"}
          />
        )}

        {activeThreadId && (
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
                      <ThreadExecutionMachine threadId={activeThreadId} />
                    </div>

                    {hasSessionOptions && (
                      <div
                        data-composer-compact-secondary-options=""
                        className="flex flex-col gap-2 border-t border-border pt-2"
                      >
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Session options
                        </p>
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
                    )}
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          </div>
        )}

        <div className="ml-auto flex min-w-0 shrink items-center gap-1 overflow-hidden @[520px]:gap-1.5">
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

          <div data-composer-model-picker="" className="flex min-w-0 shrink overflow-hidden">
            <UnifiedModelPicker
              harnessLockedReason={harnessLockedReason}
              models={props.models}
              routingOptions={props.routingOptions}
              selectedModel={props.selectedModel}
              selectedModelProvider={props.selectedModelProvider}
              selectedSelectionMode={props.selectedSelectionMode}
              selectedReasoning={props.selectedReasoning}
              fastMode={props.fastMode}
              onChange={props.onSelectedModelChange}
              onAutoChange={props.onSelectedAutoModelChange}
              onReasoningChange={props.onSelectedReasoningChange}
              onFastModeChange={props.onFastModeChange}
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
        <SubmitOrStopButton
          busy={busy}
          queueBusy={queueBusy}
          canSubmit={props.canSubmit}
          busyAction={props.busySubmitAction}
          onSubmit={props.onSubmit}
          onStop={props.onStop}
        />
      </div>
    </div>
  );
}

export type SubmitOptions = {
  /** Shift was held: take the opposite of the preferred busy action. */
  invert?: boolean;
};

export function SubmitOrStopButton(props: {
  busy: boolean;
  queueBusy?: boolean;
  canSubmit: boolean;
  busyAction?: BusySubmitAction;
  onSubmit: (options?: SubmitOptions) => void;
  onStop: () => void;
}): React.JSX.Element {
  const shiftHeld = useShiftHeld();
  const disabled = !props.busy && !props.canSubmit;
  const stopsActiveRun = props.busy && !props.canSubmit;
  const preferred = props.busyAction ?? "queue";
  const action = resolveBusySubmitAction({ preferred, inverted: shiftHeld, canSteer: props.busy });

  if ((props.queueBusy ?? props.busy) && props.canSubmit) {
    const ActionIcon = action === "steer" ? CornerDownRight : ListPlus;
    const shortcut = props.busy && shiftHeld ? "Shift+Enter" : "Enter";
    return (
      <Button
        variant="ghost"
        className="composer-submit-button h-7 min-w-18 shrink-0 gap-1 rounded-full bg-primary px-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground @[520px]:h-8 @[520px]:px-3 @[520px]:text-base"
        aria-label={action === "steer" ? "Steer running turn" : "Queue message"}
        title={`${action === "steer" ? "Steer the running turn" : "Queue for after this run"} (${shortcut})`}
        data-state={action}
        onClick={(event) => props.onSubmit({ invert: event.shiftKey })}
      >
        <ActionIcon className="size-3.5 @[520px]:size-4" aria-hidden="true" />
        <span>{action === "steer" ? "Steer" : "Queue"}</span>
      </Button>
    );
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      className="composer-submit-button size-7 shrink-0 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground @[520px]:size-8"
      aria-label={stopsActiveRun ? "Stop inference" : "Send message"}
      disabled={disabled}
      data-state={stopsActiveRun ? "stop" : "send"}
      onClick={stopsActiveRun ? props.onStop : () => props.onSubmit()}
    >
      {stopsActiveRun ? (
        <Square className="size-3 fill-current @[520px]:size-3.5" />
      ) : (
        <ArrowUp className="size-3.5 @[520px]:size-4" />
      )}
    </Button>
  );
}
