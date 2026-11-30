import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Boxes, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { analyzeBrief } from "@/lib/ai.functions";
import { GTA_EXAMPLE_BRIEF, GTA_EXAMPLE_SEEDS, buildBlueprint, parseBriefLocally } from "@/engine-bridge/blueprint";
import { useStudio } from "@/store/studio";
import { ProjectLibrary } from "./ProjectLibrary";

export function BriefScreen() {
  const [brief, setBrief] = useState("");
  const setBlueprint = useStudio((s) => s.setBlueprint);
  const analyze = useServerFn(analyzeBrief);
  const m = useMutation({
    mutationFn: async (text: string) => {
      const res = await analyze({ data: { brief: text } });
      if (res.result && res.result.categories.length) return buildBlueprint(res.result.projectName || "Projet sans titre", text, res.result.categories);
      toast.warning("IA indisponible : analyse locale par mots-clés utilisée.");
      return buildBlueprint("Projet sans titre", text, parseBriefLocally(text));
    },
    onSuccess: (bp) => setBlueprint(bp),
  });

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <Boxes className="size-5 text-primary" />
        <span className="font-mono text-sm font-semibold tracking-wider">PAZ_26</span>
        <span className="text-xs text-muted-foreground">Studio de création open-world</span>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-5 py-10">
        <div>
          <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-primary">Project Parser</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Décris ton jeu. Le studio s'organise.</h1>
          <p className="mt-2 text-muted-foreground">L'IA analyse ton brief et génère les départements d'assets nécessaires à ton monde ouvert.</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4 shadow-panel">
          <label htmlFor="brief" className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">Brief créatif</label>
          <Textarea
            id="brief"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            rows={6}
            placeholder="Un jeu d'action urbain en monde ouvert avec un héros, des policiers PNJ, des voitures de sport, des maisons, des routes en asphalte humide et une forêt…"
            className="resize-none border-border bg-input/40"
          />
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => {
                setBrief(GTA_EXAMPLE_BRIEF);
                setBlueprint(buildBlueprint("Neon Bay — GTA-like", GTA_EXAMPLE_BRIEF, GTA_EXAMPLE_SEEDS));
              }}
            >
              <Sparkles /> Charger un exemple GTA-like
            </Button>
            <Button disabled={brief.trim().length < 3 || m.isPending} onClick={() => m.mutate(brief.trim())}>
              <Wand2 /> {m.isPending ? "Analyse en cours…" : "Générer l'architecture du studio"}
            </Button>
          </div>
        </div>
        <ProjectLibrary />
      </main>
    </div>
  );
}
