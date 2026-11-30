import type { AssetKind } from "./EngineTypes";

export type SpecialistId = "eyes" | "npc_brain" | "vehicle_chassis" | "pbr_shaders" | "lighting" | "streaming";

export interface Specialist {
  id: SpecialistId;
  name: string;
  short: string;
  focus: string;
  kinds: AssetKind[];
  quickActions: string[];
}

export const SPECIALISTS: Specialist[] = [
  { id: "eyes", name: "Agent Yeux & Expressions Faciales", short: "Yeux", focus: "micro-détails du regard, morph targets, clignements, iris, émotions", kinds: ["character"], quickActions: ["Ajoute des clignements naturels", "Iris plus détaillés", "Expressions de peur et colère"] },
  { id: "npc_brain", name: "Agent Cerveau & Comportement PNJ", short: "Cerveau PNJ", focus: "arbres de comportement, perception sensorielle, patrouilles, réactions aux tirs/voitures, dialogue dynamique", kinds: ["character"], quickActions: ["Patrouille réaliste", "Réaction aux tirs", "Fuite face aux voitures"] },
  { id: "vehicle_chassis", name: "Agent Châssis & Physique Véhicules", short: "Châssis", focus: "tuning suspension, drift, distribution du poids, sons moteurs, déformation carrosserie", kinds: ["vehicle"], quickActions: ["Réglage drift", "Suspension sport", "Plus lourd et stable"] },
  { id: "pbr_shaders", name: "Agent Textures PBR & Shaders", short: "PBR", focus: "micro-rugosité, humidité de l'asphalte, flaques avec reflets SSR, traces d'usure", kinds: ["ground", "building", "vehicle", "prop", "nature"], quickActions: ["Asphalte mouillé + flaques", "Traces d'usure", "Micro-rugosité réaliste"] },
  { id: "lighting", name: "Agent Éclairage & Ambiance Cinématique", short: "Éclairage", focus: "brouillard volumétrique, cycle jour/nuit, skybox HDRi, étalonnage couleur", kinds: ["ground", "building", "nature", "prop", "vehicle", "character"], quickActions: ["Ambiance nuit pluvieuse", "Golden hour", "Étalonnage cinéma"] },
  { id: "streaming", name: "Agent World Streaming & Optimisation Mobile", short: "Mobile 60 FPS", focus: "LOD automatiques, occlusion culling, réduction des draw calls pour 60 FPS sur smartphone", kinds: ["ground", "building", "nature", "prop", "vehicle", "character"], quickActions: ["Passe de micro-polissage mobile", "Réduire la densité", "LOD agressifs"] },
];

export const specialistsFor = (kind: AssetKind) => SPECIALISTS.filter((s) => s.kinds.includes(kind));
