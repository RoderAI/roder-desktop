import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ComposerBottomBar, type ComposerBottomBarProps } from "../src/components/composer-bottom-bar";
import {
  RODER_COMPOSER_APPEND_EVENT,
  appendComposerDraftText,
  registerComposerAppendListener,
} from "../src/components/composer";
import {
  createSkillPromptEditor,
  readSkillPromptEditorText,
  writeSkillPromptEditorText,
} from "../src/lib/lexical-skill-prompt";

function baseBottomBarProps(overrides: Partial<ComposerBottomBarProps> = {}): ComposerBottomBarProps {
  return {
    activeThreadId: "thread-1",
    activeBackend: "roder",
    roderAgentThread: false,
    busy: false,
    queueBusy: false,
    canSubmit: true,
    isPiThread: false,
    showNativeForkButton: true,
    forking: false,
    agentSwarmMode: false,
    agentSwarmModeAvailable: true,
    fastMode: false,
    models: [
      {
        id: "claude-opus-4-6",
        name: "Claude Opus 4.6 Extended Thinking",
        modelProvider: "anthropic",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
        defaultReasoningEffort: "high",
      },
    ],
    routingOptions: [],
    selectedModel: "claude-opus-4-6",
    selectedModelProvider: "anthropic",
    selectedSelectionMode: {
      type: "manual",
      provider: "anthropic",
      model: "claude-opus-4-6",
      reasoning: "high",
    },
    selectedReasoning: "high",
    isRecording: false,
    isTranscribing: false,
    onToggleAgentSwarmMode: () => undefined,
    onInsertCompletionTrigger: () => undefined,
    onOpenSketch: () => undefined,
    onUploadFile: () => undefined,
    onToggleRecording: () => undefined,
    onForkThread: () => undefined,
    onSelectedModelChange: () => undefined,
    onSelectedAutoModelChange: () => undefined,
    onSelectedReasoningChange: () => undefined,
    onFastModeChange: () => undefined,
    onSubmit: () => undefined,
    onStop: () => undefined,
    ...overrides,
  };
}

test("ComposerBottomBar keeps Submit/Stop and Voice Mic pinned shrink-0 outside the overflow-hidden left strip", () => {
  const html = renderToStaticMarkup(React.createElement(ComposerBottomBar, baseBottomBarProps()));

  const controlsStripIndex = html.indexOf('data-composer-controls-strip=""');
  const pinnedActionsIndex = html.indexOf('data-composer-pinned-actions=""');
  const submitButtonIndex = html.indexOf("composer-submit-button");
  const micButtonIndex = html.indexOf('aria-label="Record voice prompt"');

  expect(controlsStripIndex).toBeGreaterThan(-1);
  expect(pinnedActionsIndex).toBeGreaterThan(controlsStripIndex);
  expect(micButtonIndex).toBeGreaterThan(pinnedActionsIndex);
  expect(submitButtonIndex).toBeGreaterThan(pinnedActionsIndex);

  // Left strip uses flex-1 min-w-0 overflow-hidden without horizontal scrollbar clipping.
  const controlsStripMatch = html.match(/data-composer-controls-strip="" class="([^"]+)"/);
  expect(controlsStripMatch?.[1]).toContain("min-w-0");
  expect(controlsStripMatch?.[1]).toContain("flex-1");
  expect(controlsStripMatch?.[1]).toContain("overflow-hidden");
  expect(controlsStripMatch?.[1]).not.toContain("overflow-x-auto");

  // Pinned right cluster stays shrink-0 outside the overflow-hidden strip.
  const pinnedMatch = html.match(/data-composer-pinned-actions="" class="([^"]+)"/);
  expect(pinnedMatch?.[1]).toContain("shrink-0");
  expect(html).toContain('data-state="send"');
});

test("ComposerBottomBar switches pinned Submit/Stop button to stop state when busy with empty draft", () => {
  const html = renderToStaticMarkup(
    React.createElement(ComposerBottomBar, baseBottomBarProps({ busy: true, canSubmit: false })),
  );

  const pinnedHtml = html.slice(html.indexOf('data-composer-pinned-actions=""'));
  expect(pinnedHtml).toContain('aria-label="Stop inference"');
  expect(pinnedHtml).toContain('data-state="stop"');
  expect(pinnedHtml).toContain("shrink-0");
});

