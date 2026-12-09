import { createEmptyHistoryState, registerHistory } from "@lexical/history";
import { ArrowDown, Pencil, Trash2 } from "lucide-react";
import { ComposerBottomBar, type SubmitOptions } from "@/components/composer-bottom-bar";
import { resolveBusySubmitAction } from "@/lib/busy-submit";
import { useComposerPreferencesStore } from "@/stores/composer-preferences-store";
import { WorktreeSetupProgress } from "@/components/new-worktree-controls";
import { errorMessage } from "@/lib/error-message";
import { roderIpc } from "@/lib/roder-ipc";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { composerDraftKey, sameComposerAttachments, useComposerDraftsStore } from "@/stores/composer-drafts-store";
import { useRoderStore } from "@/stores/roder-store";
import { AttachmentPreparation, attachmentImageType, mergeAttachments } from "@/lib/attachment-preparation";
import { useEffect, useId, useLayoutEffect, use, useMemo, useRef, useState, type CSSProperties } from "react";
import { RoderAgentThreadContext } from "@/components/app-shell-context";
import type {
  CommandDescriptor,
  DesktopAttachment,
  InferenceRoutingOptionDescriptor,
  ModelSelectionMode,
  QueuedPrompt,
  RoderModel,
  ReasoningEffort,
  SkillDescriptor,
} from "@/types/roder";
import { Button } from "@/components/ui/button";
import { AttachmentChip } from "@/components/composer-controls";
import { CommandCompletionPopup, commandCompletionOptionId } from "@/components/command-completion-popup";
import { ComposerSketchPad } from "@/components/composer-sketch-pad";
import { McpServerCompletionPopup, mcpServerCompletionOptionId } from "@/components/mcp-server-completion-popup";
import { SkillCompletionPopup, skillCompletionOptionId } from "@/components/skill-completion-popup";
import { useCommandCompletion } from "@/hooks/use-command-completion";
import { useMcpServerCompletion } from "@/hooks/use-mcp-server-completion";
import { useSkillCompletion } from "@/hooks/use-skill-completion";
import { useSpeechTranscription } from "@/hooks/use-speech-transcription";
import { commandInvocationText, type CommandInvocation } from "@/lib/roder-commands";
import {
  createSkillPromptEditor,
  insertSkillPromptCompletionTrigger,
  readSkillPromptEditorSelectionOffset,
  readSkillPromptEditorText,
  registerSkillPromptPlainText,
  registerSkillPromptSubmit,
  writeSkillPromptEditorText,
} from "@/lib/lexical-skill-prompt";
import { cn } from "@/lib/utils";
import type { LexicalEditor } from "lexical";

export const RODER_COMPOSER_APPEND_EVENT = "roder:composer-append";

export type ComposerAppendEventDetail = {
  text: string;
};

const DRAFT_SAVE_DEBOUNCE_MS = 120;

export function appendComposerDraftText(currentPrompt: string, incomingText: string): string {
  if (!incomingText) {
    return currentPrompt;
  }
  if (currentPrompt.length === 0) {
    return incomingText;
  }
  return currentPrompt.endsWith("\n") ? `${currentPrompt}${incomingText}` : `${currentPrompt}\n${incomingText}`;
}

function writeEditorTextSilently(
  editor: LexicalEditor,
  isHydratingRef: { current: boolean },
  skills: SkillDescriptor[],
  nextText: string,
  selectionOffset = nextText.length,
): void {
  isHydratingRef.current = true;
  try {
    writeSkillPromptEditorText(editor, nextText, skills, selectionOffset);
  } finally {
    isHydratingRef.current = false;
  }
}

export function registerComposerAppendListener(
  target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  onAppend: (text: string) => void,
): () => void {
  function handleComposerAppend(event: Event): void {
    const detail = (event as CustomEvent<ComposerAppendEventDetail | undefined>).detail;
    if (!detail || typeof detail.text !== "string" || detail.text.length === 0) {
      return;
    }
    onAppend(detail.text);
  }
  target.addEventListener(RODER_COMPOSER_APPEND_EVENT, handleComposerAppend);
  return () => target.removeEventListener(RODER_COMPOSER_APPEND_EVENT, handleComposerAppend);
}

/*
 * SCROLL BUTTON ANIMATION STORYBOARD
 *
 * Read top-to-bottom. Values are relative to scroll availability changing.
 *
 *   0ms   button mounts or begins exit with opacity 0 <-> 1
 * 120ms   button fade reaches its target opacity
 */
const SCROLL_BUTTON_TIMING = {
  fade: 120, // button opacity transition
};

type ComposerScrollButtonStyle = CSSProperties & {
  "--composer-scroll-button-fade-duration": string;
};

const scrollButtonAnimationStyle: ComposerScrollButtonStyle = {
  "--composer-scroll-button-fade-duration": `${SCROLL_BUTTON_TIMING.fade}ms`,
};

