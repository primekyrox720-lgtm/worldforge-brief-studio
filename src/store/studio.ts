import { create } from "zustand";
import type { AssetHistoryEntry, AssetItem, ProjectBlueprint, WorldBuildPlan, WorldBuildStepId, WorldStepStatus } from "@/engine-bridge/EngineTypes";
import { emptyPlan } from "@/engine-bridge/blueprint";

export type TabId = string; // category id | "agents" | "build"

interface StudioState {
  blueprint: ProjectBlueprint | null;
  plan: WorldBuildPlan;
  tab: TabId;
  selected: Record<string, string>;
  setBlueprint: (bp: ProjectBlueprint | null) => void;
  setTab: (t: TabId) => void;
  select: (categoryId: string, assetId: string) => void;
  updateAsset: (id: string, fn: (a: AssetItem) => AssetItem) => void;
  log: (id: string, entry: Omit<AssetHistoryEntry, "at">) => void;
  setStep: (id: WorldBuildStepId, status: WorldStepStatus, log?: string[]) => void;
  resetPlan: () => void;
}

export const useStudio = create<StudioState>((set) => ({
  blueprint: null,
  plan: emptyPlan(),
  tab: "",
  selected: {},
  setBlueprint: (bp) => set({ blueprint: bp, plan: emptyPlan(), tab: bp?.categories[0]?.id ?? "", selected: {} }),
  setTab: (tab) => set({ tab }),
  select: (c, a) => set((s) => ({ selected: { ...s.selected, [c]: a } })),
  updateAsset: (id, fn) =>
    set((s) =>
      s.blueprint
        ? { blueprint: { ...s.blueprint, categories: s.blueprint.categories.map((c) => ({ ...c, assets: c.assets.map((a) => (a.id === id ? fn(a) : a)) })) } }
        : {},
    ),
  log: (id, entry) =>
    set((s) =>
      s.blueprint
        ? {
            blueprint: {
              ...s.blueprint,
              categories: s.blueprint.categories.map((c) => ({
                ...c,
                assets: c.assets.map((a) => (a.id === id ? { ...a, history: [{ ...entry, at: new Date().toISOString() }, ...a.history] } : a)),
              })),
            },
          }
        : {},
    ),
  setStep: (id, status, log) =>
    set((s) => ({ plan: { steps: s.plan.steps.map((st) => (st.id === id ? { ...st, status, log: log ?? st.log } : st)) } })),
  resetPlan: () => set({ plan: emptyPlan() }),
}));

export const allAssets = (bp: ProjectBlueprint | null) => bp?.categories.flatMap((c) => c.assets) ?? [];