test("ComposerBottomBar shows one model picker for harness, model, and effort, and folds secondary controls", () => {
  const html = renderToStaticMarkup(React.createElement(ComposerBottomBar, baseBottomBarProps()));

  // Harness, model, and effort share a single trigger; the separate pickers are gone.
  expect(html.match(/data-unified-model-picker-trigger=""/g)).toHaveLength(1);
  expect(html).toContain(
    'aria-label="Choose model and effort: Claude Opus 4.6 Extended Thinking on Roder, High effort"',
  );
  expect(html).not.toContain("Agent backend:");
  expect(html).not.toContain("Choose thinking effort");
  expect(html).not.toContain('data-composer-inline-backend=""');

  // The trigger truncates the model name and drops the effort label below @[420px].
  const modelPickerMatch = html.match(/data-composer-model-picker="" class="([^"]+)"/);
  expect(modelPickerMatch?.[1]).toContain("min-w-0");
  expect(modelPickerMatch?.[1]).toContain("overflow-hidden");
  expect(html).toContain('<span class="min-w-0 truncate">Claude Opus 4.6 Extended Thinking</span>');
  expect(html).toContain('<span class="hidden shrink-0 text-muted-foreground @[420px]:inline">High</span>');

  // Compact options popover trigger is visible below @[600px]; inline fork hides below @[420px].
  expect(html).toContain('aria-label="Workspace and execution options"');
  const forkMatch = html.match(
    /data-composer-inline-fork=""[^>]*class="([^"]+)"|class="([^"]+)"[^>]*data-composer-inline-fork=""/,
  );
  const forkClasses = forkMatch?.[1] ?? forkMatch?.[2] ?? "";
  expect(forkClasses).toContain("hidden");
  expect(forkClasses).toContain("@[420px]:inline-flex");
});

test("ComposerBottomBar marks Fast mode on the model trigger only when the model supports it", () => {
  const openAi = baseBottomBarProps({
    fastMode: true,
    models: [{ id: "gpt-6.2-sol", name: "GPT-6.2 Sol", modelProvider: "openai", reasoningEfforts: ["low", "high"] }],
    selectedModel: "gpt-6.2-sol",
    selectedModelProvider: "openai",
    selectedSelectionMode: { type: "manual", provider: "openai", model: "gpt-6.2-sol", reasoning: "high" },
  });
  const triggerLabel = (props: ComposerBottomBarProps) =>
    renderToStaticMarkup(React.createElement(ComposerBottomBar, props))
      .match(/<button[^>]*data-unified-model-picker-trigger=""[^>]*>/)?.[0]
      .match(/aria-label="([^"]*)"/)?.[1];

  expect(triggerLabel(openAi)).toMatch(/^Choose model and effort: GPT-6\.2 Sol on Roder, .*, Fast mode on$/);
  expect(triggerLabel(baseBottomBarProps({ fastMode: true }))).not.toContain("Fast mode");
});

test("new threads expose one workspace settings entry point at all widths", () => {
  const html = renderToStaticMarkup(React.createElement(ComposerBottomBar, baseBottomBarProps({ activeThreadId: "" })));
  expect(html.match(/aria-label="Workspace settings"/g)).toHaveLength(1);
  expect(html).not.toContain('aria-label="Workspace and execution options"');
  expect(html).not.toContain('aria-label="Execution machine for new thread"');
  expect(html).not.toContain('aria-label="Manage worktrees"');
});

test("appendComposerDraftText separates non-empty drafts with a newline and avoids extra leading newlines", () => {
  expect(appendComposerDraftText("", "```sh\npnpm test\n```")).toBe("```sh\npnpm test\n```");
  expect(appendComposerDraftText("Check this failure:", "```sh\npnpm test\n```")).toBe(
    "Check this failure:\n```sh\npnpm test\n```",
  );
  expect(appendComposerDraftText("Line one\n", "Line two")).toBe("Line one\nLine two");
  expect(appendComposerDraftText("Existing", "")).toBe("Existing");
});

test("roder:composer-append event appends snippet to Lexical editor and persists draft", () => {
  const target = new EventTarget();
  const editor = createSkillPromptEditor();
  writeSkillPromptEditorText(editor, "Investigate this error:", []);

  let focused = false;
  const originalFocus = editor.focus.bind(editor);
  editor.focus = (...args) => {
    focused = true;
    return originalFocus(...args);
  };

  const dispose = registerComposerAppendListener(target, (incomingText) => {
    const current = readSkillPromptEditorText(editor);
    const next = appendComposerDraftText(current, incomingText);
    writeSkillPromptEditorText(editor, next, [], next.length);
    editor.focus();
  });

  target.dispatchEvent(
    new CustomEvent(RODER_COMPOSER_APPEND_EVENT, {
      detail: { text: "```sh\nexit 1\n```" },
    }),
  );

  expect(readSkillPromptEditorText(editor)).toBe("Investigate this error:\n```sh\nexit 1\n```");
  expect(focused).toBe(true);

  // Empty or malformed events are ignored without mutating content.
  target.dispatchEvent(new CustomEvent(RODER_COMPOSER_APPEND_EVENT, { detail: { text: "" } }));
  target.dispatchEvent(new CustomEvent(RODER_COMPOSER_APPEND_EVENT));
  expect(readSkillPromptEditorText(editor)).toBe("Investigate this error:\n```sh\nexit 1\n```");

  dispose();
  target.dispatchEvent(
    new CustomEvent(RODER_COMPOSER_APPEND_EVENT, {
      detail: { text: "ignored after dispose" },
    }),
  );
  expect(readSkillPromptEditorText(editor)).toBe("Investigate this error:\n```sh\nexit 1\n```");
});
