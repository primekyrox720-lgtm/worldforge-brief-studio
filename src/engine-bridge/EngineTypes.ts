/**
 * Paz_26 ↔ IZ-G_Engine contract.
 * The UI only talks to the engine through these types and the IzGEngineAdapter interface.
 */

export type AssetKind = "character" | "vehicle" | "ground" | "building" | "nature" | "prop";

export type AssetStatus = "draft" | "correction_requested" | "validated";

export type AnimationClipName = "Idle" | "Walk" | "Run" | "Jump" | "Drive";

export const ALL_ANIMATIONS: AnimationClipName[] = ["Idle", "Walk", "Run", "Jump", "Drive"];

export interface CharacterParams {
  role: "player" | "npc";
  realisticRig: boolean;
  animations: AnimationClipName[];
}

export interface VehicleParams {
  /** kg */
  mass: number;
  /** km/h */
  maxSpeed: number;
  /** metres */
  suspensionHeight: number;
  /** 0..1 */
  grip: number;
}

export interface SurfaceParams {
  /** PBR roughness 0..1 */
  roughness: number;
  /** 0..1 */
  reflectivity: number;
  /** 0..1 */
  friction: number;
  /** metres */
  tileSize: number;
  /** 0..1 */
  wetness: number;
}

export interface PlacementParams {
  scale: number;
  collisions: boolean;
  /** 0..1 — instances per world cell */
  density: number;
}

/** Proportion multipliers applied to the inspected mesh (1 = default). */
export interface ShapeParams {
  length: number;
  width: number;
  height: number;
}

export interface AssetParams {
  color: string;
  secondaryColor: string;
  shape: ShapeParams;
  character?: CharacterParams;
  vehicle?: VehicleParams;
  surface?: SurfaceParams;
  placement?: PlacementParams;
}

export interface AssetHistoryEntry {
  at: string;
  kind: "generate" | "correction" | "import" | "validate" | "unlock";
  request: string;
  summary: string;
}

export interface AssetItem {
  id: string;
  categoryId: string;
  name: string;
  kind: AssetKind;
  prompt: string;
  status: AssetStatus;
  params: AssetParams;
  /** Object URL (local import) or remote URL of a .glb/.gltf; null = procedural demo mesh */
  glbUrl: string | null;
  fileName: string | null;
  history: AssetHistoryEntry[];
  source?: { origin: "import" | "modeling" | "photo" | "catalog"; license?: string; url?: string };
  previousParams?: AssetParams;
}

export interface SceneInstance {
  id: string;
  assetId: string;
  name: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  physics: { mode: "fixed" | "dynamic" | "none"; mass: number; friction: number; restitution: number };
}

export interface AssetTabCategory {
  id: string;
  name: string;
  kind: AssetKind;
  assets: AssetItem[];
}

export interface ProjectBlueprint {
  name: string;
  brief: string;
  createdAt: string;
  categories: AssetTabCategory[];
}

export interface ValidatedAssetItem {
  id: string;
  name: string;
  category: string;
  kind: AssetKind;
  glbUrl: string | null;
  fileName: string | null;
  pbr: { color: string; secondaryColor: string; roughness?: number; reflectivity?: number; wetness?: number; tileSize?: number };
  physics: { mass?: number; maxSpeed?: number; suspensionHeight?: number; grip?: number; friction?: number; collisions?: boolean };
  placement?: PlacementParams;
  shape: ShapeParams;
  character?: CharacterParams;
}

export type WorldBuildStepId = 1 | 2 | 3 | 4;

export type WorldStepStatus = "pending" | "running" | "done" | "blocked";

export interface WorldBuildStep {
  id: WorldBuildStepId;
  title: string;
  description: string;
  kinds: AssetKind[];
  status: WorldStepStatus;
  log: string[];
}

export interface WorldBuildPlan {
  steps: WorldBuildStep[];
}

export interface PlaytestInput {
  forward: number; // -1..1
  turn: number; // -1..1
  jump: boolean;
  boost: boolean;
}

export interface ProjectManifest {
  format: "paz26.manifest";
  version: 1;
  exportedAt: string;
  project: { name: string; brief: string };
  validatedAssets: ValidatedAssetItem[];
  buildPlan: WorldBuildPlan;
}
