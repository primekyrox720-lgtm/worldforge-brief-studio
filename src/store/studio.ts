import { create } from "zustand";
import type { AssetHistoryEntry, AssetItem, ProjectBlueprint, SceneInstance, WorldBuildPlan, WorldBuildStepId, WorldStepStatus } from "@/engine-bridge/EngineTypes";
import { emptyPlan } from "@/engine-bridge/blueprint";
import { saveProject, type LocalProject } from "@/lib/studio/local-projects";

export type TabId = string; // category id | "agents" | "build"

interface StudioState {
  projectId: string | null;
  instances: SceneInstance[];
  saveStatus: "saved" | "saving" | "error" | "idle";
  restore: (project: LocalProject) => void;
  addAsset: (asset: AssetItem) => void;
  setInstances: (instances: SceneInstance[]) => void;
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
  projectId: null,
  instances: [],
  saveStatus: "idle",
  restore: (p) => set({ projectId: p.id, blueprint: p.blueprint, plan: p.plan, instances: p.instances, tab: p.blueprint.categories[0]?.id ?? "", selected: {}, saveStatus: "saved" }),
  addAsset: (asset) => set(s => s.blueprint ? {blueprint: {...s.blueprint, categories:s.blueprint.categories.map(c => c.id===asset.categoryId ? {...c,assets:[...c.assets,asset]} : c)}} : {}),
  setInstances: (instances) => set({instances}),
  blueprint: null,
  plan: emptyPlan(),
  tab: "",
  selected: {},
  setBlueprint: (bp) => set({ blueprint: bp, projectId: bp ? crypto.randomUUID() : null, instances: [], plan: emptyPlan(), tab: bp?.categories[0]?.id ?? "", selected: {}, saveStatus: "idle" }),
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

export function projectSnapshot(): LocalProject | null {
  const s=useStudio.getState();
  return s.blueprint && s.projectId ? {id:s.projectId,blueprint:s.blueprint,plan:s.plan,instances:s.instances,updatedAt:new Date().toISOString()} : null;
}
let saveChain: Promise<void> = Promise.resolve();
export function saveCurrentProject() {
  const p=projectSnapshot(); if(!p)return Promise.resolve();
  useStudio.setState({saveStatus:"saving"});
  const next=saveChain.catch(()=>undefined).then(()=>saveProject(p)).then(()=>{if(useStudio.getState().projectId===p.id)useStudio.setState({saveStatus:"saved"});}).catch(e=>{useStudio.setState({saveStatus:"error"});throw e;});
  saveChain=next;return next;
}
export function startAutosave(onError:(e:unknown)=>void) {
  let timer:ReturnType<typeof setTimeout>|undefined;
  const unsubscribe=useStudio.subscribe((s,old)=>{
    if(s.blueprint!==old.blueprint||s.instances!==old.instances||s.plan!==old.plan){
      if(timer)clearTimeout(timer);
      // Snapshot immediately: changing projects never discards the old pending save.
      const p=projectSnapshot(); if(p){timer=setTimeout(()=>{saveChain=saveChain.catch(()=>undefined).then(()=>saveProject(p)).then(()=>{if(useStudio.getState().projectId===p.id)useStudio.setState({saveStatus:"saved"});}).catch(e=>{useStudio.setState({saveStatus:"error"});onError(e);});},700);useStudio.setState({saveStatus:"saving"});}
    }
  });
  const leave=()=>{void saveCurrentProject().catch(onError);};
  window.addEventListener("pagehide",leave);return ()=>{unsubscribe();if(timer)clearTimeout(timer);window.removeEventListener("pagehide",leave);};
}