type ComposerProps = {
  activeThreadId: string;
  projectPath?: string;
  hasMessages?: boolean;
  attachmentContextKey?: string;
  busy: boolean;
  queueBusy?: boolean;
  commands: CommandDescriptor[];
  models: RoderModel[];
  routingOptions: InferenceRoutingOptionDescriptor[];
  skills: SkillDescriptor[];
  selectedModel: string;
  selectedModelProvider: string;
  selectedSelectionMode: ModelSelectionMode;
  agentSwarmMode: boolean;
  agentSwarmModeAvailable: boolean;
  fastMode: boolean;
  selectedReasoning: ReasoningEffort;
  attachments: DesktopAttachment[];
  queuedPrompts: QueuedPrompt[];
  focusSignal: number;
  showScrollToBottom: boolean;
  onSelectedModelChange: (model: string, provider?: string) => void;
  onSelectedAutoModelChange: (optionId: string) => void;
  onAgentSwarmModeChange: (enabled: boolean) => void;
  onFastModeChange: (enabled: boolean) => void;
  onSelectedReasoningChange: (reasoning: ReasoningEffort) => void;
  onScrollToBottom: () => void;
  onAttachmentsChange: (attachments: DesktopAttachment[]) => void;
  onQueuePrompt: (threadId: string, prompt: string, attachments: DesktopAttachment[]) => QueuedPrompt;
  onRemoveQueuedPrompt: (threadId: string, queuedPromptId: string) => void;
  onCommandSubmit: (invocation: CommandInvocation) => Promise<void>;
  onSend: (prompt: string, attachments: DesktopAttachment[]) => Promise<void>;
  onSteer: (prompt: string, attachments: DesktopAttachment[]) => Promise<void>;
  onStop: () => Promise<void>;
};

async function imageFileToPngDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not prepare pasted image");
    }

    context.drawImage(bitmap, 0, 0);
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}

