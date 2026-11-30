import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Box, Download, LoaderCircle, RefreshCw, Upload, Save, Square } from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { analyzePhoto } from "@/lib/studio/photo.functions";
import { gradioFrames, type PhotoDiagnostic as Diagnostic, type PhotoOptions } from "@/lib/studio/photo-contract";
import { convertFiles } from "@/lib/studio/converter";
import { storeModel, downloadBlob } from "@/lib/studio/local-projects";
import { makeAsset, defaultParams } from "@/engine-bridge/blueprint";
import type { IzGEngineAdapter } from "@/engine-bridge/IzGAdapter";
import { useStudio } from "@/store/studio";

async function prepareImage(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio)); canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image illisible");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { image: canvas.toDataURL("image/png"), width: bitmap.width, height: bitmap.height };
  } finally { bitmap.close(); }
}
const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("progress"), message: z.string() }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.literal("done"), path: z.string(), textured: z.boolean() }),
]);
export function PhotoDiagnostic({ file, adapter }: { file: File; adapter: IzGEngineAdapter | null }) {
  const analyze = useServerFn(analyzePhoto);
  const [options, setOptions] = useState<PhotoOptions>({ detail: "high", removeBackground: true });
  const [revision, setRevision] = useState(0);
  const [prepared, setPrepared] = useState<Awaited<ReturnType<typeof prepareImage>> | null>(null);
  const [diagnostic, setDiagnostic] = useState<Diagnostic | null>(null);
  const [analyzing, setAnalyzing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [stage, setStage] = useState("");
  const [result, setResult] = useState<{ blob: Blob; origin: "photo" | "import" } | null>(null);
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const bp = useStudio(s => s.blueprint);
  useEffect(() => {
    let active = true;
    setPrepared(null); setError(null); setAnalyzing(true); setDiagnostic(null);
    void prepareImage(file).then(async image => {
      if (!active) return;
      setPrepared(image);
      const response = await analyze({ data: { image: image.image, ...options } });
      if (active) { setDiagnostic(response.result); setError(response.error); }
    }).catch(() => { if (active) setError("Impossible d’analyser cette image. Vérifie son format et réessaie."); })
      .finally(() => { if (active) setAnalyzing(false); });
    return () => { active = false; };
  }, [file, options, revision, analyze]);
  useEffect(() => () => controller.current?.abort(), []);
  const preview = async (blob: Blob) => {
    if (!adapter) throw new Error("L’aperçu 3D n’est pas encore prêt.");
    const url = URL.createObjectURL(blob);
    try { await adapter.inspectAsset({ name: file.name, kind: "prop", glbUrl: url, params: { ...defaultParams("prop"), color: "#ffffff" } }); }
    finally { URL.revokeObjectURL(url); }
  };
  const generate = async () => {
    if (!prepared || !diagnostic || !adapter) return;
    const abort = new AbortController(); controller.current = abort;
    setGenerating(true); setError(null); setResult(null); setStage("Connexion au générateur…");
    try {
      const response = await fetch("/api/public/photo-3d", { method: "POST", headers: { "Content-Type": "application/json", "X-Paz-Photo": "1" }, body: JSON.stringify({ image: prepared.image, ...options }), signal: abort.signal });
      if (!response.ok || !response.body) throw new Error("Le service 3D n’est pas disponible.");
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let buffer = "", complete = false;
      try {
        while (true) {
          const chunk = await reader.read(); buffer += decoder.decode(chunk.value, { stream: !chunk.done });
          if (chunk.done) buffer += "\n\n";
          const frames = gradioFrames(buffer); buffer = frames.rest;
          for (const frame of frames.events) {
            if (!frame.data) continue;
            const event = eventSchema.parse(JSON.parse(frame.data));
            if (event.type === "error") throw new Error(event.message);
            if (event.type === "progress") setStage(event.message);
            if (event.type === "done") {
              setStage("Téléchargement du GLB et ouverture de l’aperçu…");
              const model = await fetch(`/api/public/photo-3d?path=${encodeURIComponent(event.path)}`, { headers: { "X-Paz-Photo": "1" }, signal: abort.signal });
              if (!model.ok) throw new Error("Téléchargement du GLB impossible.");
              const blob = await model.blob();
              await preview(blob); setResult({ blob, origin: "photo" }); complete = true;
              toast.success(event.textured ? "GLB texturé reçu et affiché" : "GLB reçu sans textures — matières à compléter");
            }
          }
          if (chunk.done || complete) break;
        }
      } finally { await reader.cancel(); }
      if (!complete) throw new Error("Le service n’a pas livré de modèle.");
    } catch (e) { if (!abort.signal.aborted) setError(e instanceof Error ? e.message : "Génération impossible."); }
    finally { setGenerating(false); controller.current = null; }
  };
  const acceptModel = async (model: File) => {
    setSaving(true); setError(null);
    try { const converted = await convertFiles([model]); await preview(converted.blob); setResult({ blob: converted.blob, origin: "import" }); }
    catch (e) { setError(e instanceof Error ? e.message : "GLB illisible."); }
    finally { setSaving(false); }
  };
  return <section aria-label="Diagnostic photoréalisme" className="mt-4 min-w-0 space-y-3 border-t border-border pt-4 text-xs">
    <h3 className="text-sm font-semibold">Diagnostic photoréalisme</h3>
    {prepared && <p className="font-mono text-muted-foreground">{prepared.width} × {prepared.height} px · {file.name}</p>}
    <label className="block">Détail souhaité<select aria-label="Détail de génération" disabled={generating} value={options.detail} onChange={e => setOptions({ ...options, detail: e.target.value === "high" ? "high" : "standard" })} className="mt-1 w-full rounded border border-input bg-background p-2"><option value="standard">Standard · 30 passes / 256</option><option value="high">Élevé · 50 passes / 384</option></select></label>
    <label className="flex items-center gap-2"><input type="checkbox" disabled={generating} checked={options.removeBackground} onChange={e => setOptions({ ...options, removeBackground: e.target.checked })} />Détourer avant reconstruction</label>
    <div aria-live="polite" className="space-y-3">
      {analyzing && <p role="status" className="flex items-center gap-2 text-primary"><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />Analyse de l’image en cours...</p>}
      {diagnostic && <>
        <div className="flex items-center justify-between gap-2"><span>Préparation photoréalisme</span><strong className={diagnostic.readiness === "Bon" ? "text-success" : diagnostic.readiness === "Moyen" ? "text-warning" : "text-destructive"}>{diagnostic.readiness}</strong></div>
        <div className="grid grid-cols-3 gap-1" aria-hidden="true">{["Faible", "Moyen", "Bon"].map((level, i) => <span key={level} className={`h-1.5 rounded-sm ${i <= ["Faible", "Moyen", "Bon"].indexOf(diagnostic.readiness) ? "bg-primary" : "bg-muted"}`} />)}</div>
        <div><h4 className="mb-2 font-semibold">Ce que l’IA voit</h4><dl className="space-y-1.5 break-words">{[["Objet", diagnostic.observed.object], ["Forme", diagnostic.observed.shape], ["Proportions", diagnostic.observed.proportions], ["Couleurs", diagnostic.observed.colors], ["Matières apparentes", diagnostic.observed.materials.join(", ")], ["Angle de vue", diagnostic.observed.view]].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd>{value}</dd></div>)}</dl></div>
        {[["Risques de rendu Low Poly", diagnostic.lowPolyRisks], ["Ce qui manque pour le photoréalisme", diagnostic.missing], ["Actions prioritaires", diagnostic.priorities]].map(([title, values]) => <div key={String(title)}><h4 className="mb-1.5 font-semibold">{String(title)}</h4><ul className="list-disc space-y-1.5 pl-4 text-muted-foreground">{Array.isArray(values) && values.map(value => <li key={value}>{value}</li>)}</ul></div>)}
        <details><summary className="cursor-pointer text-primary">Synthèse pour la modélisation</summary><p className="mt-2 text-muted-foreground">{diagnostic.generationBrief}</p></details>
      </>}
      {error && <p role="alert" className="break-words text-destructive">{error}</p>}
      {generating && <p role="status" className="flex gap-2 text-primary"><LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />{stage}</p>}
    </div>
    <Button size="sm" variant="outline" className="w-full" disabled={analyzing || generating} onClick={() => setRevision(r => r + 1)}><RefreshCw />Relancer l’analyse</Button>
    <Button size="sm" className="w-full" disabled={!diagnostic || analyzing || generating || saving || !adapter} onClick={() => void generate()}><Box />Générer en 3D (.glb)</Button>
    <p className="text-muted-foreground">Hunyuan3D · Hugging Face reçoit cette image. File et quotas GPU externes. L’apparence vient de la photo ; les détails invisibles restent estimés, sans garantie photoréaliste.</p>
    {generating && <Button size="sm" variant="outline" className="w-full" onClick={() => { controller.current?.abort(); setStage(""); }}><Square />Arrêter l’attente</Button>}
    <Button size="sm" variant="outline" className="w-full" disabled={generating || saving || !adapter} onClick={() => input.current?.click()}><Upload />Importer un .glb</Button>
    <input ref={input} type="file" accept=".glb" className="hidden" onChange={e => { const model = e.target.files?.[0]; if (model) void acceptModel(model); e.target.value = ""; }} />
    {result && <div className="space-y-2 border-t border-border pt-3">
      <p className="text-success">Modèle affiché · {(result.blob.size / 1e6).toFixed(2)} Mo</p>
      <select aria-label="Catégorie du GLB photo" value={category || bp?.categories[0]?.id || ""} onChange={e => setCategory(e.target.value)} className="w-full rounded border border-input bg-background p-2">{bp?.categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}</select>
      <Button className="w-full" size="sm" disabled={saving} onClick={async () => {
        const cat = bp?.categories.find(c => c.id === (category || bp.categories[0]?.id)); if (!cat) return;
        setSaving(true);
        try {
          const asset = makeAsset(cat.id, cat.kind, file.name.replace(/\.[^.]+$/, ""), diagnostic?.generationBrief ?? "Modèle importé");
          asset.glbUrl = await storeModel(asset.id, result.blob); asset.fileName = `${asset.name}.glb`; asset.params.color = "#ffffff"; asset.source = { origin: result.origin };
          useStudio.getState().addAsset(asset); useStudio.getState().select(cat.id, asset.id);
          toast.success("Modèle enregistré dans le projet, disponible dans Placement libre.");
        } catch { toast.error("Sauvegarde du modèle impossible."); } finally { setSaving(false); }
      }}><Save />Utiliser dans le projet</Button>
      <Button className="w-full" size="sm" variant="outline" onClick={() => downloadBlob(result.blob, `${file.name.replace(/\.[^.]+$/, "")}.glb`)}><Download />Télécharger .glb</Button>
    </div>}
  </section>;
}