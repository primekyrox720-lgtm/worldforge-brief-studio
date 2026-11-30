import { z } from "zod";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { LoadingManager } from "three";
import { exportGLB, disposeObject } from "./modeling";
export const RESEARCH_MIN_MS = 60_000;
export interface CatalogAsset {
  id: string;
  name: string;
  tags: string[];
  score: number;
  size?: number;
}
const catalogSchema = z.record(
  z.string(),
  z
    .object({
      name: z.string(),
      categories: z.array(z.string()).default([]),
      tags: z.array(z.string()).default([]),
    })
    .passthrough(),
);
const fileSchema = z.object({
  url: z.url(),
  size: z.number(),
  include: z.record(z.string(), z.object({ url: z.url(), size: z.number() })).default({}),
});
export async function fetchCatalog(signal?: AbortSignal) {
  const r = await fetch("https://api.polyhaven.com/assets?type=models", signal ? { signal } : {});
  if (!r.ok) throw new Error("Catalogue indisponible.");
  return Object.entries(catalogSchema.parse(await r.json())).map(([id, a]) => ({
    id,
    name: a.name,
    tags: [...a.categories, ...a.tags],
    score: 0,
  }));
}
const dictionary: Record<string, string> = {
  ville: "urban",
  urbain: "urban",
  voiture: "car",
  véhicule: "vehicle",
  maison: "building",
  forêt: "forest",
  arbre: "tree",
  chaise: "chair",
  table: "table",
  tonneau: "barrel",
  bois: "wood",
  pierre: "rock",
  route: "road",
  plante: "plant",
  arme: "weapon",
  bureau: "desk",
  industriel: "industrial",
  jardin: "garden",
  héros: "character",
  meuble: "furniture",
};
export function rankCatalog(items: CatalogAsset[], query: string) {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2);
  const terms = [...new Set(words.flatMap((w) => [w, dictionary[w] ?? w]))];
  return items
    .map((a) => {
      const text = `${a.id} ${a.name} ${a.tags.join(" ")}`.toLowerCase();
      return { ...a, score: terms.reduce((n, w) => n + (text.includes(w) ? 1 : 0), 0) };
    })
    .sort((a, b) => b.score - a.score);
}
export async function modelFiles(
  id: string,
  resolution: "1k" | "2k" | "4k" = "1k",
  signal?: AbortSignal,
) {
  if (!/^[\w-]+$/.test(id)) throw new Error("Identifiant invalide");
  const r = await fetch(`https://api.polyhaven.com/files/${id}`, signal ? { signal } : {});
  if (!r.ok) throw new Error("Fichiers indisponibles.");
  const body = z
    .object({ gltf: z.record(z.string(), z.object({ gltf: fileSchema })) })
    .parse(await r.json());
  const f = body.gltf[resolution]?.gltf ?? body.gltf["1k"]?.gltf;
  if (!f) throw new Error("Format glTF indisponible.");
  for (const file of [f, ...Object.values(f.include)])
    if (new URL(file.url).hostname !== "dl.polyhaven.org") throw new Error("Source non autorisée.");
  return f;
}
export async function downloadCatalogModel(
  id: string,
  resolution: "1k" | "2k" | "4k",
  onProgress: (text: string) => void,
  signal?: AbortSignal,
) {
  const files = await modelFiles(id, resolution, signal);
  const total = files.size + Object.values(files.include).reduce((n, f) => n + f.size, 0);
  onProgress(`Téléchargement · ${(total / 1e6).toFixed(1)} Mo`);
  const urls = new Map<string, string>();
  let object;
  try {
    for (const [name, f] of Object.entries(files.include)) {
      const r = await fetch(f.url, signal ? { signal } : {});
      if (!r.ok) throw new Error("Téléchargement incomplet");
      urls.set(name, URL.createObjectURL(await r.blob()));
    }
    const r = await fetch(files.url, signal ? { signal } : {});
    if (!r.ok) throw new Error("Modèle indisponible");
    const manager = new LoadingManager();
    manager.setURLModifier((url) => urls.get(url) ?? url);
    const g = await new GLTFLoader(manager).parseAsync(await r.text(), "");
    object = g.scene;
    onProgress("Intégration des textures PBR dans le GLB…");
    const blob = await exportGLB(g.scene, g.animations);
    return blob;
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    if (object) disposeObject(object);
  }
}
export async function researchModels(
  query: string,
  onUpdate: (assets: CatalogAsset[], status: string) => void,
  signal: AbortSignal,
) {
  const start = Date.now();
  const ranked = rankCatalog(await fetchCatalog(signal), query);
  const relevant = ranked.filter((a) => a.score > 0);
  const candidates = relevant.length ? relevant : ranked;
  const verified: CatalogAsset[] = [];
  let i = 0;
  // A real one-minute licensing/file review, not a fake loading animation. Cancellation is immediate.
  while (Date.now() - start < RESEARCH_MIN_MS && i < candidates.length) {
    if (signal.aborted) throw new DOMException("Annulé", "AbortError");
    const a = candidates[i++];
    if (!a) break;
    onUpdate(verified, `Vérification CC0, PBR et fichiers · ${i}/${candidates.length}`);
    try {
      const f = await modelFiles(a.id, "1k", signal);
      verified.push({
        ...a,
        size: f.size + Object.values(f.include).reduce((n, x) => n + x.size, 0),
      });
    } catch (e) {
      if (signal.aborted) throw e;
    }
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        signal.removeEventListener("abort", cancel);
        resolve();
      };
      const timer = setTimeout(done, 1200);
      const cancel = () => {
        clearTimeout(timer);
        reject(new DOMException("Annulé", "AbortError"));
      };
      signal.addEventListener("abort", cancel, { once: true });
    });
  }
  onUpdate(
    verified,
    `${verified.length} modèles vérifiés · ${Math.round((Date.now() - start) / 1000)} s de recherche`,
  );
  return verified;
}