export function Composer({
  activeThreadId,
  projectPath,
  hasMessages,
  attachmentContextKey = "",
  busy,
  queueBusy = busy,
  commands,
  models,
  routingOptions,
  skills,
  selectedModel,
  selectedModelProvider,
  selectedSelectionMode,
  agentSwarmMode,
  agentSwarmModeAvailable,
  fastMode,
  selectedReasoning,
  attachments,
  queuedPrompts,
  focusSignal,
  showScrollToBottom,
  onSelectedModelChange,
  onSelectedAutoModelChange,
  onAgentSwarmModeChange,
  onFastModeChange,
  onSelectedReasoningChange,
  onScrollToBottom,
  onAttachmentsChange,
  onQueuePrompt,
  onRemoveQueuedPrompt,
  onCommandSubmit,
  onSend,
  onSteer,
  onStop,
}: ComposerProps): React.JSX.Element {
  const roderAgentThread = use(RoderAgentThreadContext);
  const activeBackend = useRoderStore((state) => state.activeBackend) ?? "roder";
  const selectedWorkspaceCwd = useRoderStore((state) => state.selectedWorkspaceCwd);
  const statusCwd = useRoderStore((state) => state.status.cwd);
  const activeThread = useRoderStore(
    (state) => state.threadDetails[activeThreadId] ?? state.threads.find((thread) => thread.id === activeThreadId),
  );
  const selectedCloudMachineWorkspace = useCloudMachinesStore((state) => {
    if (!state.selectedMachineId) return "";
    const machine = state.machines.find((entry) => entry.id === state.selectedMachineId);
    return machine && machine.providerId !== "unix-local" ? machine.workspace : "";
  });
  const resolvedProjectPath = projectPath ?? (selectedCloudMachineWorkspace || selectedWorkspaceCwd || statusCwd || "");
  const draftKey = composerDraftKey(activeThreadId, resolvedProjectPath);
  const busySubmitAction = useComposerPreferencesStore((state) => state.busySubmitAction);

  const [prompt, setPrompt] = useState(() => useComposerDraftsStore.getState().getDraft(draftKey)?.prompt ?? "");
  const [forking, setForking] = useState(false);
  const [forkError, setForkError] = useState<string | null>(null);
  // Guard only, never rendered: refs avoid synchronous setState inside the drain effect.
  const drainingQueuedPromptIdRef = useRef<string | null>(null);
  const steeringQueuedPromptIdRef = useRef<string | null>(null);
  const [blockedQueuedPromptId, setBlockedQueuedPromptId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [sketchOpen, setSketchOpen] = useState(false);
  const [caretPosition, setCaretPosition] = useState(prompt.length);
  const [attachmentPreparation] = useState(() => new AttachmentPreparation());
  const attachmentContext = JSON.stringify([activeThreadId, attachmentContextKey]);
  const [attachmentStatus, setAttachmentStatus] = useState({
    context: attachmentContext,
    generation: attachmentPreparation.generation,
    pending: 0,
    errors: [] as string[],
  });
  const attachmentStatusCurrent =
    attachmentStatus.context === attachmentContext && attachmentStatus.generation === attachmentPreparation.generation;
  const preparingAttachments = attachmentStatusCurrent ? attachmentStatus.pending : 0;
  const attachmentErrors = attachmentStatusCurrent ? attachmentStatus.errors : [];
  const attachmentsRef = useRef(attachments);
  const changeAttachmentsRef = useRef(onAttachmentsChange);
  const draftKeyRef = useRef(draftKey);
  const hydratedDraftKeyRef = useRef<string | null>(null);
  const isHydratingRef = useRef(false);
  const pendingDraftWriteRef = useRef<{ key: string; prompt: string } | null>(null);
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    return () => attachmentPreparation.invalidate();
  }, [attachmentPreparation, activeThreadId, attachmentContextKey]);
  // Async preparation must merge into the latest committed composer, not its starting snapshot.
  useLayoutEffect(() => {
    attachmentsRef.current = attachments;
    changeAttachmentsRef.current = onAttachmentsChange;
  }, [attachments, onAttachmentsChange]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Preserve singleton third-party Lexical editor identity across renders.
  const skillPromptEditor = useMemo(() => createSkillPromptEditor(), []);
  const skillCompletionListboxId = useId();
  const commandCompletionListboxId = useId();
  const mcpServerCompletionListboxId = useId();
  const skillsRef = useRef(skills);
  const skillNamesKey = skills
    .map((skill) => skill.name)
    .toSorted()
    .join("|");
  useLayoutEffect(() => {
    skillsRef.current = skills;
  }, [skills]);

  function cancelPendingDraftWrite(): void {
    if (draftSaveTimerRef.current !== null) {
      clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    pendingDraftWriteRef.current = null;
  }

  function flushPendingDraftWrite(): void {
    if (draftSaveTimerRef.current !== null) {
      clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    const pending = pendingDraftWriteRef.current;
    pendingDraftWriteRef.current = null;
    if (pending) {
      useComposerDraftsStore.getState().setPrompt(pending.key, pending.prompt);
    }
  }

  function scheduleDraftPromptWrite(key: string, nextPrompt: string): void {
    pendingDraftWriteRef.current = { key, prompt: nextPrompt };
    if (draftSaveTimerRef.current !== null) {
      clearTimeout(draftSaveTimerRef.current);
    }
    draftSaveTimerRef.current = setTimeout(() => {
      draftSaveTimerRef.current = null;
      const pending = pendingDraftWriteRef.current;
      pendingDraftWriteRef.current = null;
      if (pending) {
        useComposerDraftsStore.getState().setPrompt(pending.key, pending.prompt);
      }
    }, DRAFT_SAVE_DEBOUNCE_MS);
  }

  useEffect(() => {
    window.addEventListener("beforeunload", flushPendingDraftWrite);
    return () => {
      window.removeEventListener("beforeunload", flushPendingDraftWrite);
      flushPendingDraftWrite();
    };
  }, []);

  useEffect(() => {
    const previouslyHydrated = hydratedDraftKeyRef.current !== null;
    if (hydratedDraftKeyRef.current === draftKey) {
      return;
    }
    flushPendingDraftWrite();
    draftKeyRef.current = draftKey;
    const savedDraft = useComposerDraftsStore.getState().getDraft(draftKey);
    const nextPrompt = savedDraft?.prompt ?? "";
    const nextAttachments = savedDraft?.attachments ?? [];
    writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, nextPrompt, nextPrompt.length);
    setPrompt(nextPrompt);
    setCaretPosition(nextPrompt.length);
    hydratedDraftKeyRef.current = draftKey;
    if (
      (previouslyHydrated || nextAttachments.length > 0) &&
      !sameComposerAttachments(attachmentsRef.current, nextAttachments)
    ) {
      attachmentsRef.current = nextAttachments;
      changeAttachmentsRef.current(nextAttachments);
    }
  }, [draftKey, skillPromptEditor]);

  useEffect(() => {
    if (focusSignal > 0) {
      skillPromptEditor.focus();
    }
  }, [focusSignal, skillPromptEditor]);

  useEffect(() => {
    const selectionOffset = readSkillPromptEditorSelectionOffset(skillPromptEditor);
    const currentText = readSkillPromptEditorText(skillPromptEditor);
    writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, currentText, selectionOffset);
  }, [skillPromptEditor, skillNamesKey]);

  useEffect(
    () =>
      registerComposerAppendListener(window, (incomingText) => {
        cancelPendingDraftWrite();
        const currentPrompt = readSkillPromptEditorText(skillPromptEditor);
        const nextPrompt = appendComposerDraftText(currentPrompt, incomingText);
        writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, nextPrompt, nextPrompt.length);
        setPrompt(nextPrompt);
        setCaretPosition(nextPrompt.length);
        useComposerDraftsStore.getState().setPrompt(draftKeyRef.current, nextPrompt);
        skillPromptEditor.focus();
      }),
    [skillPromptEditor],
  );

  function appendTranscribedText(text: string): void {
    cancelPendingDraftWrite();
    const currentPrompt = readSkillPromptEditorText(skillPromptEditor);
    const trimmed = currentPrompt.trim();
    const nextPrompt = trimmed ? `${trimmed} ${text}` : text;
    writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, nextPrompt, nextPrompt.length);
    setPrompt(nextPrompt);
    setCaretPosition(nextPrompt.length);
    useComposerDraftsStore.getState().setPrompt(draftKeyRef.current, nextPrompt);
  }
  const {
    isRecording,
    isTranscribing,
    recordingError,
    clearRecordingError,
    lifecycleRef: speechLifecycleRef,
    toggleRecording,
  } = useSpeechTranscription({ onTranscriptionText: appendTranscribedText });

  function handlePromptEditorChange(nextPrompt: string, nextCaret: number): void {
    setPrompt(nextPrompt);
    setCaretPosition(nextCaret);
    if (recordingError) {
      clearRecordingError();
    }
    if (!isHydratingRef.current) {
      scheduleDraftPromptWrite(draftKeyRef.current, nextPrompt);
    }
  }

  const canSubmit = preparingAttachments === 0 && (prompt.trim().length > 0 || attachments.length > 0);
  const activeQueueKey = activeThreadId || "new-thread";
  const hasQueuedPrompts = queuedPrompts.length > 0;

  function restorePromptEditor(
    nextPrompt: string,
    nextAttachments: DesktopAttachment[],
    targetDraftKey = draftKeyRef.current,
  ): void {
    cancelPendingDraftWrite();
    useComposerDraftsStore.getState().setDraft(targetDraftKey, {
      prompt: nextPrompt,
      attachments: nextAttachments,
    });
    if (targetDraftKey !== draftKeyRef.current) {
      return;
    }
    setPrompt(nextPrompt);
    setCaretPosition(nextPrompt.length);
    writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, nextPrompt, nextPrompt.length);
    changeAttachments(nextAttachments);
  }

  useEffect(() => {
    if (
      queueBusy ||
      attachmentPreparation.pending > 0 ||
      preparingAttachments > 0 ||
      drainingQueuedPromptIdRef.current ||
      steeringQueuedPromptIdRef.current ||
      queuedPrompts.length === 0
    ) {
      return;
    }
    const nextQueuedPrompt = queuedPrompts[0];
    if (blockedQueuedPromptId === nextQueuedPrompt.id) {
      return;
    }
    drainingQueuedPromptIdRef.current = nextQueuedPrompt.id;
    void (async () => {
      try {
        await onSend(nextQueuedPrompt.prompt, nextQueuedPrompt.attachments);
        onRemoveQueuedPrompt(activeQueueKey, nextQueuedPrompt.id);
        setBlockedQueuedPromptId(null);
      } catch {
        setBlockedQueuedPromptId(nextQueuedPrompt.id);
      } finally {
        drainingQueuedPromptIdRef.current = null;
      }
    })();
  }, [
    activeQueueKey,
    blockedQueuedPromptId,
    onRemoveQueuedPrompt,
    onSend,
    queueBusy,
    preparingAttachments,
    attachmentPreparation,
    queuedPrompts,
  ]);

  function editQueuedPrompt(item: QueuedPrompt): void {
    cancelPendingDraftWrite();
    setBlockedQueuedPromptId((blockedId) => (blockedId === item.id ? null : blockedId));
    onRemoveQueuedPrompt(activeQueueKey, item.id);
    setPrompt(item.prompt);
    setCaretPosition(item.prompt.length);
    writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, item.prompt, item.prompt.length);
    const nextAttachments = [...item.attachments];
    useComposerDraftsStore.getState().setDraft(draftKeyRef.current, {
      prompt: item.prompt,
      attachments: nextAttachments,
    });
    changeAttachments(nextAttachments);
    skillPromptEditor.focus();
  }

  function deleteQueuedPrompt(itemId: string): void {
    setBlockedQueuedPromptId((blockedId) => (blockedId === itemId ? null : blockedId));
    onRemoveQueuedPrompt(activeQueueKey, itemId);
  }

  async function steerQueuedPrompt(item: QueuedPrompt): Promise<void> {
    if (attachmentPreparation.pending > 0 || steeringQueuedPromptIdRef.current) return;
    steeringQueuedPromptIdRef.current = item.id;
    try {
      await onSteer(item.prompt, item.attachments);
      setBlockedQueuedPromptId((blockedId) => (blockedId === item.id ? null : blockedId));
      onRemoveQueuedPrompt(activeQueueKey, item.id);
    } catch {
      // The store surfaces the error; retain the message when steering fails.
    } finally {
      if (steeringQueuedPromptIdRef.current === item.id) {
        steeringQueuedPromptIdRef.current = null;
      }
    }
  }

  const skillCompletion = useSkillCompletion({
    editor: skillPromptEditor,
    prompt,
    caretPosition,
    skills,
    onPromptChange: handlePromptEditorChange,
  });
  const mcpServerCompletion = useMcpServerCompletion({
    editor: skillPromptEditor,
    prompt,
    caretPosition,
    skills,
    onPromptChange: handlePromptEditorChange,
  });
  const commandCompletion = useCommandCompletion({
    editor: skillPromptEditor,
    prompt,
    caretPosition,
    commands,
    skills,
    disabled: attachments.length > 0,
    onPromptChange: handlePromptEditorChange,
    onCommandSubmit: (invocation) => void submitCommand(invocation),
  });

  async function submit(options: SubmitOptions = {}): Promise<void> {
    if (attachmentPreparation.pending > 0) return;
    const value = prompt.trim();
    if (!value && attachmentsRef.current.length === 0) {
      return;
    }
    const submittedAttachments = attachmentsRef.current;
    const submitDraftKey = draftKeyRef.current;
    cancelPendingDraftWrite();
    setPrompt("");
    setCaretPosition(0);
    writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, "", 0);
    useComposerDraftsStore.getState().clearDraft(submitDraftKey);
    attachmentsRef.current = [];
    changeAttachmentsRef.current([]);
    if (queueBusy) {
      const action = resolveBusySubmitAction({
        preferred: busySubmitAction,
        inverted: Boolean(options.invert),
        canSteer: busy,
      });
      if (action === "queue") {
        onQueuePrompt(activeQueueKey, value, submittedAttachments);
        return;
      }
      try {
        await onSteer(value, submittedAttachments);
      } catch {
        // The store surfaces the steer error; put the draft back so nothing is lost.
        restorePromptEditor(value, submittedAttachments, submitDraftKey);
      }
      return;
    }
    try {
      await onSend(value, submittedAttachments);
    } catch {
      // The store has already surfaced the error; keep direct submits from becoming unhandled rejections.
      restorePromptEditor(value, submittedAttachments, submitDraftKey);
    }
  }

  async function submitCommand(invocation: CommandInvocation): Promise<void> {
    if (attachmentPreparation.pending > 0) return;
    const commandText = commandInvocationText(invocation);
    const submitDraftKey = draftKeyRef.current;
    cancelPendingDraftWrite();
    setPrompt("");
    setCaretPosition(0);
    writeEditorTextSilently(skillPromptEditor, isHydratingRef, skillsRef.current, "", 0);
    useComposerDraftsStore.getState().clearDraft(submitDraftKey);
    attachmentsRef.current = [];
    changeAttachmentsRef.current([]);
    if (queueBusy) {
      onQueuePrompt(activeQueueKey, commandText, []);
      return;
    }
    try {
      await onCommandSubmit(invocation);
    } catch {
      // The store has already surfaced the error; keep direct submits from becoming unhandled rejections.
      restorePromptEditor(commandText, [], submitDraftKey);
    }
  }

  function handlePromptEditorKeyDownCapture(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (commandCompletion.handleCommandCompletionKeyDown(event)) {
      return;
    }
    if (mcpServerCompletion.handleMcpServerCompletionKeyDown(event)) {
      return;
    }
    skillCompletion.handleSkillCompletionKeyDown(event);
  }

  function toggleAgentSwarmMode(): void {
    if (agentSwarmModeAvailable) {
      onAgentSwarmModeChange(!agentSwarmMode);
    }
  }

  function changeAttachments(nextAttachments: DesktopAttachment[]): void {
    attachmentsRef.current = nextAttachments;
    useComposerDraftsStore.getState().setAttachments(draftKeyRef.current, nextAttachments);
    changeAttachmentsRef.current(nextAttachments);
  }

  function addAttachments(nextAttachments: DesktopAttachment[]): void {
    changeAttachments(mergeAttachments(attachmentsRef.current, nextAttachments));
  }

  function removeAttachment(id: string): void {
    changeAttachments(attachmentsRef.current.filter((attachment) => attachment.id !== id));
  }

  function attachSketch(attachment: DesktopAttachment): void {
    addAttachments([attachment]);
    skillPromptEditor.focus();
  }

  function insertCompletionTrigger(trigger: string): void {
    const next = insertSkillPromptCompletionTrigger(skillPromptEditor, trigger, skills);
    handlePromptEditorChange(next.text, next.caret);
    requestAnimationFrame(() => {
      skillPromptEditor.focus();
    });
  }

  async function attachFiles(files: FileList | File[]): Promise<void> {
    await prepareAttachments(Array.from(files), async (source) => {
      const [file] = window.roderDesktop.resolveDroppedFiles([source]);
      if (!file) throw new Error(`Could not attach ${source.name}: no local file path`);
      let imageUrl: string | undefined;
      if (attachmentImageType(source)) {
        imageUrl = await imageFileToPngDataUrl(source);
      }
      return {
        ...file,
        type: imageUrl ? "image/png" : file.type,
        id: crypto.randomUUID(),
        imageUrl,
        source: "file" as const,
      };
    });
  }

  async function attachPastedImages(files: File[]): Promise<void> {
    await prepareAttachments(files, async (file) => {
      const dataUrl = await imageFileToPngDataUrl(file);
      const saved = await window.roderDesktop.clipboardSaveImage(dataUrl);
      return {
        ...saved,
        name: file.name || saved.name,
        id: crypto.randomUUID(),
        imageUrl: dataUrl,
        source: "clipboard" as const,
      };
    });
  }

  async function prepareAttachments(files: File[], prepare: (file: File) => Promise<DesktopAttachment>): Promise<void> {
    const work = attachmentPreparation.prepare(files, async (file) => {
      try {
        return await prepare(file);
      } catch (error) {
        throw new Error(
          `${file.name || "Image"}: ${error instanceof Error ? error.message : "Could not prepare attachment"}`,
        );
      }
    });
    setAttachmentStatus({
      context: attachmentContext,
      generation: attachmentPreparation.generation,
      pending: attachmentPreparation.pending,
      errors: [],
    });
    const result = await work;
    if (!result) return;
    addAttachments(result.attachments);
    setAttachmentStatus((status) => ({
      context: attachmentContext,
      generation: attachmentPreparation.generation,
      pending: attachmentPreparation.pending,
      errors: [
        ...(status.context === attachmentContext && status.generation === attachmentPreparation.generation
          ? status.errors
          : []),
        ...result.errors,
      ],
    }));
  }

  function handlePaste(event: React.ClipboardEvent<HTMLDivElement>): void {
    const imageFiles = Array.from(event.clipboardData.files).filter((file) => attachmentImageType(file));
    if (imageFiles.length === 0) {
      return;
    }
    event.preventDefault();
    void attachPastedImages(imageFiles);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files.length > 0) {
      void attachFiles(event.dataTransfer.files);
    }
  }

  const completionOpen =
    commandCompletion.showCommandCompletionMenu ||
    mcpServerCompletion.showMcpServerCompletionMenu ||
    skillCompletion.showSkillCompletionMenu;
  const activeCompletionListboxId = commandCompletion.showCommandCompletionMenu
    ? commandCompletionListboxId
    : mcpServerCompletion.showMcpServerCompletionMenu
      ? mcpServerCompletionListboxId
      : skillCompletionListboxId;
  const activeCompletionOptionId = commandCompletion.showCommandCompletionMenu
    ? commandCompletionOptionId(commandCompletionListboxId, commandCompletion.highlightedCommandIndex)
    : mcpServerCompletion.showMcpServerCompletionMenu
      ? mcpServerCompletionOptionId(mcpServerCompletionListboxId, mcpServerCompletion.highlightedMcpServerIndex)
      : skillCompletion.showSkillCompletionMenu
        ? skillCompletionOptionId(skillCompletionListboxId, skillCompletion.highlightedSkillIndex)
        : undefined;

  const threadHasMessages =
    hasMessages ?? Boolean(activeThreadId && (activeThread?.messageCount ?? activeThread?.turns?.length ?? 0) > 0);
  const placeholderText = busy
    ? "Wait for the current run to finish"
    : threadHasMessages
      ? "Send follow-up"
      : "Ask Roder to build, fix, or explore...";
  const isPiThread = Boolean(
    activeThread && (activeThread.agentBackend === "pi" || activeThread.modelProvider === "pi"),
  );
  const showNativeForkButton = Boolean(
    activeThreadId && !isPiThread && (!activeThread?.agentBackend || activeThread.agentBackend === "roder"),
  );

  async function handleForkThread(): Promise<void> {
    if (!activeThreadId || busy || forking) return;
    setForking(true);
    setForkError(null);
    try {
      const latestTurnId = activeThread?.turns?.at(-1)?.id;
      const result = await roderIpc.forkThread(activeThreadId, {
        fromTurnId: latestTurnId,
      });
      if (result?.thread?.id) {
        await useRoderStore.getState().selectThread(result.thread.id);
      }
    } catch (error) {
      setForkError(errorMessage(error));
    } finally {
      setForking(false);
    }
  }

  return (
    <div
      ref={speechLifecycleRef}
      className="@container mx-auto w-full max-w-3xl px-2.5 pb-2 pt-0 @[520px]:px-4 @[520px]:pb-3"
      onDragEnter={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          setDragActive(true);
        }
      }}
      onDragLeave={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
          setDragActive(false);
        }
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
        }
      }}
      onDrop={handleDrop}
    >
      <div
        className={cn(
          "relative mt-1 rounded-xl bg-card/95 shadow-sm ring-1 ring-border/70 backdrop-blur-md transition-[background-color,box-shadow] @[520px]:mt-2 @[520px]:rounded-2xl",
          dragActive && "bg-card shadow-md ring-2 ring-ring/30",
        )}
      >
        <ScrollToBottomButton visible={showScrollToBottom} onClick={onScrollToBottom} />
        {!activeThreadId && <WorktreeSetupProgress />}
        {hasQueuedPrompts && (
          <QueuedPromptList
            busy={busy}
            items={queuedPrompts}
            onDelete={deleteQueuedPrompt}
            onEdit={editQueuedPrompt}
            onSteer={(item) => void steerQueuedPrompt(item)}
          />
        )}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-border px-3 py-2">
            {attachments.map((attachment) => (
              <AttachmentChip
                key={attachment.id}
                attachment={attachment}
                onRemove={() => removeAttachment(attachment.id)}
              />
            ))}
          </div>
        )}
        {sketchOpen && <ComposerSketchPad onAttach={attachSketch} onClose={() => setSketchOpen(false)} />}
        <CommandCompletionPopup
          visible={commandCompletion.showCommandCompletionMenu}
          listboxId={commandCompletionListboxId}
          commands={commandCompletion.commandCompletions}
          highlightedCommandIndex={commandCompletion.highlightedCommandIndex}
          onHighlight={commandCompletion.setHighlightedCommandIndex}
          onSelect={commandCompletion.runCommandCompletion}
        />
        <McpServerCompletionPopup
          visible={mcpServerCompletion.showMcpServerCompletionMenu}
          listboxId={mcpServerCompletionListboxId}
          servers={mcpServerCompletion.mcpServerCompletions}
          highlightedServerIndex={mcpServerCompletion.highlightedMcpServerIndex}
          onHighlight={mcpServerCompletion.setHighlightedMcpServerIndex}
          onSelect={mcpServerCompletion.insertMcpServerCompletion}
        />
        <SkillCompletionPopup
          visible={skillCompletion.showSkillCompletionMenu}
          listboxId={skillCompletionListboxId}
          skills={skillCompletion.skillCompletions}
          highlightedSkillIndex={skillCompletion.highlightedSkillIndex}
          onHighlight={skillCompletion.setHighlightedSkillIndex}
          onSelect={skillCompletion.insertSkillCompletion}
        />
        <div className="px-2.5 py-1.5 @[520px]:px-3 @[520px]:py-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            aria-label="Attach files"
            className="hidden"
            onChange={(event) => {
              if (event.currentTarget.files) {
                void attachFiles(event.currentTarget.files);
              }
              event.currentTarget.value = "";
            }}
          />
          <SkillPromptEditor
            editor={skillPromptEditor}
            draftKey={draftKey}
            skills={skills}
            value={prompt}
            placeholder={placeholderText}
            completionOpen={completionOpen}
            completionListboxId={activeCompletionListboxId}
            activeCompletionId={activeCompletionOptionId}
            onChange={handlePromptEditorChange}
            onKeyDownCapture={handlePromptEditorKeyDownCapture}
            onSubmitKey={(invert) => void submit({ invert })}
            allowShiftSubmit={busy && canSubmit}
            onPaste={handlePaste}
          />
          {recordingError && <div className="text-sm text-destructive px-1 pb-2">{recordingError}</div>}
          {forkError && (
            <div role="alert" className="text-sm text-destructive px-1 pb-2">
              {forkError}
            </div>
          )}
          {preparingAttachments > 0 && (
            <div role="status" className="px-1 pb-2 text-sm text-muted-foreground">
              Preparing {preparingAttachments} attachment{preparingAttachments === 1 ? "" : "s"}...
            </div>
          )}
          {attachmentErrors.length > 0 && (
            <div role="alert" className="px-1 pb-2 text-sm text-destructive">
              {attachmentErrors.map((error, index) => (
                <div key={`${index}:${error}`}>{error}</div>
              ))}
            </div>
          )}
          <ComposerBottomBar
            activeThreadId={activeThreadId}
            activeThread={activeThread}
            activeBackend={activeBackend}
            roderAgentThread={roderAgentThread}
            busy={busy}
            queueBusy={queueBusy}
            canSubmit={canSubmit}
            isPiThread={isPiThread}
            showNativeForkButton={showNativeForkButton}
            forking={forking}
            agentSwarmMode={agentSwarmMode}
            agentSwarmModeAvailable={agentSwarmModeAvailable}
            fastMode={fastMode}
            models={models}
            routingOptions={routingOptions}
            selectedModel={selectedModel}
            selectedModelProvider={selectedModelProvider}
            selectedSelectionMode={selectedSelectionMode}
            selectedReasoning={selectedReasoning}
            isRecording={isRecording}
            isTranscribing={isTranscribing}
            onToggleAgentSwarmMode={toggleAgentSwarmMode}
            onInsertCompletionTrigger={insertCompletionTrigger}
            onOpenSketch={() => setSketchOpen(true)}
            onUploadFile={() => fileInputRef.current?.click()}
            onToggleRecording={toggleRecording}
            onForkThread={() => void handleForkThread()}
            onSelectedModelChange={onSelectedModelChange}
            onSelectedAutoModelChange={onSelectedAutoModelChange}
            onSelectedReasoningChange={onSelectedReasoningChange}
            onFastModeChange={onFastModeChange}
            busySubmitAction={busySubmitAction}
            onSubmit={(options) => void submit(options)}
            onStop={() => void onStop()}
          />
        </div>
      </div>
    </div>
  );
}

