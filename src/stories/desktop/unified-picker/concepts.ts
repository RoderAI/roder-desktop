export const concepts = {
  sidecar: {
    number: "01",
    title: "Sidecar",
    description: "Filter by harness, drag to set thinking effort, and toggle Fast mode in the sidecar.",
  },
  dock: {
    number: "02",
    title: "Effort dock",
    description: "Keep a searchable model list above an always-visible effort bar.",
  },
  steps: {
    number: "03",
    title: "Guided steps",
    description: "Walk through harness, model, and effort; apply all three together.",
  },
  inline: {
    number: "04",
    title: "Inline expansion",
    description: "Expand the selected model row to reveal its effort controls.",
  },
  tabs: {
    number: "05",
    title: "Harness tabs",
    description: "Browse one harness at a time and set effort on a labeled scale.",
  },
  detail: {
    number: "06",
    title: "Model inspector",
    description: "Pick from a catalog, then compare effort descriptions in a detail pane.",
  },
  presets: {
    number: "07",
    title: "Quick presets",
    description: "Start from a one-click configuration or switch to custom controls.",
  },
  command: {
    number: "08",
    title: "Command palette",
    description: "Search complete combinations and choose one with the keyboard.",
  },
  accordion: {
    number: "09",
    title: "Harness accordion",
    description: "Expand the harness you want and set effort in a dedicated row.",
  },
  matrix: {
    number: "10",
    title: "Effort matrix",
    description: "Cross a model row with an effort column to select both at once.",
  },
} as const;

export type PickerConcept = keyof typeof concepts;
export const conceptIds = Object.keys(concepts) as PickerConcept[];
