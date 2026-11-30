import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, Boxes, CheckCircle2, Download, Gamepad2, Hammer, Lock, LogOut, Play, Square, Upload, Wand2, Save, Move, PencilRuler, Search, MessageSquare } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { IzGEngineAdapter } from "@/engine-bridge/IzGAdapter";
import type { AnimationClipName, AssetItem, ProjectBlueprint } from "@/engine-bridge/EngineTypes";
import { buildManifest, toValidated } from "@/engine-bridge/blueprint";
import { SPECIALISTS, specialistsFor, type Specialist } from "@/engine-bridge/specialists";
import { allAssets, useStudio, saveCurrentProject, projectSnapshot } from "@/store/studio";
import { exportProject, storeModel } from "@/lib/studio/local-projects";
import { convertFiles, MODEL_FORMATS } from "@/lib/studio/converter";
import { ModelingPanel, ConverterPanel, ScenePanel } from "./WorkspacePanels";
import { AssetResearch } from "./AssetResearch";
import { ThreadLauncher } from "./ThreadLauncher";
import { EngineViewport } from "./EngineViewport";
import { ParamsPanel } from "./ParamsPanel";
import { StatusBadge } from "./StatusBadge";
import { TouchPad } from "./TouchPad";
import { useRefine } from "./useRefine";

