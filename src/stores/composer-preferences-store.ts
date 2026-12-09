import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { BusySubmitAction } from "@/lib/busy-submit";

export const useComposerPreferencesStore = create<{
  busySubmitAction: BusySubmitAction;
  setBusySubmitAction: (action: BusySubmitAction) => void;
}>()(
  persist(
    (set) => ({ busySubmitAction: "queue", setBusySubmitAction: (busySubmitAction) => set({ busySubmitAction }) }),
    { name: "roder-desktop-composer-preferences" },
  ),
);
