import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Composer } from "@/components/composer";
import { MarkdownShellProvider } from "@/components/markdown-shell-block";
import { Transcript } from "@/components/transcript";
import { useComposerPreferencesStore } from "@/stores/composer-preferences-store";
import type { DesktopAttachment, ModelSelectionMode, QueuedPrompt, ReasoningEffort } from "@/types/roder";
import { messages, models, noop, noopAsync, storybookShellTarget, threads } from "./fixtures";

const meta = { title: "Desktop/Conversation" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const queuedFixture: QueuedPrompt[] = [
  {
    id: "queued-1",
    prompt:
      "i want a nicer animation when opening this with more seperation of the background so i can tell its open.\n\nwhen i hold shift the send buttons hould say queue so i know im about to queue or steer based on which way round the settings are",
    attachments: [
      { id: "shot-1", name: "picker.png", path: "/storybook/picker.png", type: "image/png", size: 48_000 },
      { id: "shot-2", name: "send.png", path: "/storybook/send.png", type: "image/png", size: 22_000 },
    ],
    createdAt: Date.now() - 60_000,
  },
  {
    id: "queued-2",
    prompt: "open up the queue in a storybook so we can iterate on the design together plz",
    attachments: [],
    createdAt: Date.now() - 20_000,
  },
];

function ComposerExample({
  busy = false,
  newThread = false,
  initialQueued = [],
}: {
  busy?: boolean;
  newThread?: boolean;
  initialQueued?: QueuedPrompt[];
}) {
  const [selection, setSelection] = useState<ModelSelectionMode & { type: "manual" }>({
    type: "manual",
    model: models[0].id,
    provider: models[0].modelProvider,
  });
  const [reasoning, setReasoning] = useState<ReasoningEffort>("medium");
  const [swarm, setSwarm] = useState(false);
  const [attachments, setAttachments] = useState<DesktopAttachment[]>(
    busy
      ? [{ id: "sample-file", name: "design.md", path: "/storybook/design.md", type: "text/markdown", size: 1024 }]
      : [],
  );
  const [queued, setQueued] = useState<QueuedPrompt[]>(initialQueued);
  const [working, setWorking] = useState(busy);
  const [sent, setSent] = useState("");
  const [fastMode, setFastMode] = useState(false);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Composer
        activeThreadId={newThread ? "" : threads[0].id}
        busy={working}
        commands={[]}
        models={models}
        routingOptions={[]}
        skills={[]}
        selectedModel={selection.model}
        selectedModelProvider={selection.provider}
        selectedSelectionMode={selection}
        agentSwarmMode={swarm}
        agentSwarmModeAvailable
        fastMode={fastMode}
        selectedReasoning={reasoning}
        attachments={attachments}
        queuedPrompts={queued}
        focusSignal={0}
        showScrollToBottom={false}
        onSelectedModelChange={(model, provider = models[0].modelProvider) =>
          setSelection({ type: "manual", model, provider })
        }
        onSelectedAutoModelChange={noop}
        onAgentSwarmModeChange={setSwarm}
        onFastModeChange={setFastMode}
        onSelectedReasoningChange={setReasoning}
        onScrollToBottom={noop}
        onAttachmentsChange={setAttachments}
        onQueuePrompt={(_threadId, prompt, files) => {
          const entry = { id: crypto.randomUUID(), prompt, attachments: files, createdAt: Date.now() };
          setQueued((previous) => [...previous, entry]);
          return entry;
        }}
        onRemoveQueuedPrompt={(_threadId, id) => setQueued((previous) => previous.filter((entry) => entry.id !== id))}
        onCommandSubmit={noopAsync}
        onSend={async (prompt) => setSent(prompt)}
        onSteer={async (prompt) => setSent(`Steered: ${prompt}`)}
        onStop={async () => setWorking(false)}
      />
      {sent && (
        <p className="mt-3 text-muted-foreground" role="status">
          Sent to the story fixture: {sent}
        </p>
      )}
    </div>
  );
}

export const NewThreadComposer: Story = { render: () => <ComposerExample newThread /> };
export const PromptComposer: Story = { render: () => <ComposerExample /> };
export const BusyComposer: Story = { render: () => <ComposerExample busy /> };

function BusySubmitToggle() {
  const action = useComposerPreferencesStore((state) => state.busySubmitAction);
  const setAction = useComposerPreferencesStore((state) => state.setBusySubmitAction);
  return (
    <div className="mx-auto mb-3 flex w-full max-w-3xl items-center gap-2 text-sm text-muted-foreground">
      <span>Settings: send while running</span>
      {(["queue", "steer"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={action === value}
          className="h-7 rounded-md px-2.5 font-medium capitalize hover:bg-accent/60 aria-pressed:bg-accent aria-pressed:text-foreground"
          onClick={() => setAction(value)}
        >
          {value}
        </button>
      ))}
      <span className="ml-auto">Type a message, then hold Shift to flip the send button</span>
    </div>
  );
}

export const QueuedMessages: Story = {
  render: () => (
    <>
      <BusySubmitToggle />
      <ComposerExample busy initialQueued={queuedFixture} />
    </>
  ),
};

export const ThreadTranscript: Story = {
  render: () => (
    <div className="mx-auto h-[32rem] max-w-4xl overflow-hidden rounded-xl border border-border">
      <MarkdownShellProvider target={storybookShellTarget}>
        <Transcript messages={messages} followSignal={0} scrollStateKey="storybook-transcript" />
      </MarkdownShellProvider>
    </div>
  ),
};

export const WaitingForReply: Story = {
  render: () => (
    <div className="mx-auto h-72 max-w-4xl overflow-hidden rounded-xl border border-border">
      <Transcript
        messages={messages.slice(0, 2)}
        activeTurnId="sample-turn"
        showWorkingIndicator
        followSignal={0}
        scrollStateKey="storybook-waiting"
      />
    </div>
  ),
};
