import { openDB, type DBSchema } from "idb";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { z } from "zod";
import type { ProjectBlueprint, SceneInstance, WorldBuildPlan } from "@/engine-bridge/EngineTypes";

export interface LocalProject {
  id: string;
  blueprint: ProjectBlueprint;
  plan: WorldBuildPlan;
  instances: SceneInstance[];
  updatedAt: string;
}
interface ProjectDB extends DBSchema {
  projects: { key: string; value: LocalProject };
  files: { key: string; value: Blob };
}
const db = () =>
  openDB<ProjectDB>("paz26-studio", 1, {
    upgrade(d) {
      d.createObjectStore("projects", { keyPath: "id" });
      d.createObjectStore("files");
    },
  });
const runtimeUrls = new Map<string, string>();
export async function storeModel(assetId: string, blob: Blob) {
  if (!blob.size) throw new Error("Le modèle est vide.");
  await (await db()).put("files", blob, assetId);
  const old = runtimeUrls.get(assetId);
  if (old) URL.revokeObjectURL(old);
  const url = URL.createObjectURL(blob);
  runtimeUrls.set(assetId, url);
  return url;
}
export async function saveProject(project: LocalProject) {
  const d = await db();
  // Capture session URLs before saving; never persist an unusable blob URL alone.
  for (const asset of project.blueprint.categories.flatMap((c) => c.assets)) {
    if (asset.glbUrl?.startsWith("blob:") && !(await d.get("files", asset.id))) {
      const res = await fetch(asset.glbUrl);
      if (!res.ok) throw new Error(`Fichier manquant : ${asset.name}`);
      await d.put("files", await res.blob(), asset.id);
    }
  }
  await d.put("projects", structuredClone(project));
}
export async function listProjects() {
  return (await (await db()).getAll("projects")).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}
export async function loadProject(id: string) {
  const d = await db();
  const p = await d.get("projects", id);
  if (!p) throw new Error("Projet introuvable.");
  for (const a of p.blueprint.categories.flatMap((c) => c.assets)) {
    const blob = await d.get("files", a.id);
    if (blob) {
      const old = runtimeUrls.get(a.id);
      if (old) URL.revokeObjectURL(old);
      a.glbUrl = URL.createObjectURL(blob);
      runtimeUrls.set(a.id, a.glbUrl);
    } else if (a.glbUrl?.startsWith("blob:"))
      throw new Error(`Le fichier ${a.name} n’a pas été sauvegardé.`);
  }
  return p;
}
export async function deleteProject(id: string) {
  const d = await db();
  const p = await d.get("projects", id);
  await d.delete("projects", id);
  if (p)
    for (const a of p.blueprint.categories.flatMap((c) => c.assets)) {
      await d.delete("files", a.id);
      const url = runtimeUrls.get(a.id);
      if (url) URL.revokeObjectURL(url);
      runtimeUrls.delete(a.id);
    }
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export async function exportProject(p: LocalProject) {
  await saveProject(p);
  const d = await db();
  const files: Record<string, Uint8Array> = { "project.json": strToU8(JSON.stringify(p)) };
  for (const a of p.blueprint.categories.flatMap((c) => c.assets)) {
    const blob = await d.get("files", a.id);
    if (blob) files[`models/${a.id}.glb`] = new Uint8Array(await blob.arrayBuffer());
  }
  const bytes = zipSync(files);
  downloadBlob(
    new Blob([bytes.slice().buffer], { type: "application/zip" }),
    `${p.blueprint.name}.paz`,
  );
}
const vec = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const snapshotSchema = z.object({
  id: z.string().min(1).max(200),
  updatedAt: z.string(),
  blueprint: z.object({
    name: z.string().max(200),
    brief: z.string().max(10000),
    createdAt: z.string(),
    categories: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(["character", "vehicle", "ground", "building", "nature", "prop"]),
        assets: z.array(
          z
            .object({
              id: z.string(),
              categoryId: z.string(),
              name: z.string(),
              kind: z.enum(["character", "vehicle", "ground", "building", "nature", "prop"]),
              prompt: z.string(),
              status: z.enum(["draft", "correction_requested", "validated"]),
              params: z
                .object({
                  color: z.string(),
                  secondaryColor: z.string(),
                  shape: z.object({ length: z.number(), width: z.number(), height: z.number() }),
                })
                .passthrough(),
              glbUrl: z.string().nullable(),
              fileName: z.string().nullable(),
              history: z.array(
                z.object({
                  at: z.string(),
                  kind: z.enum(["generate", "correction", "import", "validate", "unlock"]),
                  request: z.string(),
                  summary: z.string(),
                }),
              ),
            })
            .passthrough(),
        ),
      }),
    ),
  }),
  plan: z.object({
    steps: z.array(
      z.object({
        id: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
        title: z.string(),
        description: z.string(),
        kinds: z.array(z.enum(["character", "vehicle", "ground", "building", "nature", "prop"])),
        status: z.enum(["pending", "running", "done", "blocked"]),
        log: z.array(z.string()),
      }),
    ),
  }),
  instances: z
    .array(
      z.object({
        id: z.string(),
        assetId: z.string(),
        name: z.string(),
        position: vec,
        rotation: vec,
        scale: vec,
        physics: z.object({
          mode: z.enum(["fixed", "dynamic", "none"]),
          mass: z.number().positive(),
          friction: z.number(),
          restitution: z.number(),
        }),
      }),
    )
    .default([]),
});
export async function importProject(file: File) {
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const raw = entries["project.json"];
  if (!raw) throw new Error("Archive Paz_26 invalide.");
  const p = snapshotSchema.parse(JSON.parse(strFromU8(raw))) as LocalProject;
  // Stable IDs allow restoring an archive to overwrite its own saved project.
  for (const a of p.blueprint.categories.flatMap((c) => c.assets)) {
    const bytes = entries[`models/${a.id}.glb`];
    if (bytes)
      a.glbUrl = await storeModel(
        a.id,
        new Blob([bytes.slice().buffer], { type: "model/gltf-binary" }),
      );
    else if (a.glbUrl?.startsWith("blob:")) throw new Error(`Archive incomplète : ${a.name}`);
  }
  await saveProject(p);
  return p;
}
