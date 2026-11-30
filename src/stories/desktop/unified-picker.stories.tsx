import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowUp, Command, GitBranch, Mic, Monitor, Plus } from "lucide-react";
import { useState } from "react";
import { conceptIds, concepts, type PickerConcept } from "./unified-picker/concepts";
import { efforts, harnesses } from "./unified-picker/fixture";
import { UnifiedPicker, usePickerSelection } from "./unified-picker/picker";
import "./unified-picker/picker.css";

function PickerStage({ concept, startOpen }: { concept: PickerConcept; startOpen: boolean }) {
  const controls = usePickerSelection();
  const { selection } = controls;
  return (
    <>
      <div className="up-stage">
        <header className="up-stage-header">
          <Command size={15} aria-hidden="true" />
          New thread
          <span>Composer preview</span>
        </header>
        <div className="up-composer">
          <textarea aria-label="Draft message" placeholder="What would you like to work on?" rows={2} />
          <div className="up-composer-bar">
            <div className="up-context" aria-hidden="true">
              <Plus size={17} />
              <span>
                <Monitor size={14} /> Local machine
              </span>
              <span>
                <GitBranch size={14} /> New worktree
              </span>
            </div>
            <UnifiedPicker key={`${concept}-${startOpen}`} {...controls} concept={concept} startOpen={startOpen} />
            <Mic className="up-mic" size={16} aria-hidden="true" />
            <span className="up-send" aria-hidden="true">
              <ArrowUp size={17} />
            </span>
          </div>
        </div>
      </div>
      <div className="up-status">
        <output aria-label="Current configuration">
          <span>Current selection</span>
          <strong>{harnesses[selection.model.harness].label}</strong>
          <strong>{selection.model.name}</strong>
          <strong>{efforts[selection.effort].label}</strong>
          {concept === "sidecar" && <strong>{selection.fastMode ? "Fast mode on" : "Standard speed"}</strong>}
        </output>
        <span>Mock catalog · No backend changes</span>
      </div>
    </>
  );
}

function PickerLab({ concept, startOpen }: { concept: PickerConcept | "comparison"; startOpen: boolean }) {
  const [preview, setPreview] = useState<PickerConcept>("sidecar");
  const compare = concept === "comparison";
  const active = compare ? preview : concept;
  const detail = concepts[active];

  return (
    <main className="up-lab">
      <header className="up-page-heading">
        <p className="up-kicker">
          Composer lab <span>{compare ? "/ Exploration" : `/ ${detail.number}`}</span>
        </p>
        <h1>{compare ? "One picker, three choices" : detail.title}</h1>
        <p>
          {compare ? "Ten ways to choose a harness, model, and thinking effort from the composer." : detail.description}
        </p>
      </header>
      <div className={compare ? "up-compare" : undefined}>
        {compare && (
          <nav aria-label="Picker concepts" className="up-concepts">
            <p>10 concepts</p>
            {conceptIds.map((id) => (
              <button key={id} type="button" aria-pressed={id === preview} onClick={() => setPreview(id)}>
                <span>{concepts[id].number}</span> {concepts[id].title}
              </button>
            ))}
          </nav>
        )}
        <div className="up-preview">
          {compare && (
            <header className="up-preview-heading">
              <h2>{detail.title}</h2>
              <p>{detail.description}</p>
            </header>
          )}
          <PickerStage concept={active} startOpen={startOpen} />
        </div>
      </div>
    </main>
  );
}

const meta = {
  title: "Desktop/Unified Picker",
  component: PickerLab,
  parameters: { layout: "fullscreen" },
  globals: { theme: "dark" },
  args: { concept: "comparison", startOpen: true },
  argTypes: { concept: { control: false } },
} satisfies Meta<typeof PickerLab>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CompareAll: Story = { name: "Compare all 10" };

export const Sidecar: Story = { name: "01 Sidecar", args: { concept: "sidecar" } };
export const EffortDock: Story = { name: "02 Effort dock", args: { concept: "dock" } };
export const GuidedSteps: Story = { name: "03 Guided steps", args: { concept: "steps" } };
export const InlineExpansion: Story = { name: "04 Inline expansion", args: { concept: "inline" } };
export const HarnessTabs: Story = { name: "05 Harness tabs", args: { concept: "tabs" } };
export const ModelInspector: Story = { name: "06 Model inspector", args: { concept: "detail" } };
export const QuickPresets: Story = { name: "07 Quick presets", args: { concept: "presets" } };
export const CommandPalette: Story = { name: "08 Command palette", args: { concept: "command" } };
export const HarnessAccordion: Story = { name: "09 Harness accordion", args: { concept: "accordion" } };
export const EffortMatrix: Story = { name: "10 Effort matrix", args: { concept: "matrix" } };
