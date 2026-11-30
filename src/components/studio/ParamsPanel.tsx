import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ALL_ANIMATIONS, type AssetItem, type AssetParams } from "@/engine-bridge/EngineTypes";

function Num({ label, value, min, max, step, unit, onChange, disabled }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void; disabled: boolean }) {
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono">{Number.isInteger(step) ? value : value.toFixed(2)}{unit}</span>
      </div>
      <Slider disabled={disabled} value={[value]} min={min} max={max} step={step} onValueChange={(v) => onChange(v[0] ?? value)} />
    </div>
  );
}

export function ParamsPanel({ asset, onChange }: { asset: AssetItem; onChange: (p: AssetParams) => void }) {
  const p = asset.params;
  const locked = asset.status === "validated";
  const set = (fn: (d: AssetParams) => void) => {
    const n = structuredClone(p);
    fn(n);
    onChange(n);
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {(["color", "secondaryColor"] as const).map((k) => (
          <label key={k} className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="color" disabled={locked} value={p[k]} onChange={(e) => set((d) => (d[k] = e.target.value))} className="size-7 cursor-pointer rounded border border-border bg-transparent" />
            {k === "color" ? "Primaire" : "Secondaire"}
          </label>
        ))}
      </div>
      <Num disabled={locked} label="Longueur" value={p.shape.length} min={0.4} max={2} step={0.01} unit="×" onChange={(v) => set((d) => (d.shape.length = v))} />
      <Num disabled={locked} label="Largeur" value={p.shape.width} min={0.4} max={2} step={0.01} unit="×" onChange={(v) => set((d) => (d.shape.width = v))} />
      <Num disabled={locked} label="Hauteur" value={p.shape.height} min={0.4} max={2} step={0.01} unit="×" onChange={(v) => set((d) => (d.shape.height = v))} />

      {p.character && (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="flex gap-2">
            {(["player", "npc"] as const).map((r) => (
              <button key={r} disabled={locked} onClick={() => set((d) => (d.character!.role = r))} className={`flex-1 rounded border px-2 py-1 text-xs ${p.character!.role === r ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground"}`}>
                {r === "player" ? "Joueur" : "PNJ"}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <Label className="text-xs">Rig humain réaliste</Label>
            <Switch disabled={locked} checked={p.character.realisticRig} onCheckedChange={(v) => set((d) => (d.character!.realisticRig = v))} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {ALL_ANIMATIONS.map((a) => (
              <label key={a} className="flex items-center gap-2 text-xs">
                <Checkbox disabled={locked} checked={p.character!.animations.includes(a)} onCheckedChange={(v) => set((d) => (d.character!.animations = v ? [...d.character!.animations, a] : d.character!.animations.filter((x) => x !== a)))} />
                {a}
              </label>
            ))}
          </div>
        </div>
      )}
      {p.vehicle && (
        <div className="space-y-3 border-t border-border pt-3">
          <Num disabled={locked} label="Masse" value={p.vehicle.mass} min={300} max={6000} step={10} unit=" kg" onChange={(v) => set((d) => (d.vehicle!.mass = v))} />
          <Num disabled={locked} label="Vitesse max" value={p.vehicle.maxSpeed} min={40} max={420} step={1} unit=" km/h" onChange={(v) => set((d) => (d.vehicle!.maxSpeed = v))} />
          <Num disabled={locked} label="Hauteur de suspension" value={p.vehicle.suspensionHeight} min={0.05} max={0.6} step={0.01} unit=" m" onChange={(v) => set((d) => (d.vehicle!.suspensionHeight = v))} />
          <Num disabled={locked} label="Adhérence" value={p.vehicle.grip} min={0} max={1} step={0.01} onChange={(v) => set((d) => (d.vehicle!.grip = v))} />
        </div>
      )}
      {p.surface && (
        <div className="space-y-3 border-t border-border pt-3">
          <Num disabled={locked} label="Rugosité PBR" value={p.surface.roughness} min={0} max={1} step={0.01} onChange={(v) => set((d) => (d.surface!.roughness = v))} />
          <Num disabled={locked} label="Reflets" value={p.surface.reflectivity} min={0} max={1} step={0.01} onChange={(v) => set((d) => (d.surface!.reflectivity = v))} />
          <Num disabled={locked} label="Humidité" value={p.surface.wetness} min={0} max={1} step={0.01} onChange={(v) => set((d) => (d.surface!.wetness = v))} />
          <Num disabled={locked} label="Friction" value={p.surface.friction} min={0} max={1} step={0.01} onChange={(v) => set((d) => (d.surface!.friction = v))} />
          <Num disabled={locked} label="Taille de tuile" value={p.surface.tileSize} min={0.5} max={20} step={0.5} unit=" m" onChange={(v) => set((d) => (d.surface!.tileSize = v))} />
        </div>
      )}
      {p.placement && (
        <div className="space-y-3 border-t border-border pt-3">
          <Num disabled={locked} label="Échelle" value={p.placement.scale} min={0.2} max={5} step={0.05} unit="×" onChange={(v) => set((d) => (d.placement!.scale = v))} />
          <Num disabled={locked} label="Densité" value={p.placement.density} min={0} max={1} step={0.01} onChange={(v) => set((d) => (d.placement!.density = v))} />
          <div className="flex items-center justify-between">
            <Label className="text-xs">Collisions activées</Label>
            <Switch disabled={locked} checked={p.placement.collisions} onCheckedChange={(v) => set((d) => (d.placement!.collisions = v))} />
          </div>
        </div>
      )}
    </div>
  );
}
