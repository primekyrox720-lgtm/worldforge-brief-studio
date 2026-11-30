import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { refineAsset } from "@/lib/ai.functions";
import { applyChanges } from "@/engine-bridge/blueprint";
import type { AssetItem } from "@/engine-bridge/EngineTypes";
import { SPECIALISTS, type SpecialistId } from "@/engine-bridge/specialists";
import { useStudio } from "@/store/studio";

export interface RefineVars {
  asset: AssetItem;
  mode: "generate" | "correction" | "specialist";
  request: string;
  specialistId?: SpecialistId;
}

export function useRefine() {
  const fn = useServerFn(refineAsset);
  const { updateAsset, log } = useStudio.getState();
  return useMutation({
    mutationFn: async (v: RefineVars) => {
      const res = await fn({
        data: {
          mode: v.mode,
          ...(v.specialistId ? { specialistId: v.specialistId } : {}),
          assetName: v.asset.name,
          kind: v.asset.kind,
          prompt: v.asset.prompt,
          request: v.request || v.asset.prompt,
          params: v.asset.params as unknown as Record<string, unknown>,
        },
      });
      if (!res.result) throw new Error(res.error ?? "Erreur IA");
      return { v, r: res.result };
    },
    onSuccess: ({ v, r }) => {
      const spec = SPECIALISTS.find((s) => s.id === v.specialistId);
      updateAsset(v.asset.id, (a) => ({
        ...a,
        previousParams: structuredClone(a.params),
        params: applyChanges(a.params, r.color, r.secondaryColor, r.changes),
        status: v.mode === "correction" ? "correction_requested" : a.status === "validated" ? "validated" : "draft",
      }));
      const recs = r.recommendations.length ? ` — ${r.recommendations.join(" · ")}` : "";
      log(v.asset.id, {
        kind: v.mode === "generate" ? "generate" : "correction",
        request: spec ? `[${spec.short}] ${v.request}` : v.request || "Génération depuis le prompt",
        summary: r.summary + recs,
      });
      toast.success(spec ? `${spec.short} : passe appliquée` : "Asset mis à jour");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur IA"),
  });
}
