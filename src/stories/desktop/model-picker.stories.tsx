import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { UnifiedModelPicker } from "@/components/unified-model-picker";
import { resolveReasoningEffort } from "@/lib/roder-models";
import { effortName, harnessLabel } from "@/lib/unified-model-picker";
import { useRoderStore } from "@/stores/roder-store";
import { initialAgentBackends } from "@/stores/roder-store/types";
import type { AgentBackendId, AgentBackendsSnapshot, ModelSelectionMode, RoderModel } from "@/types/roder";

const efforts = ["low", "medium", "high", "xhigh"];

// Illustrative catalog for the story; not provider metadata.
const roderModels: RoderModel[] = [
  {
    id: "gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    modelProvider: "openai",
    reasoningEfforts: efforts,
    defaultReasoningEffort: "medium",
  },
  { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", modelProvider: "openai", reasoningEfforts: efforts },
  { id: "opus-5.5", name: "Opus 5.5", modelProvider: "anthropic", reasoningEfforts: [...efforts, "max"] },
  { id: "kimi-k2.5", name: "Kimi K2.5", modelProvider: "moonshot" },
];
const backendModels: Partial<Record<AgentBackendId, RoderModel[]>> = {
  "claude-code": [
    {
      id: "opus",
      name: "Opus 5.5",
      modelProvider: "claude-code",
      reasoningEfforts: efforts,
      defaultReasoningEffort: "high",
    },
    { id: "sonnet", name: "Sonnet 5", modelProvider: "claude-code", reasoningEfforts: ["low", "medium", "high"] },
    { id: "haiku", name: "Haiku 4.5", modelProvider: "claude-code" },
  ],
  codex: [
    { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", modelProvider: "codex", reasoningEfforts: ["none", ...efforts, "max"] },
    { id: "gpt-6-luna", name: "GPT-6 Luna", modelProvider: "codex", reasoningEfforts: ["low", "medium", "high"] },
  ],
};

function seedStore(): void {
  const agentBackends = { ...initialAgentBackends };
  for (const [id, models] of Object.entries(backendModels) as Array<[AgentBackendId, RoderModel[]]>) {
    agentBackends[id] = {
      ...agentBackends[id],
      state: "connected",
      connected: true,
      modelCount: models.length,
      models,
    };
  }
  useRoderStore.setState({
    activeBackend: "roder",
    agentBackends,
    models: roderModels,
    hiddenModelIds: [],
    providers: ["openai", "anthropic", "moonshot"].map((id) => ({
      id,
      name: id === "openai" ? "OpenAI" : id === "anthropic" ? "Anthropic" : "Moonshot",
      authType: "api_key",
      authenticated: true,
    })),
    // The story has no app-server; switching harness only updates the store.
    selectAgentBackend: async (backend) => {
      useRoderStore.setState({ activeBackend: backend });
      return { activeBackend: backend, backends: useRoderStore.getState().agentBackends } as AgentBackendsSnapshot;
    },
  });
}

function PickerExample({ busy = false }: { busy?: boolean }) {
  const activeBackend = useRoderStore((state) => state.activeBackend) ?? "roder";
  const models = activeBackend === "roder" ? roderModels : (backendModels[activeBackend] ?? []);
  const [selection, setSelection] = useState<ModelSelectionMode & { type: "manual" }>({
    type: "manual",
    provider: "openai",
    model: "gpt-6.2-sol",
    reasoning: "high",
  });
  const [fastMode, setFastMode] = useState(false);
  const model = models.find((candidate) => candidate.id === selection.model) ?? models[0];
  const effort = resolveReasoningEffort(model, selection.reasoning) ?? "medium";

  return (
    <div className="@container mx-auto flex h-[30rem] max-w-3xl flex-col justify-end gap-3 p-6">
      <div className="flex items-center justify-end rounded-2xl bg-card/95 p-2 ring-1 ring-border/70">
        <UnifiedModelPicker
          harnessLockedReason={busy ? "Switch harness when the current turn finishes" : undefined}
          models={models}
          routingOptions={[]}
          selectedModel={model?.id ?? ""}
          selectedModelProvider={model?.modelProvider ?? ""}
          selectedSelectionMode={selection}
          selectedReasoning={effort}
          fastMode={fastMode}
          onChange={(id, provider = "") => setSelection((current) => ({ ...current, model: id, provider }))}
          onAutoChange={() => undefined}
          onReasoningChange={(reasoning) => setSelection((current) => ({ ...current, reasoning }))}
          onFastModeChange={setFastMode}
        />
      </div>
      <output aria-label="Current selection" className="text-right text-sm text-muted-foreground">
        {harnessLabel(activeBackend)} / {model?.name} / {effortName(effort)} / {fastMode ? "Fast" : "Standard"}
      </output>
    </div>
  );
}

const meta = {
  title: "Desktop/Model picker",
  component: PickerExample,
  beforeEach: seedStore,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof PickerExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllHarnesses: Story = {};
export const DuringATurn: Story = { args: { busy: true } };
