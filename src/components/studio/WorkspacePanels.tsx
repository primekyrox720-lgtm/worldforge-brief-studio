import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import {
  Box,
  Circle,
  Cylinder,
  Triangle,
  Plus,
  Trash2,
  ImagePlus,
  Download,
  Upload,
  Save,
  Move,
  Rotate3D,
  Scaling,
  ScanLine,
  Brush,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { IzGEngineAdapter } from "@/engine-bridge/IzGAdapter";
import type { SceneInstance } from "@/engine-bridge/EngineTypes";
import { makeAsset } from "@/engine-bridge/blueprint";
import { allAssets, useStudio } from "@/store/studio";
import { downloadBlob, storeModel } from "@/lib/studio/local-projects";
import { convertFiles, MODEL_FORMATS } from "@/lib/studio/converter";
import type { ModelPart, PhotoMode, Primitive } from "@/lib/studio/modeling";
import { PhotoDiagnostic } from "./PhotoDiagnostic";

interface ModelState {
  parts: ModelPart[];
  selected: string;
  photo: string | null;
  photoFile: File | null;
  points: [number, number][];
  photoMode: PhotoMode;
  depth: number;
  reference: boolean;
  reconstructionKey: string | null;
  set: (s: Partial<ModelState>) => void;
}
const useModeler = create<ModelState>((set) => ({
  parts: [],
  selected: "",
  photo: null,
  photoFile: null,
  points: [],
  photoMode: "relief",
  depth: 0.3,
  reference: true,
  reconstructionKey: null,
  set,
}));
const types: { type: Primitive; name: string; icon: typeof Box }[] = [
  { type: "box", name: "Cube", icon: Box },
  { type: "sphere", name: "Sphère", icon: Circle },
  { type: "cylinder", name: "Cylindre", icon: Cylinder },
  { type: "cone", name: "Cône", icon: Triangle },
  { type: "torus", name: "Anneau", icon: Circle },
];
function VectorFields({
  label,
  value,
  onChange,
  min,
}: {
  label: string;
  value: [number, number, number];
  onChange: (v: [number, number, number]) => void;
  min?: number;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs text-muted-foreground">{label}</legend>
      <div className="grid grid-cols-3 gap-1">
        {value.map((v, i) => (
          <label key={i} className="flex min-w-0 items-center gap-1 text-xs">
            <span className="text-primary">{["X", "Y", "Z"][i]}</span>
            <input
              type="number"
              aria-label={`${label} ${["X", "Y", "Z"][i]}`}
              step="0.1"
              {...(min !== undefined ? { min } : {})}
              value={v}
              onChange={(e) => {
                if (!Number.isFinite(e.target.valueAsNumber)) return;
                const next: [number, number, number] = [...value];
                next[i] =
                  min !== undefined
                    ? Math.max(min, e.target.valueAsNumber)
                    : e.target.valueAsNumber;
                onChange(next);
              }}
              className="w-full min-w-0 rounded border border-input bg-background px-1 py-1.5"
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function ModelingPanel({
  side,
  adapter,
}: {
  side: "tools" | "inspector";
  adapter: IzGEngineAdapter | null;
}) {
  const m = useModeler();
  const [name, setName] = useState("Mon modèle");
  const bp = useStudio((s) => s.blueprint);
  const [category, setCategory] = useState("");
  const [wire, setWire] = useState(false);
  const [brush, setBrush] = useState(false);
  const [strength, setStrength] = useState(0.04);
  const [radius, setRadius] = useState(0.25);
  const [busy, setBusy] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const part = m.parts.find((p) => p.id === m.selected);
  const projectId = useStudio((s) => s.projectId);
  const reconstructionKey = JSON.stringify([m.photo, m.photoMode, m.depth, m.points]);
  const photoReady = !m.photo || m.reference || m.reconstructionKey === reconstructionKey;
  useEffect(() => {
    if (side !== "inspector" || !adapter) return;
    if (!m.photo || m.reference) adapter.previewModel(m.parts);
    return () => adapter.sculpt(false, 0.04, 0.25);
  }, [adapter, m.parts, m.photo, m.reference, side]);
  useEffect(() => {
    if (side === "inspector") adapter?.setWireframe(wire);
  }, [adapter, wire, side]);
  useEffect(() => {
    if (side === "inspector") adapter?.sculpt(brush, strength, radius);
  }, [adapter, brush, strength, radius, side]);
  useEffect(() => {
    if (side === "tools") {
      const state = useModeler.getState();
      if (state.photo) URL.revokeObjectURL(state.photo);
      state.set({ parts: [], selected: "", photo: null, photoFile: null, points: [], reference: true });
    }
  }, [projectId, side]);
  const update = (patch: Partial<ModelPart>) =>
    m.set({ parts: m.parts.map((p) => (p.id === m.selected ? { ...p, ...patch } : p)) });
  const loadPhoto = (file: File) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { toast.error("Choisis une image JPG, PNG ou WebP."); return; }
    if (file.size > 20_000_000) { toast.error("Image trop volumineuse : maximum 20 Mo."); return; }
    if (m.photo) URL.revokeObjectURL(m.photo);
    m.set({ photo: URL.createObjectURL(file), photoFile: file, points: [], reference: true, reconstructionKey: null });
  };
  const save = async (download: boolean) => {
    if (!adapter || !photoReady) return;
    setBusy(true);
    try {
      const blob = await adapter.exportModel();
      if (download) {
        downloadBlob(blob, `${name}.glb`);
        return;
      }
      const cat = bp?.categories.find((c) => c.id === (category || bp.categories[0]?.id));
      if (!cat) throw new Error("Choisis une catégorie.");
      const a = makeAsset(cat.id, cat.kind, name, "Modèle créé manuellement dans le studio");
      a.glbUrl = await storeModel(a.id, blob);
      a.fileName = `${name}.glb`;
      a.params.color = "#ffffff";
      a.source = { origin: m.photo && !m.reference ? "photo" : "modeling" };
      useStudio.getState().addAsset(a);
      useStudio.getState().select(cat.id, a.id);
      toast.success("Modèle ajouté au projet — disponible pour le placement libre.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export impossible");
    } finally {
      setBusy(false);
    }
  };
  if (side === "tools")
    return (
      <div className="space-y-5">
        <h2 className="font-semibold">Modélisation manuelle</h2>
        <div className="grid grid-cols-2 gap-2">
          {types.map((t) => (
            <Button
              key={t.type}
              variant="outline"
              size="sm"
              onClick={() => {
                const id = crypto.randomUUID();
                m.set({
                  parts: [
                    ...m.parts,
                    {
                      id,
                      name: `${t.name} ${m.parts.length + 1}`,
                      type: t.type,
                      position: [0, 0.5, 0],
                      rotation: [0, 0, 0],
                      scale: [1, 1, 1],
                      color: "#a5a9ad",
                      roughness: 0.45,
                      metalness: 0.15,
                    },
                  ],
                  selected: id,
                  reference: true,
                });
              }}
            >
              <t.icon />
              {t.name}
            </Button>
          ))}
        </div>
        <div className="space-y-1">
          {m.parts.map((p) => (
            <div key={p.id} className="flex gap-1">
              <Button
                variant={m.selected === p.id ? "secondary" : "ghost"}
                className="min-w-0 flex-1 justify-start"
                size="sm"
                onClick={() => m.set({ selected: p.id })}
              >
                <Box />
                <span className="truncate">{p.name}</span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Supprimer ${p.name}`}
                onClick={() => m.set({ parts: m.parts.filter((x) => x.id !== p.id) })}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
        <div className="border-t border-border pt-4" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) loadPhoto(file); }}>
          <Button variant="outline" className="w-full" onClick={() => photoInput.current?.click()}>
            <ImagePlus /> Photo / Capture d’écran
          </Button>
          <input
            ref={photoInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) loadPhoto(f);
              e.target.value = "";
            }}
          />
          {m.photo && (
            <>
              <div className="relative mt-3 overflow-hidden border border-border">
                <img
                  src={m.photo}
                  alt="Référence de modélisation"
                  className="w-full cursor-crosshair"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    m.set({
                      points: [
                        ...m.points,
                        [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height],
                      ],
                    });
                  }}
                />
                {m.points.map(([x, y], i) => (
                  <span
                    key={i}
                    className="pointer-events-none absolute size-2 rounded-full bg-primary"
                    style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                  />
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>{m.points.length} points de contour</span>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Effacer le contour"
                  aria-label="Effacer le contour"
                  onClick={() => m.set({ points: [] })}
                >
                  <Undo2 />
                </Button>
              </div>
              <label className="mt-2 flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={m.reference}
                  onChange={(e) => m.set({ reference: e.target.checked })}
                />{" "}
                Photo de référence uniquement
              </label>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 w-full"
                onClick={() => m.set({ reference: false, photoMode: "xray" })}
              >
                <ScanLine /> Rayon X · volume estimé
              </Button>
              {m.photoFile && <PhotoDiagnostic key={m.photo} file={m.photoFile} adapter={adapter} />}
            </>
          )}
        </div>
      </div>
    );
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">Atelier 3D</h2>
      {part && (!m.photo || m.reference) && (
        <>
          <label className="block text-xs text-muted-foreground">
            Objet
            <input
              className="mt-1 w-full rounded border border-input bg-background p-2 text-foreground"
              value={part.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <VectorFields
            label="Position"
            value={part.position}
            onChange={(position) => update({ position })}
          />
          <VectorFields
            label="Rotation (°)"
            value={part.rotation}
            onChange={(rotation) => update({ rotation })}
          />
          <VectorFields
            label="Dimensions"
            value={part.scale}
            min={0.01}
            onChange={(scale) => update({ scale })}
          />
          <label className="flex items-center justify-between text-xs">
            Matériau
            <input
              aria-label="Couleur du modèle"
              type="color"
              value={part.color}
              onChange={(e) => update({ color: e.target.value })}
            />
          </label>
          {(["roughness", "metalness"] as const).map((k) => (
            <label key={k} className="block text-xs text-muted-foreground">
              {k === "roughness" ? "Rugosité" : "Métallique"} · {part[k].toFixed(2)}
              <input
                type="range"
                min="0"
                max="1"
                step=".01"
                value={part[k]}
                onChange={(e) => update({ [k]: Number(e.target.value) })}
                className="mt-1 w-full accent-primary"
              />
            </label>
          ))}
        </>
      )}
      {m.photo && !m.reference && (
        <div className="space-y-3">
          <label className="block text-xs">
            Reconstruction
            <select
              aria-label="Reconstruction"
              className="mt-1 w-full rounded border border-input bg-background p-2"
              value={m.photoMode}
              onChange={(e) => m.set({ photoMode: e.target.value as PhotoMode })}
            >
              <option value="relief">Relief 2,5D (luminance)</option>
              <option value="extrude">Volume par contour</option>
              <option value="lathe">Révolution du profil</option>
              <option value="xray">Rayon X · faces arrière estimées</option>
            </select>
          </label>
          <label className="block text-xs">
            Profondeur · {m.depth.toFixed(2)} m
            <input
              type="range"
              className="w-full accent-primary"
              min=".01"
              max="2"
              step=".01"
              value={m.depth}
              onChange={(e) => m.set({ depth: Number(e.target.value) })}
            />
          </label>
          <Button
            className="w-full"
            disabled={busy}
            onClick={async () => {
              if (!adapter || !m.photo) return;
              setBusy(true);
              try {
                await adapter.previewPhoto(m.photo, m.depth, m.photoMode, m.points);
                m.set({ reconstructionKey });
                if (m.photoMode === "xray") setWire(true);
                toast.success(m.photoMode === "xray" ? "Maillage fermé généré — faces arrière estimées" : "Reconstruction affichée");
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Reconstruction impossible");
              } finally {
                setBusy(false);
              }
            }}
          >
            <ScanLine /> {busy ? "Calcul du maillage…" : m.photoMode === "xray" ? "Générer le maillage estimé" : "Reconstruire le volume"}
          </Button>
          <p className="text-xs text-warning">
            {m.photoMode === "xray"
              ? "Faces cachées estimées, non observées. Silhouette convexe automatique ou contour tracé ; arrière plat, épaisseur réglable. Aucun détail invisible n’est récupéré."
              : "Une image ne révèle pas les faces cachées. Le relief et les volumes sont approximatifs."}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <Button size="sm" aria-pressed={wire} variant={wire ? "secondary" : "outline"} onClick={() => setWire(!wire)}>
          <ScanLine /> Rayons X / maillage
        </Button>
        <Button
          size="sm"
          variant={brush ? "secondary" : "outline"}
          onClick={() => setBrush(!brush)}
        >
          <Brush /> Sculpter
        </Button>
      </div>
      {brush && (
        <>
          <label className="block text-xs">
            Force
            <input
              aria-label="Force du pinceau"
              type="range"
              min="-.1"
              max=".1"
              step=".005"
              className="w-full accent-primary"
              value={strength}
              onChange={(e) => setStrength(Number(e.target.value))}
            />
          </label>
          <label className="block text-xs">
            Rayon
            <input
              aria-label="Rayon du pinceau"
              type="range"
              min=".05"
              max="1"
              step=".05"
              className="w-full accent-primary"
              value={radius}
              onChange={(e) => setRadius(Number(e.target.value))}
            />
          </label>
        </>
      )}
      <div className="space-y-2 border-t border-border pt-3">
        <input
          aria-label="Nom du modèle"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded border border-input bg-background p-2 text-sm"
        />
        <select
          aria-label="Catégorie du modèle"
          className="w-full rounded border border-input bg-background p-2 text-sm"
          value={category || bp?.categories[0]?.id || ""}
          onChange={(e) => setCategory(e.target.value)}
        >
          {bp?.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Button
          className="w-full"
          disabled={busy || !photoReady || (!m.parts.length && (!m.photo || m.reference))}
          onClick={() => void save(false)}
        >
          <Save /> Utiliser dans le projet
        </Button>
        <Button
          className="w-full"
          variant="outline"
          disabled={busy || !photoReady || (!m.parts.length && (!m.photo || m.reference))}
          onClick={() => void save(true)}
        >
          <Download /> Télécharger .glb
        </Button>
      </div>
    </div>
  );
}
export function ConverterPanel({ adapter }: { adapter: IzGEngineAdapter | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ blob: Blob; name: string } | null>(null);
  const bp = useStudio((s) => s.blueprint);
  const [category, setCategory] = useState("");
  const convert = async (files: File[]) => {
    setBusy(true);
    try {
      const r = await convertFiles(files);
      setResult(r);
      const url = URL.createObjectURL(r.blob);
      try {
        await adapter?.inspectAsset({
          name: r.name,
          kind: "prop",
          glbUrl: url,
          params: {
            color: "#ffffff",
            secondaryColor: "#ffffff",
            shape: { length: 1, width: 1, height: 1 },
          },
        });
      } finally {
        URL.revokeObjectURL(url);
      }
      toast.success("GLB autonome créé");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Conversion impossible");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">Convertisseur GLB</h2>
      <p className="text-xs text-muted-foreground">
        GLB, glTF, OBJ + MTL, FBX, STL, Collada + textures.
      </p>
      <Button className="w-full" disabled={busy} onClick={() => input.current?.click()}>
        <Upload />
        {busy ? "Conversion…" : "Choisir les fichiers"}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        accept={MODEL_FORMATS}
        className="hidden"
        onChange={(e) => {
          void convert([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <Button
        variant="outline"
        className="w-full"
        onClick={() => useStudio.getState().setTab("model")}
      >
        <ImagePlus /> Convertir une capture / photo
      </Button>
      {result && (
        <>
          <p className="break-words font-mono text-xs text-primary">
            {result.name} · {(result.blob.size / 1e6).toFixed(2)} Mo
          </p>
          <Button
            variant="outline"
            className="w-full"
            onClick={() => downloadBlob(result.blob, result.name)}
          >
            <Download /> Télécharger le GLB
          </Button>
          <select
            aria-label="Catégorie de l’import"
            value={category || bp?.categories[0]?.id || ""}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded border border-input bg-background p-2 text-sm"
          >
            {bp?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Button
            className="w-full"
            disabled={busy}
            onClick={async () => {
              const cat = bp?.categories.find((c) => c.id === (category || bp.categories[0]?.id));
              if (!cat) return;
              setBusy(true);
              try {
                const a = makeAsset(
                  cat.id,
                  cat.kind,
                  result.name.replace(/\.glb$/, ""),
                  "Modèle converti et importé",
                );
                a.glbUrl = await storeModel(a.id, result.blob);
                a.fileName = result.name;
                a.params.color = "#ffffff";
                a.source = { origin: "import" };
                useStudio.getState().addAsset(a);
                toast.success("Modèle ajouté au projet");
              } catch {
                toast.error("Sauvegarde du modèle impossible");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Plus /> Utiliser dans le projet
          </Button>
        </>
      )}
    </div>
  );
}
export function ScenePanel({
  side,
  adapter,
}: {
  side: "list" | "inspector";
  adapter: IzGEngineAdapter | null;
}) {
  const bp = useStudio((s) => s.blueprint);
  const instances = useStudio((s) => s.instances);
  const setInstances = useStudio((s) => s.setInstances);
  const assets = allAssets(bp);
  const [selected, setSelected] = useState("");
  const [assetId, setAssetId] = useState("");
  const [mode, setMode] = useState<"translate" | "rotate" | "scale">("translate");
  const [sim, setSim] = useState(false);
  const inst = instances.find((i) => i.id === selected);
  const update = (patch: Partial<SceneInstance>) =>
    setInstances(instances.map((i) => (i.id === selected ? { ...i, ...patch } : i)));
  useEffect(() => {
    if (side !== "inspector" || !adapter) return;
    let live = true;
    void adapter
      .showInstances(
        instances,
        assets.map((a) => ({
          id: a.id,
          asset: { name: a.name, kind: a.kind, glbUrl: a.glbUrl, params: a.params },
        })),
      )
      .then(() => {
        if (live)
          adapter.selectInstance(selected, mode, (id, t) => {
            const s = useStudio.getState();
            s.setInstances(s.instances.map((i) => (i.id === id ? { ...i, ...t } : i)));
          });
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "Chargement du monde impossible"));
    setSim(false);
    return () => {
      live = false;
      void adapter.simulatePhysics(false);
    };
  }, [adapter, instances, bp, side]);
  useEffect(() => {
    if (side === "inspector" && !sim)
      adapter?.selectInstance(selected, mode, (id, t) => {
        const s = useStudio.getState();
        s.setInstances(s.instances.map((i) => (i.id === id ? { ...i, ...t } : i)));
      });
  }, [selected, mode, adapter, side, sim]);
  if (side === "list")
    return (
      <div className="space-y-3">
        <h2 className="font-semibold">Placement libre</h2>
        <select
          aria-label="Asset à placer"
          value={assetId || assets.find((a) => a.glbUrl)?.id || ""}
          onChange={(e) => setAssetId(e.target.value)}
          className="w-full rounded border border-input bg-background p-2 text-sm"
        >
          {assets
            .filter((a) => a.glbUrl)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
        <Button
          className="w-full"
          disabled={!assets.some((a) => a.glbUrl)}
          onClick={() => {
            const a = assets.find((a) => a.id === (assetId || assets.find((x) => x.glbUrl)?.id));
            if (!a) return;
            const id = crypto.randomUUID();
            setInstances([
              ...instances,
              {
                id,
                assetId: a.id,
                name: `${a.name} ${instances.length + 1}`,
                position: [0, 0, 0],
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                physics: {
                  mode: a.kind === "building" || a.kind === "ground" ? "fixed" : "dynamic",
                  mass: a.params.vehicle?.mass ?? 20,
                  friction: a.params.surface?.friction ?? 0.7,
                  restitution: 0.15,
                },
              },
            ]);
          }}
        >
          <Plus /> Placer dans le monde
        </Button>
        <div className="space-y-1">
          {instances.map((i) => (
            <div key={i.id} className="flex gap-1">
              <Button
                size="sm"
                className="min-w-0 flex-1 justify-start"
                variant={selected === i.id ? "secondary" : "ghost"}
                onClick={() => {
                  setSelected(i.id);
                  useStudio.setState({
                    selected: { ...useStudio.getState().selected, world: i.id },
                  });
                }}
              >
                <Box />
                <span className="truncate">{i.name}</span>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Retirer ${i.name}`}
                onClick={() => setInstances(instances.filter((x) => x.id !== i.id))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <SceneInspector
      adapter={adapter}
      instances={instances}
      mode={mode}
      setMode={setMode}
      sim={sim}
      setSim={setSim}
    />
  );
}
function SceneInspector({
  adapter,
  instances,
  mode,
  setMode,
  sim,
  setSim,
}: {
  adapter: IzGEngineAdapter | null;
  instances: SceneInstance[];
  mode: "translate" | "rotate" | "scale";
  setMode: (m: "translate" | "rotate" | "scale") => void;
  sim: boolean;
  setSim: (v: boolean) => void;
}) {
  const selected = useStudio((s) => s.selected["world"]);
  const inst = instances.find((i) => i.id === selected);
  const update = (patch: Partial<SceneInstance>) =>
    useStudio
      .getState()
      .setInstances(instances.map((i) => (i.id === selected ? { ...i, ...patch } : i)));
  useEffect(() => {
    if (!sim)
      adapter?.selectInstance(selected ?? null, mode, (id, t) => {
        const s = useStudio.getState();
        s.setInstances(s.instances.map((i) => (i.id === id ? { ...i, ...t } : i)));
      });
  }, [selected, mode, adapter, instances, sim]);
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">Monde & physique</h2>
      <div className="flex gap-2">
        {(
          [
            { id: "translate", icon: Move, label: "Déplacer" },
            { id: "rotate", icon: Rotate3D, label: "Tourner" },
            { id: "scale", icon: Scaling, label: "Redimensionner" },
          ] as const
        ).map((m) => (
          <Button
            key={m.id}
            size="icon"
            variant={mode === m.id ? "secondary" : "outline"}
            title={m.label}
            aria-label={m.label}
            disabled={sim}
            onClick={() => setMode(m.id)}
          >
            <m.icon />
          </Button>
        ))}
      </div>
      {inst && (
        <>
          <h3 className="break-words text-sm">{inst.name}</h3>
          <VectorFields
            label="Position"
            value={inst.position}
            onChange={(position) => update({ position })}
          />
          <VectorFields
            label="Rotation (°)"
            value={inst.rotation}
            onChange={(rotation) => update({ rotation })}
          />
          <VectorFields
            label="Échelle"
            value={inst.scale}
            min={0.01}
            onChange={(scale) => update({ scale })}
          />
          <label className="block text-xs">
            Corps physique
            <select
              aria-label="Corps physique"
              className="mt-1 w-full rounded border border-input bg-background p-2"
              value={inst.physics.mode}
              onChange={(e) =>
                update({
                  physics: {
                    ...inst.physics,
                    mode: e.target.value as SceneInstance["physics"]["mode"],
                  },
                })
              }
            >
              <option value="fixed">Statique · sol / bâtiment</option>
              <option value="dynamic">Dynamique · gravité et collisions</option>
              <option value="none">Sans collisions</option>
            </select>
          </label>
          <label className="block text-xs">
            Masse (kg)
            <input
              aria-label="Masse (kg)"
              type="number"
              min=".01"
              step="1"
              className="mt-1 w-full rounded border border-input bg-background p-2"
              value={inst.physics.mass}
              onChange={(e) => {
                if (Number.isFinite(e.target.valueAsNumber))
                  update({
                    physics: { ...inst.physics, mass: Math.max(0.01, e.target.valueAsNumber) },
                  });
              }}
            />
          </label>
          {(["friction", "restitution"] as const).map((k) => (
            <label key={k} className="block text-xs">
              {k === "friction" ? "Friction" : "Rebond"} · {inst.physics[k].toFixed(2)}
              <input
                type="range"
                min="0"
                max="1"
                step=".01"
                value={inst.physics[k]}
                className="w-full accent-primary"
                onChange={(e) =>
                  update({ physics: { ...inst.physics, [k]: Number(e.target.value) } })
                }
              />
            </label>
          ))}
        </>
      )}
      <Button
        className="w-full"
        disabled={!instances.length}
        onClick={async () => {
          try {
            await adapter?.simulatePhysics(!sim);
            setSim(!sim);
          } catch {
            toast.error("La simulation physique n’a pas démarré.");
          }
        }}
      >
        {sim ? "Arrêter et restaurer les positions" : "Simuler la physique"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Gravité réelle, masses, friction et rebond. Collisions simplifiées par volumes englobants.
      </p>
    </div>
  );
}
