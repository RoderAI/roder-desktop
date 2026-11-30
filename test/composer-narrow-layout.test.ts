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
    models: [
      {
        id: "claude-opus-4-6",
        name: "Claude Opus 4.6 Extended Thinking",
        modelProvider: "anthropic",
        supportedReasoningEfforts: ["low", "medium", "high", "xhigh"],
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

test("ComposerBottomBar folds Backend, Fork, and Reasoning controls below @[420px] and truncates model triggers", () => {
  const html = renderToStaticMarkup(React.createElement(ComposerBottomBar, baseBottomBarProps()));

  // Compact options popover trigger is visible below @[600px] to surface folded controls.
  expect(html).toContain('aria-label="Workspace and execution options"');

  // Inline backend and fork controls hide below @[420px] via container queries.
  const backendMatch = html.match(/data-composer-inline-backend="" class="([^"]+)"/);
  expect(backendMatch?.[1]).toContain("hidden");
  expect(backendMatch?.[1]).toContain("@[420px]:flex");

  const forkMatch = html.match(
    /data-composer-inline-fork=""[^>]*class="([^"]+)"|class="([^"]+)"[^>]*data-composer-inline-fork=""/,
  );
  const forkClasses = forkMatch?.[1] ?? forkMatch?.[2] ?? "";
  expect(forkClasses).toContain("hidden");
  expect(forkClasses).toContain("@[420px]:inline-flex");

  // ModelPicker wrapper truncates triggers and hides the secondary reasoning trigger below @[420px].
  const modelPickerMatch = html.match(/data-composer-model-picker="" class="([^"]+)"/);
  expect(modelPickerMatch?.[1]).toContain("min-w-0");
  expect(modelPickerMatch?.[1]).toContain("truncate");
  expect(modelPickerMatch?.[1]).toContain("[&amp;&gt;div&gt;button:nth-of-type(2)]:hidden");
  expect(modelPickerMatch?.[1]).toContain("@[420px]:[&amp;&gt;div&gt;button:nth-of-type(2)]:inline-flex");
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