function exportManifest(bp: ProjectBlueprint) {
  const m = buildManifest(bp, useStudio.getState().plan);
  const url = URL.createObjectURL(new Blob([JSON.stringify(m, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${bp.name.replace(/[^\w-]+/g, "_")}.paz26.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast.success(`Manifeste exporté (${m.validatedAssets.length} assets validés)`);
}

export function Studio() {
  const bp = useStudio((s) => s.blueprint);
  const saveStatus = useStudio(s=>s.saveStatus);
  const tab = useStudio((s) => s.tab);
  const setTab = useStudio((s) => s.setTab);
  const setBlueprint = useStudio((s) => s.setBlueprint);
  const [adapter, setAdapter] = useState<IzGEngineAdapter | null>(null);
  const [playing, setPlaying] = useState(false);
  const cat = bp?.categories.find((c) => c.id === tab);
  const validatedCount = allAssets(bp).filter((a) => a.status === "validated").length;

  useEffect(() => {
    if (!adapter) return;
    adapter.stopPlaytest();
    setPlaying(false);
  }, [tab, adapter]);

  if (!bp) return null;

  const tabs = [...bp.categories.map((c) => ({ id: c.id, name: c.name, icon: null as React.ReactNode })), {id:"model",name:"Modélisation",icon:<PencilRuler className="size-3.5"/>},{id:"convert",name:"Convertisseur",icon:<Upload className="size-3.5"/>},{id:"catalog",name:"Assets réalistes",icon:<Search className="size-3.5"/>},{id:"world",name:"Placement libre",icon:<Move className="size-3.5"/>},{id:"preview",name:"Aperçu du jeu",icon:<Gamepad2 className="size-3.5"/>},{id:"chat",name:"Chat du studio",icon:<MessageSquare className="size-3.5"/>}, { id: "agents", name: "Studio AI Specialists", icon: <Bot className="size-3.5" /> }, { id: "build", name: "Plan de construction & Assemblage monde", icon: <Hammer className="size-3.5" /> }];

  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-3 py-2 sm:flex">
        <div className="flex min-w-0 items-center gap-2">
          <Boxes className="size-5 shrink-0 text-primary" />
          <span className="shrink-0 font-mono text-sm font-semibold tracking-wider">PAZ_26</span>
          <span className="truncate text-xs text-muted-foreground">/ {bp.name}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:ml-auto">
          <span className={`hidden text-xs sm:inline ${saveStatus==="error"?"text-destructive":"text-muted-foreground"}`} role="status">{saveStatus==="saving"?"Sauvegarde…":saveStatus==="saved"?"Enregistré sur cet appareil":saveStatus==="error"?"Échec de sauvegarde":"Projet local"}</span>
          <Button size="icon" variant="ghost" aria-label="Sauvegarder le projet" title="Sauvegarder le projet" onClick={()=>void saveCurrentProject().then(()=>toast.success("Projet enregistré")).catch(()=>toast.error("Sauvegarde impossible"))}><Save/></Button>
          <Button size="icon" variant="outline" aria-label="Exporter le projet complet .paz" title="Exporter le projet complet .paz" onClick={()=>{const p=projectSnapshot();if(p)void exportProject(p).then(()=>toast.success("Archive complète exportée")).catch(()=>toast.error("Export impossible"));}}><Download/></Button>
          <span className="hidden font-mono text-xs text-muted-foreground sm:inline">{validatedCount} validé(s)</span>
          <Button size="sm" onClick={() => exportManifest(bp)}><Download /> <span className="hidden sm:inline">Exporter la config JSON du projet</span></Button>
          <Button size="icon" variant="ghost" aria-label="Mes projets" onClick={() => void saveCurrentProject().then(()=>setBlueprint(null)).catch(()=>toast.error("Enregistre une archive avant de quitter : sauvegarde impossible."))}><LogOut /></Button>
        </div>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b border-border px-2" role="tablist">
        {tabs.map((t) => (
          <Button variant="ghost" key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`h-auto flex shrink-0 items-center gap-1.5 rounded-none border-b-2 px-3 py-2 text-xs font-medium transition-colors ${tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {t.icon}{t.name}
          </Button>
        ))}
      </nav>
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[260px_minmax(0,1fr)_340px] lg:overflow-hidden">
        <aside className="order-2 min-h-0 overflow-y-auto border-border p-3 lg:order-1 lg:border-r">
          {cat ? <AssetList categoryId={cat.id} /> : tab === "preview" ? <GamePreview adapter={adapter}/> : tab === "model" ? <ModelingPanel side="tools" adapter={adapter}/> : tab === "world" ? <ScenePanel side="list" adapter={adapter}/> : tab === "catalog" ? <p className="text-sm font-medium">Poly Haven · modèles scannés CC0</p> : tab === "convert" ? <p className="text-sm font-medium">Conversion locale · fichiers et textures</p> : tab === "chat" ? <ThreadLauncher/> : tab === "agents" ? <AgentRoster /> : <BuildSteps adapter={adapter} bp={bp} />}
        </aside>
        <section className="order-1 flex min-h-[55vh] flex-col gap-2 p-3 lg:order-2 lg:min-h-0">
          <EngineViewport onAdapter={setAdapter}>
            {playing && <TouchPad adapter={adapter} />}
          </EngineViewport>
          <ViewportBar adapter={adapter} playing={playing} setPlaying={setPlaying} />
        </section>
        <aside className="order-3 min-h-0 overflow-y-auto border-border p-3 lg:border-l">
          {cat ? <Inspector adapter={adapter} categoryId={cat.id} /> : tab === "preview" ? <div className="space-y-3"><h2 className="font-semibold">Session de test</h2><p className="text-xs text-muted-foreground">Personnage et véhicule : modèles placés dans le monde. Positions restaurées à la fin du test.</p><Button variant="outline" className="w-full" onClick={()=>setTab("world")}><Move/>Modifier le monde</Button></div> : tab === "model" ? <ModelingPanel side="inspector" adapter={adapter}/> : tab === "world" ? <ScenePanel side="inspector" adapter={adapter}/> : tab === "convert" ? <ConverterPanel adapter={adapter}/> : tab === "catalog" ? <AssetResearch/> : tab === "chat" ? <p className="text-sm text-muted-foreground">Discussions et intentions conservées avec ce projet sur cet appareil.</p> : tab === "agents" ? <AgentsWorkbench /> : <BuildSummary bp={bp} />}
        </aside>
      </div>
    </div>
  );
}

function GamePreview({adapter}:{adapter:IzGEngineAdapter|null}) {
  const bp=useStudio(s=>s.blueprint);
  const instances=useStudio(s=>s.instances);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    if(!adapter)return;
    let active=true;setLoading(true);
    void adapter.showInstances(instances,allAssets(bp).map(asset=>({id:asset.id,asset:{name:asset.name,kind:asset.kind,glbUrl:asset.glbUrl,params:asset.params}})))
      .catch(()=>toast.error("Impossible d’ouvrir le monde."))
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;adapter.stopPlaytest();};
  },[adapter,bp,instances]);
  return <div className="space-y-3"><h2 className="font-semibold">Aperçu du jeu</h2><p role="status" className="text-xs text-muted-foreground">{loading?"Chargement du monde…":`${instances.length} élément(s) placé(s)`}</p>{!instances.length&&<p className="text-xs text-warning">Aucun modèle placé dans le monde.</p>}<Button size="sm" variant="outline" className="w-full" onClick={()=>useStudio.getState().setTab("world")}><Move/>Placement libre</Button></div>;
}

function useSelectedAsset(categoryId: string): AssetItem | undefined {
  const bp = useStudio((s) => s.blueprint);
  const sel = useStudio((s) => s.selected[categoryId]);
  const cat = bp?.categories.find((c) => c.id === categoryId);
  return cat?.assets.find((a) => a.id === sel) ?? cat?.assets[0];
}

function AssetList({ categoryId }: { categoryId: string }) {
  const cat = useStudio((s) => s.blueprint?.categories.find((c) => c.id === categoryId));
  const select = useStudio((s) => s.select);
  const current = useSelectedAsset(categoryId);
  if (!cat) return null;
  return (
    <div className="space-y-2">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">Assets · {cat.name}</p>
      {cat.assets.map((a) => (
        <button key={a.id} onClick={() => select(cat.id, a.id)} className={`w-full rounded-md border p-2.5 text-left transition-colors ${current?.id === a.id ? "border-primary/60 bg-primary/10" : "border-border bg-card hover:bg-accent"}`}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <span className="truncate text-sm font-medium">{a.name}</span>
            <span className="size-3 shrink-0 rounded-full border border-border" style={{ background: a.params.color }} />
          </div>
          <div className="mt-1.5"><StatusBadge status={a.status} /></div>
        </button>
      ))}
    </div>
  );
}

function Inspector({ adapter, categoryId }: { adapter: IzGEngineAdapter | null; categoryId: string }) {
  const asset = useSelectedAsset(categoryId);
  const { updateAsset, log } = useStudio.getState();
  const refine = useRefine();
  const [req, setReq] = useState("");
  const [before,setBefore]=useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!adapter || !asset) return;
    adapter.resetWorld();
    void adapter.inspectAsset({ name: asset.name, kind: asset.kind, glbUrl: asset.glbUrl, params: before && asset.previousParams ? asset.previousParams : asset.params }).catch(e=>toast.error(e instanceof Error?e.message:"Modèle illisible"));
  }, [adapter, asset?.id, asset?.glbUrl, asset?.params, before]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!asset) return <p className="text-sm text-muted-foreground">Aucun asset.</p>;
  const locked = asset.status === "validated";
  const specs = specialistsFor(asset.kind);

  return (
    <div className="space-y-5">
      <div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <h2 className="truncate font-semibold">{asset.name}</h2>
          <StatusBadge status={asset.status} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{asset.prompt}</p>
        {asset.fileName && <p className="mt-1 font-mono text-[11px] text-primary">{asset.fileName}</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        {!asset.glbUrl&&<p className="w-full text-xs text-warning">Aucun modèle 3D chargé. Importe, modélise ou recherche un asset réaliste.</p>}
        <Button size="sm" variant="secondary" disabled={locked || refine.isPending} onClick={() => refine.mutate({ asset, mode: "generate", request: "" })}><Wand2 /> Générer</Button>
        <Button size="sm" variant="outline" disabled={locked} onClick={() => fileRef.current?.click()}><Upload /> Importer / Convertir</Button>
        <Button size="sm" variant="outline" disabled={locked} onClick={()=>useStudio.getState().setTab("catalog")}><Search/> Chercher un modèle</Button>
        <input ref={fileRef} type="file" multiple accept={MODEL_FORMATS} className="hidden" onChange={async (e) => {
          const files = [...e.target.files??[]];
          if (!files.length) return;
          e.target.value = "";
          try { const result=await convertFiles(files);const glbUrl=await storeModel(asset.id,result.blob);updateAsset(asset.id, a=>({...a,glbUrl,fileName:result.name,params:{...a.params,color:"#ffffff"},source:{origin:"import"}}));log(asset.id,{kind:"import",request:result.name,summary:"Modèle converti, texturé et sauvegardé sur cet appareil"});toast.success("Modèle importé"); }catch(err){toast.error(err instanceof Error?err.message:"Import impossible");}
        }} />
        {locked ? (
          <Button size="sm" variant="outline" onClick={() => { updateAsset(asset.id, (a) => ({ ...a, status: "draft" })); log(asset.id, { kind: "unlock", request: "", summary: "Asset déverrouillé" }); }}><Lock /> Déverrouiller</Button>
        ) : (
          <Button size="sm" disabled={!asset.glbUrl} className="bg-success text-background hover:bg-success/90" onClick={() => { updateAsset(asset.id, (a) => ({ ...a, status: "validated" })); log(asset.id, { kind: "validate", request: "", summary: "Validé pour le moteur" }); toast.success(`${asset.name} validé`); }}><CheckCircle2 /> Valider</Button>
        )}
      </div>
      {asset.previousParams&&<div className="flex gap-2"><Button size="sm" variant={before?"secondary":"outline"} onClick={()=>setBefore(true)}>Avant</Button><Button size="sm" variant={!before?"secondary":"outline"} onClick={()=>setBefore(false)}>Après IA</Button></div>}

      <div className="rounded-md border border-border bg-card p-3">
        <label htmlFor="corr" className="mb-1.5 block text-xs font-medium text-muted-foreground">Demander une correction à l'IA</label>
        <Textarea id="corr" rows={2} disabled={locked} value={req} onChange={(e) => setReq(e.target.value)} placeholder="Ex : raccourcis le capot, rends la peau plus mate…" className="resize-none text-sm" />
        <Button size="sm" className="mt-2 w-full" disabled={locked || req.trim().length < 2 || refine.isPending} onClick={() => refine.mutate({ asset, mode: "correction", request: req.trim() }, { onSuccess: () => setReq("") })}>
          {refine.isPending ? "L'IA travaille…" : "Appliquer la correction"}
        </Button>
      </div>

      <div>
        <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Bot className="size-3.5" /> Spécialistes pour cet asset</p>
        <div className="space-y-2">
          {specs.map((s) => <SpecialistQuick key={s.id} spec={s} asset={asset} disabled={locked || refine.isPending} onRun={(r) => refine.mutate({ asset, mode: "specialist", specialistId: s.id, request: r })} />)}
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground">Paramètres</p>
        <ParamsPanel asset={asset} onChange={(p) => updateAsset(asset.id, (a) => ({ ...a, params: p }))} />
      </div>

      {asset.history.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Historique</p>
          <ol className="space-y-2">
            {asset.history.slice(0, 8).map((h) => (
              <li key={h.at + h.kind} className="border-l-2 border-primary/40 pl-2 text-xs">
                <span className="font-mono text-muted-foreground">{h.kind}</span> {h.request && <span className="text-foreground">— {h.request}</span>}
                <p className="text-muted-foreground">{h.summary}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function SpecialistQuick({ spec, disabled, onRun }: { spec: Specialist; asset: AssetItem; disabled: boolean; onRun: (r: string) => void }) {
  return (
    <div className="rounded-md border border-border bg-card p-2">
      <p className="text-xs font-semibold text-primary">{spec.short}</p>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {spec.quickActions.map((q) => (
          <button key={q} disabled={disabled} onClick={() => onRun(q)} className="rounded border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground disabled:opacity-40">{q}</button>
        ))}
      </div>
    </div>
  );
}

function AgentRoster() {
  return (
    <div className="space-y-2">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">L'équipe</p>
      {SPECIALISTS.map((s) => (
        <div key={s.id} className="rounded-md border border-border bg-card p-2.5">
          <p className="text-sm font-medium">{s.name}</p>
          <p className="mt-1 text-xs text-muted-foreground">{s.focus}</p>
        </div>
      ))}
    </div>
  );
}

function AgentsWorkbench() {
  const bp = useStudio((s) => s.blueprint);
  const assets = useMemo(() => allAssets(bp), [bp]);
  const [assetId, setAssetId] = useState(assets[0]?.id ?? "");
  const [custom, setCustom] = useState("");
  const refine = useRefine();
  const asset = assets.find((a) => a.id === assetId) ?? assets[0];
  if (!asset) return <p className="text-sm text-muted-foreground">Aucun asset.</p>;
  const locked = asset.status === "validated";
  const specs = specialistsFor(asset.kind);
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="agent-asset" className="mb-1.5 block text-xs font-medium text-muted-foreground">Asset ciblé</label>
        <select id="agent-asset" value={asset.id} onChange={(e) => setAssetId(e.target.value)} className="w-full rounded-md border border-input bg-card px-2 py-2 text-sm">
          {assets.map((a) => <option key={a.id} value={a.id}>{a.name}{a.status === "validated" ? " (validé)" : ""}</option>)}
        </select>
        {locked && <p className="mt-1 text-xs text-warning">Asset validé : déverrouille-le dans son onglet pour le modifier.</p>}
      </div>
      <Button className="w-full" disabled={locked || refine.isPending} onClick={() => refine.mutate({ asset, mode: "specialist", specialistId: "streaming", request: "Passe de micro-polissage mobile automatique : 60 FPS sur smartphone" })}>
        <Wand2 /> {refine.isPending ? "Passe en cours…" : "Passe de micro-polissage mobile"}
      </Button>
      {specs.map((s) => <SpecialistQuick key={s.id} spec={s} asset={asset} disabled={locked || refine.isPending} onRun={(r) => refine.mutate({ asset, mode: "specialist", specialistId: s.id, request: r })} />)}
      <div className="rounded-md border border-border bg-card p-3">
        <label htmlFor="agent-custom" className="mb-1.5 block text-xs font-medium text-muted-foreground">Consigne libre à l'agent principal</label>
        <Textarea id="agent-custom" rows={2} value={custom} onChange={(e) => setCustom(e.target.value)} disabled={locked} className="resize-none text-sm" />
        <Button size="sm" className="mt-2 w-full" disabled={locked || custom.trim().length < 2 || refine.isPending} onClick={() => { const first = specs[0]; refine.mutate({ asset, mode: "specialist", request: custom.trim(), ...(first ? { specialistId: first.id } : {}) }); }}>Envoyer</Button>
      </div>
    </div>
  );
}

function BuildSteps({ adapter, bp }: { adapter: IzGEngineAdapter | null; bp: ProjectBlueprint }) {
  const plan = useStudio((s) => s.plan);
  const { setStep, resetPlan } = useStudio.getState();
  useEffect(() => {
    if (!adapter) return;
    adapter.resetWorld();
    void adapter.inspectAsset(null);
    resetPlan();
  }, [adapter]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (idx: number) => {
    const step = plan.steps[idx];
    if (!adapter || !step) return;
    const validated = toValidated(bp).filter((v) => step.kinds.includes(v.kind));
    if (!validated.length) {
      setStep(step.id, "done", ["Aucun asset validé : étape ignorée."]);
      return;
    }
    setStep(step.id, "running", []);
    try {
      const logs = await adapter.buildWorldStep(step, validated);
      setStep(step.id, "done", logs);
    } catch {
      setStep(step.id, "blocked", ["Échec de l'étape."]);
    }
  };

  return (
    <div className="space-y-2">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">Assemblage du monde</p>
      {plan.steps.map((s, i) => {
        const prevDone = i === 0 || plan.steps[i - 1]?.status === "done";
        return (
          <div key={s.id} className="rounded-md border border-border bg-card p-2.5">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <p className="truncate text-sm font-medium">{s.id}. {s.title}</p>
              <span className={`font-mono text-[10px] uppercase ${s.status === "done" ? "text-success" : s.status === "blocked" ? "text-warning" : "text-muted-foreground"}`}>{s.status}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{s.description}</p>
            {s.log.length > 0 && <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-muted-foreground">{s.log.map((l) => <li key={l}>› {l}</li>)}</ul>}
            <Button size="sm" variant="secondary" className="mt-2 w-full" disabled={!prevDone || s.status === "running" || s.status === "done"} onClick={() => void run(i)}>
              {s.status === "running" ? "Construction…" : `Lancer l'étape ${s.id}`}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

function BuildSummary({ bp }: { bp: ProjectBlueprint }) {
  const v = toValidated(bp);
  return (
    <div className="space-y-3">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">Assets validés ({v.length})</p>
      {v.length === 0 && <p className="text-sm text-muted-foreground">Valide des assets dans les onglets pour alimenter le moteur.</p>}
      {v.map((a) => (
        <div key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-sm">
          <span className="size-3 rounded-full" style={{ background: a.pbr.color }} />
          <span className="truncate">{a.name} <span className="text-xs text-muted-foreground">· {a.category}</span></span>
        </div>
      ))}
      <Button className="w-full" variant="outline" onClick={() => exportManifest(bp)}><Download /> Exporter la config JSON du projet</Button>
    </div>
  );
}

const CLIPS: AnimationClipName[] = ["Idle", "Walk", "Run", "Jump", "Drive"];

function ViewportBar({ adapter, playing, setPlaying }: { adapter: IzGEngineAdapter | null; playing: boolean; setPlaying: (b: boolean) => void }) {
  const [quality,setQuality]=useState<"mobile"|"high"|"ultra">("high");
  const [exposure,setExposure]=useState(1.05);
  useEffect(()=>adapter?.setRenderQuality(quality,exposure),[adapter,quality,exposure]);
  const tab = useStudio((s) => s.tab);
  const cat = useStudio((s) => s.blueprint?.categories.find((c) => c.id === tab));
  const showClips = cat?.kind === "character";
  const start = (mode: "character" | "vehicle") => {
    if (!adapter) return;
    if (adapter.startPlaytest(mode)) { setPlaying(true); toast.info("Mode test : ZQSD / flèches, Espace = saut, Maj = boost"); }
    else toast.warning("Rien à piloter pour l'instant.");
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Qualité graphique" value={quality} onChange={e=>setQuality(e.target.value as "mobile"|"high"|"ultra")} className="max-w-full rounded border border-input bg-background p-1 text-xs"><option value="mobile">PBR · Mobile</option><option value="high">PBR · Haute qualité</option><option value="ultra">PBR · Ultra / ombres 4K</option></select>
      <label className="flex items-center gap-1 text-xs text-muted-foreground">Exposition<input aria-label="Exposition" type="range" min=".4" max="2" step=".05" className="w-20 accent-primary" value={exposure} onChange={e=>setExposure(Number(e.target.value))}/></label>
      {showClips && CLIPS.map((c) => <Button key={c} size="sm" variant="ghost" className="font-mono text-xs" onClick={() => adapter?.setAnimation(c)}>{c}</Button>)}
      <div className="ml-auto flex gap-2">
        {playing ? (
          <Button size="sm" variant="secondary" onClick={() => { adapter?.stopPlaytest(); setPlaying(false); }}><Square /> Arrêter le test</Button>
        ) : (
          <>
            <Button size="sm" variant="secondary" onClick={() => start("character")}><Play /> Tester à pied</Button>
            <Button size="sm" variant="secondary" onClick={() => start("vehicle")}><Gamepad2 /> Tester en voiture</Button>
          </>
        )}
      </div>
    </div>
  );
}