function QueuedPromptList({
  busy,
  items,
  onDelete,
  onEdit,
  onSteer,
}: {
  busy: boolean;
  items: QueuedPrompt[];
  onDelete: (itemId: string) => void;
  onEdit: (item: QueuedPrompt) => void;
  onSteer: (item: QueuedPrompt) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-1 px-3 pb-1 pt-2" aria-label="Queued messages">
      {items.map((item, index) => (
        <div key={item.id} className="flex items-center gap-2 rounded-2xl bg-muted/30 px-2 py-1.5 text-sm">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <div className="mt-0.5 shrink-0 tabular-nums text-xs font-medium text-muted-foreground">{index + 1}.</div>
            <div className="min-w-0 flex-1">
              <div className="line-clamp-3 whitespace-pre-wrap text-foreground">
                {item.prompt || attachmentSummary(item.attachments)}
              </div>
              {item.attachments.length > 0 && item.prompt && (
                <div className="mt-1 text-xs text-muted-foreground">{attachmentSummary(item.attachments)}</div>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 text-muted-foreground">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs font-medium text-foreground hover:bg-accent"
              aria-label="Steer with queued message"
              disabled={!busy}
              title={busy ? "Steer running turn" : "Start a turn before steering"}
              onClick={() => onSteer(item)}
            >
              Steer
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Edit queued message"
              onClick={() => onEdit(item)}
            >
              <Pencil className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Delete queued message"
              onClick={() => onDelete(item.id)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

function attachmentSummary(attachments: DesktopAttachment[]): string {
  if (attachments.length === 0) {
    return "Attachment-only message";
  }
  return `${attachments.length} attachment${attachments.length === 1 ? "" : "s"}`;
}

type SkillPromptEditorProps = {
  editor: LexicalEditor;
  draftKey: string;
  skills: SkillDescriptor[];
  value: string;
  placeholder: string;
  completionOpen: boolean;
  completionListboxId: string;
  activeCompletionId: string | undefined;
  onChange: (value: string, caret: number) => void;
  onKeyDownCapture: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  onSubmitKey: (shift: boolean) => void;
  allowShiftSubmit: boolean;
  onPaste: (event: React.ClipboardEvent<HTMLDivElement>) => void;
};

function SkillPromptEditor({
  editor,
  draftKey,
  skills,
  value,
  placeholder,
  completionOpen,
  completionListboxId,
  activeCompletionId,
  onChange,
  onKeyDownCapture,
  onSubmitKey,
  allowShiftSubmit,
  onPaste,
}: SkillPromptEditorProps): React.JSX.Element {
  const editorRootRef = useRef<HTMLDivElement | null>(null);
  const skillsRef = useRef(skills);
  const onChangeRef = useRef(onChange);
  const onSubmitKeyRef = useRef(onSubmitKey);
  const allowShiftSubmitRef = useRef(allowShiftSubmit);
  // Registered Lexical commands read the latest callbacks without re-registering on every store update.
  useLayoutEffect(() => {
    skillsRef.current = skills;
    onChangeRef.current = onChange;
    onSubmitKeyRef.current = onSubmitKey;
    allowShiftSubmitRef.current = allowShiftSubmit;
  });

  useEffect(() => {
    const rootElement = editorRootRef.current;
    if (!rootElement) {
      return;
    }
    editor.setRootElement(rootElement);
    return () => {
      editor.setRootElement(null);
    };
  }, [editor]);

  useEffect(() => registerSkillPromptPlainText(editor, () => skillsRef.current), [editor]);

  useEffect(
    () =>
      registerSkillPromptSubmit(
        editor,
        (shift) => onSubmitKeyRef.current(shift),
        () => allowShiftSubmitRef.current,
      ),
    [editor],
  );

  useEffect(() => registerHistory(editor, createEmptyHistoryState(), 300), [draftKey, editor]);

  useEffect(
    () =>
      editor.registerUpdateListener(() => {
        onChangeRef.current(readSkillPromptEditorText(editor), readSkillPromptEditorSelectionOffset(editor));
      }),
    [editor],
  );

  return (
    <div className="relative">
      {value.length === 0 && (
        <div className="pointer-events-none absolute left-1 top-1 font-[var(--font-ui)] text-[var(--font-size-composer)] font-medium leading-[1.45] text-muted-foreground @[520px]:top-2">
          {placeholder}
        </div>
      )}
      <div
        ref={editorRootRef}
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        aria-autocomplete="list"
        aria-controls={completionOpen ? completionListboxId : undefined}
        aria-activedescendant={completionOpen ? activeCompletionId : undefined}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        tabIndex={0}
        className="skill-prompt-editor relative min-h-8 w-full whitespace-pre-wrap break-words rounded-md bg-transparent px-1 py-1 font-[var(--font-ui)] text-[var(--font-size-composer)] font-medium leading-[1.45] text-foreground caret-primary outline-none @[520px]:min-h-11 @[520px]:py-2 [&_p]:m-0 [&_p]:min-h-[1.45em]"
        onKeyDownCapture={onKeyDownCapture}
        onPaste={onPaste}
      />
    </div>
  );
}

function ScrollToBottomButton({ visible, onClick }: { visible: boolean; onClick: () => void }): React.JSX.Element {
  return (
    <div
      className="composer-scroll-button-region absolute -top-14 left-0 right-0 flex h-14 items-center"
      aria-hidden={!visible}
      data-visible={visible ? "true" : undefined}
      style={scrollButtonAnimationStyle}
    >
      <Button
        variant="ghost"
        size="icon"
        className="rounded-full bg-card/95 text-muted-foreground shadow-sm ring-1 ring-border/70 hover:bg-card hover:text-foreground"
        aria-label="Scroll to bottom"
        tabIndex={visible ? 0 : -1}
        onClick={onClick}
      >
        <ArrowDown className="size-4" />
      </Button>
    </div>
  );
}
