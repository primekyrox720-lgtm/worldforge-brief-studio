import { useEffect, useRef, useState } from "react";
import { FolderOpen, Upload, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  deleteProject,
  importProject,
  listProjects,
  loadProject,
  type LocalProject,
} from "@/lib/studio/local-projects";
import { useStudio } from "@/store/studio";
export function ProjectLibrary() {
  const [projects, setProjects] = useState<LocalProject[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reload = () =>
    listProjects()
      .then(setProjects)
      .catch(() => toast.error("Stockage local inaccessible."));
  useEffect(() => {
    void reload();
  }, []);
  const open = async (id: string) => {
    setBusy(true);
    try {
      useStudio.getState().restore(await loadProject(id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Projet illisible");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="border-t border-border pt-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          <FolderOpen className="size-4 text-primary" /> Mes projets
        </h2>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
          <Upload /> Importer .paz
        </Button>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        Sur cet appareil · sans compte. Effacer les données du navigateur efface les sauvegardes.
      </p>
      <input
        ref={input}
        type="file"
        accept=".paz,.zip"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setBusy(true);
          try {
            useStudio.getState().restore(await importProject(f));
            toast.success("Projet restauré");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Archive invalide");
          } finally {
            setBusy(false);
            e.target.value = "";
          }
        }}
      />
      {projects.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">Aucun projet enregistré.</p>
      ) : (
        <div className="space-y-2">
          {projects.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-2 rounded-md border border-border bg-card p-3"
            >
              <Button
                variant="ghost"
                className="h-auto min-w-0 flex-1 justify-start text-left"
                disabled={busy}
                onClick={() => void open(p.id)}
              >
                <FolderOpen />
                <span className="truncate">{p.blueprint.name}</span>
              </Button>
              <span className="hidden text-xs text-muted-foreground sm:inline">
                {new Date(p.updatedAt).toLocaleDateString("fr")}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Supprimer ${p.blueprint.name}`}
                disabled={busy}
                onClick={async () => {
                  if (!window.confirm(`Supprimer « ${p.blueprint.name} » de cet appareil ?`))
                    return;
                  try {
                    await deleteProject(p.id);
                    await reload();
                  } catch {
                    toast.error("Suppression impossible.");
                  }
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
