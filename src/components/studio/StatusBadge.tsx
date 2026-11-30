import type { AssetStatus } from "@/engine-bridge/EngineTypes";

const MAP: Record<AssetStatus, [string, string]> = {
  draft: ["Brouillon", "border-border text-muted-foreground"],
  correction_requested: ["Correction demandée", "border-warning/50 bg-warning/10 text-warning"],
  validated: ["Validé pour le moteur", "border-success/50 bg-success/10 text-success"],
};

export function StatusBadge({ status }: { status: AssetStatus }) {
  const [label, cls] = MAP[status];
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>;
}
