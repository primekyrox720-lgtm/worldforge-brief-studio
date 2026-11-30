import type {
  AssetItem,
  AssetKind,
  AssetParams,
  AssetTabCategory,
  ProjectBlueprint,
  ProjectManifest,
  ValidatedAssetItem,
  WorldBuildPlan,
  WorldBuildStepId,
} from "./EngineTypes";

let counter = 0;
export const uid = (p: string) => `${p}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

const PALETTE: Record<AssetKind, [string, string]> = {
  character: ["#3b6fd8", "#e2b48c"],
  vehicle: ["#c8102e", "#1a1a1a"],
  ground: ["#2b2d31", "#d8c25a"],
  building: ["#b9a58c", "#5a6470"],
  nature: ["#3f7a3a", "#5b3a24"],
  prop: ["#6b7280", "#f59e0b"],
};

export function defaultParams(kind: AssetKind, hint = ""): AssetParams {
  const [color, secondaryColor] = PALETTE[kind];
  const base: AssetParams = { color, secondaryColor, shape: { length: 1, width: 1, height: 1 } };
  const h = hint.toLowerCase();
  switch (kind) {
    case "character":
      return {
        ...base,
        color: /police|agent|flic/.test(h) ? "#1e2a4a" : /civil/.test(h) ? "#7a8b5c" : color,
        character: {
          role: /joueur|player|héros|hero/.test(h) ? "player" : "npc",
          realisticRig: true,
          animations: ["Idle", "Walk", "Run", "Jump", "Drive"],
        },
      };
    case "vehicle":
      return {
        ...base,
        color: /police/.test(h) ? "#f2f2f2" : color,
        secondaryColor: /police/.test(h) ? "#0b1d4f" : secondaryColor,
        vehicle: { mass: 1450, maxSpeed: /sport|joueur/.test(h) ? 280 : 210, suspensionHeight: 0.18, grip: 0.82 },
      };
    case "ground":
      return {
        ...base,
        color: /herbe|grass/.test(h) ? "#4a6b2f" : /trottoir|sidewalk/.test(h) ? "#8a8a86" : color,
        surface: { roughness: /humide|wet/.test(h) ? 0.25 : 0.7, reflectivity: /humide|wet/.test(h) ? 0.7 : 0.2, friction: 0.9, tileSize: 4, wetness: /humide|wet/.test(h) ? 0.8 : 0.1 },
      };
    case "building":
      return { ...base, placement: { scale: 1, collisions: true, density: 0.5 } };
    case "nature":
      return { ...base, placement: { scale: 1, collisions: true, density: 0.7 } };
    case "prop":
      return { ...base, placement: { scale: 1, collisions: false, density: 0.3 } };
  }
}

export function makeAsset(categoryId: string, kind: AssetKind, name: string, prompt: string): AssetItem {
  return {
    id: uid("asset"),
    categoryId,
    name,
    kind,
    prompt,
    status: "draft",
    params: defaultParams(kind, `${name} ${prompt}`),
    glbUrl: null,
    fileName: null,
    history: [],
  };
}

export interface CategorySeed {
  name: string;
  kind: AssetKind;
  assets: { name: string; prompt: string }[];
}

export function buildBlueprint(name: string, brief: string, seeds: CategorySeed[]): ProjectBlueprint {
  return {
    name,
    brief,
    createdAt: new Date().toISOString(),
    categories: seeds.map((s): AssetTabCategory => {
      const id = uid("cat");
      return { id, name: s.name, kind: s.kind, assets: s.assets.map((a) => makeAsset(id, s.kind, a.name, a.prompt)) };
    }),
  };
}

/** Offline keyword parser, used when the AI analysis is unavailable. */
export function parseBriefLocally(brief: string): CategorySeed[] {
  const b = brief.toLowerCase();
  const seeds: CategorySeed[] = [];
  const has = (re: RegExp) => re.test(b);
  if (has(/héros|hero|joueur|pnj|npc|personnage|police|civil|zombie|soldat/))
    seeds.push({
      name: "Joueur & PNJ",
      kind: "character",
      assets: [
        { name: "Héros (Joueur)", prompt: "Héros principal, tenue urbaine, rig humain réaliste" },
        ...(has(/police|policier|flic|agent/) ? [{ name: "Agent PNJ", prompt: "Policier en uniforme bleu marine, gilet tactique" }] : []),
        { name: "Civil PNJ", prompt: "Passant civil, vêtements décontractés" },
      ],
    });
  if (has(/voiture|véhicule|vehicule|car|moto|camion/))
    seeds.push({
      name: "Véhicules",
      kind: "vehicle",
      assets: [
        { name: "Voiture Joueur", prompt: "Coupé sportif rouge, jantes noires, carrosserie basse" },
        ...(has(/police/) ? [{ name: "Voiture Police", prompt: "Berline de police blanche et bleue avec gyrophares" }] : []),
      ],
    });
  if (has(/route|rue|asphalte|sol|trottoir|ville|urbain/))
    seeds.push({
      name: "Sols & Asphalte",
      kind: "ground",
      assets: [
        { name: "Asphalte", prompt: has(/humide|pluie|wet/) ? "Asphalte humide sombre avec reflets" : "Asphalte urbain usé" },
        { name: "Trottoir", prompt: "Dalles de trottoir en béton gris" },
      ],
    });
  if (has(/maison|bâtiment|batiment|immeuble|ville|urbain/))
    seeds.push({
      name: "Maisons & Bâtiments",
      kind: "building",
      assets: [
        { name: "Maison résidentielle", prompt: "Maison de banlieue à deux étages" },
        { name: "Immeuble urbain", prompt: "Immeuble de 6 étages en brique" },
      ],
    });
  if (has(/forêt|foret|arbre|nature|parc|montagne/))
    seeds.push({
      name: "Forêt & Nature",
      kind: "nature",
      assets: [
        { name: "Pin", prompt: "Pin conifère haut" },
        { name: "Chêne", prompt: "Chêne feuillu large" },
      ],
    });
  if (has(/arme|pistolet|fusil|weapon|gun/))
    seeds.push({ name: "Armes", kind: "prop", assets: [{ name: "Pistolet", prompt: "Pistolet semi-automatique noir" }] });
  if (has(/météo|meteo|pluie|orage|neige|brouillard/))
    seeds.push({ name: "Météo", kind: "prop", assets: [{ name: "Système de pluie", prompt: "Pluie fine nocturne avec brume" }] });
  if (seeds.length === 0)
    seeds.push(
      { name: "Joueur & PNJ", kind: "character", assets: [{ name: "Héros (Joueur)", prompt: "Héros principal" }] },
      { name: "Sols & Asphalte", kind: "ground", assets: [{ name: "Sol principal", prompt: "Sol de base" }] },
    );
  return seeds;
}

export const GTA_EXAMPLE_BRIEF =
  "Un jeu d'action urbain en monde ouvert avec un héros, des policiers PNJ, des civils, des voitures de sport, des voitures de police, des maisons, des immeubles, des routes en asphalte humide, une forêt en périphérie, des armes et une météo pluvieuse dynamique.";

export const GTA_EXAMPLE_SEEDS: CategorySeed[] = parseBriefLocally(GTA_EXAMPLE_BRIEF);

export function emptyPlan(): WorldBuildPlan {
  const step = (id: WorldBuildStepId, title: string, description: string, kinds: AssetKind[]) => ({ id, title, description, kinds, status: "pending" as const, log: [] });
  return {
    steps: [
      step(1, "Sols, Rues & Asphalte", "Génération de la grille et des collisions au sol.", ["ground"]),
      step(2, "Maisons, Bâtiments & Forêt", "Placement environnemental.", ["building", "nature", "prop"]),
      step(3, "Véhicules & Physique de conduite", "Spawn des véhicules et contrôleurs de conduite.", ["vehicle"]),
      step(4, "Joueur, Animations & PNJ", "Rig, animations, joueur et PNJ.", ["character"]),
    ],
  };
}

export function toValidated(bp: ProjectBlueprint): ValidatedAssetItem[] {
  return bp.categories.flatMap((c) =>
    c.assets
      .filter((a) => a.status === "validated")
      .map((a): ValidatedAssetItem => {
        const p = a.params;
        const item: ValidatedAssetItem = {
          id: a.id,
          name: a.name,
          category: c.name,
          kind: a.kind,
          glbUrl: a.glbUrl,
          fileName: a.fileName,
          pbr: { color: p.color, secondaryColor: p.secondaryColor, ...(p.surface ? { roughness: p.surface.roughness, reflectivity: p.surface.reflectivity, wetness: p.surface.wetness, tileSize: p.surface.tileSize } : {}) },
          physics: {
            ...(p.vehicle ?? {}),
            ...(p.surface ? { friction: p.surface.friction } : {}),
            ...(p.placement ? { collisions: p.placement.collisions } : {}),
          },
          shape: p.shape,
        };
        if (p.placement) item.placement = p.placement;
        if (p.character) item.character = p.character;
        return item;
      }),
  );
}

export function buildManifest(bp: ProjectBlueprint, plan: WorldBuildPlan): ProjectManifest {
  return {
    format: "paz26.manifest",
    version: 1,
    exportedAt: new Date().toISOString(),
    project: { name: bp.name, brief: bp.brief },
    validatedAssets: toValidated(bp),
    buildPlan: plan,
  };
}

/** Numeric keys the AI correction loop may change, with clamps. */
export const TUNABLE: Record<string, [number, number]> = {
  "shape.length": [0.4, 2],
  "shape.width": [0.4, 2],
  "shape.height": [0.4, 2],
  "vehicle.mass": [300, 6000],
  "vehicle.maxSpeed": [40, 420],
  "vehicle.suspensionHeight": [0.05, 0.6],
  "vehicle.grip": [0, 1],
  "surface.roughness": [0, 1],
  "surface.reflectivity": [0, 1],
  "surface.friction": [0, 1],
  "surface.tileSize": [0.5, 20],
  "surface.wetness": [0, 1],
  "placement.scale": [0.2, 5],
  "placement.density": [0, 1],
};

export interface ParamChange {
  key: string;
  value: number;
}

export function applyChanges(params: AssetParams, color: string | null, secondary: string | null, changes: ParamChange[]): AssetParams {
  const next: AssetParams = structuredClone(params);
  const hex = /^#[0-9a-fA-F]{6}$/;
  if (color && hex.test(color)) next.color = color;
  if (secondary && hex.test(secondary)) next.secondaryColor = secondary;
  for (const c of changes) {
    const range = TUNABLE[c.key];
    if (!range || !Number.isFinite(c.value)) continue;
    const [group, field] = c.key.split(".") as [keyof AssetParams, string];
    const target = next[group] as unknown as Record<string, number> | undefined;
    if (!target || typeof target !== "object" || !(field in target)) continue;
    target[field] = Math.min(range[1], Math.max(range[0], c.value));
  }
  return next;
}
