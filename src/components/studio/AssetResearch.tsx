import { useEffect, useRef, useState } from "react";
import { Search, Download, Square, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { allAssets, useStudio } from "@/store/studio";
import { makeAsset } from "@/engine-bridge/blueprint";
import { storeModel } from "@/lib/studio/local-projects";
import {
  fetchCatalog,
  rankCatalog,
  researchModels,
  downloadCatalogModel,
  type CatalogAsset,
} from "@/lib/studio/asset-catalog";
export function AssetResearch() {
  const bp = useStudio((s) => s.blueprint);
  const [query, setQuery] = useState(bp?.brief ?? "");
  const [items, setItems] = useState<CatalogAsset[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState("");
  const [target, setTarget] = useState("new");
  const [category, setCategory] = useState(bp?.categories[0]?.id ?? "");
  const [resolution, setResolution] = useState<"1k" | "2k" | "4k">("1k");
  const controller = useRef<AbortController | null>(null);
  const assets = allAssets(bp);
  useEffect(() => {
    const c = new AbortController();
    void fetchCatalog(c.signal)
      .then((list) => setItems(rankCatalog(list, bp?.brief ?? "").slice(0, 12)))
      .catch((e) => {
        if (!c.signal.aborted)
          toast.error(e instanceof Error ? e.message : "Catalogue indisponible");
      });
    return () => {
      c.abort();
      controller.current?.abort();
    };
  }, [bp?.createdAt]);
  const research = async () => {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    try {
      await researchModels(
        query,
        (list, text) => {
          setItems(list.slice(0, 30));
          setStatus(text);
        },
        c.signal,
      );
    } catch (e) {
      if (!c.signal.aborted) toast.error(e instanceof Error ? e.message : "Recherche impossible");
      else setStatus("Recherche interrompue — résultats conservés");
    } finally {
      setBusy(false);
    }
  };
  const add = async (item: CatalogAsset) => {
    setDownloading(item.id);
    const c = new AbortController();
    controller.current = c;
    try {
      const blob = await downloadCatalogModel(item.id, resolution, setStatus, c.signal);
      const existing = assets.find((a) => a.id === target);
      if (existing?.status === "validated")
        throw new Error("Déverrouille cet asset avant de le remplacer.");
      const cat = bp?.categories.find((c) => c.id === category);
      const a =
        existing ??
        (cat
          ? makeAsset(cat.id, cat.kind, item.name, `Modèle scanné ${item.name}, Poly Haven`)
          : null);
      if (!a) throw new Error("Choisis une catégorie.");
      const glbUrl = await storeModel(a.id, blob);
      const updated = {
        ...a,
        glbUrl,
        fileName: `${item.id}.glb`,
        params: { ...a.params, color: "#ffffff" },
        source: {
          origin: "catalog" as const,
          license: "CC0",
          url: `https://polyhaven.com/a/${item.id}`,
        },
      };
      if (existing) useStudio.getState().updateAsset(a.id, () => updated);
      else useStudio.getState().addAsset(updated);
      toast.success(`${item.name} intégré — textures et fichier enregistrés`);
    } catch (e) {
      if (!c.signal.aborted)
        toast.error(e instanceof Error ? e.message : "Téléchargement impossible");
    } finally {
      setDownloading("");
    }
  };
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">Assets réalistes</h2>
      <textarea
        aria-label="Recherche d’assets"
        className="w-full rounded border border-input bg-background p-2 text-sm"
        rows={3}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="flex gap-2">
        <Button
          className="flex-1"
          disabled={busy || !!downloading || !query.trim()}
          onClick={() => void research()}
        >
          <Search />
          {busy ? "Recherche en cours…" : "Recherche approfondie · 1 min"}
        </Button>
        {(busy || downloading) && (
          <Button
            size="icon"
            variant="outline"
            aria-label="Arrêter la recherche"
            onClick={() => controller.current?.abort()}
          >
            <Square />
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground" role="status">
        {status || "Poly Haven · modèles scannés · licence CC0"}
      </p>
      <select
        aria-label="Asset à remplacer"
        className="w-full rounded border border-input bg-background p-2 text-xs"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      >
        <option value="new">Ajouter un nouvel asset</option>
        {assets
          .filter((a) => a.status !== "validated")
          .map((a) => (
            <option key={a.id} value={a.id}>
              Remplacer : {a.name}
            </option>
          ))}
      </select>
      {target === "new" && (
        <select
          aria-label="Catégorie de l’asset"
          className="w-full rounded border border-input bg-background p-2 text-xs"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {bp?.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      <select
        aria-label="Résolution des textures"
        className="w-full rounded border border-input bg-background p-2 text-xs"
        value={resolution}
        onChange={(e) => setResolution(e.target.value as "1k" | "2k" | "4k")}
      >
        <option value="1k">Textures 1K · mobile</option>
        <option value="2k">Textures 2K · équilibré</option>
        <option value="4k">Textures 4K · haute mémoire</option>
      </select>
      <div className="space-y-2">
        {items.map((item) => (
          <div key={item.id} className="rounded-md border border-border p-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">{item.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {item.tags.slice(0, 3).join(" · ")}
                  {item.size ? ` · ${(item.size / 1e6).toFixed(1)} Mo` : ""}
                </p>
              </div>
              <Button
                size="icon"
                variant="outline"
                aria-label={`Intégrer ${item.name}`}
                title={`Intégrer ${item.name}`}
                disabled={busy || !!downloading}
                onClick={() => void add(item)}
              >
                {downloading === item.id ? <Download className="animate-pulse" /> : <Plus />}
              </Button>
            </div>
            <a
              className="mt-1 block text-xs text-primary"
              href={`https://polyhaven.com/a/${item.id}`}
              target="_blank"
              rel="noreferrer"
            >
              Source et licence CC0
            </a>
          </div>
        ))}
      </div>
      {!items.length && !busy && (
        <p className="text-sm text-muted-foreground">Aucun modèle trouvé.</p>
      )}
      <p className="text-xs text-warning">
        Ce catalogue ne couvre pas tous les véhicules, personnages ou bâtiments. Aucun modèle
        low-poly ne remplace un résultat manquant.
      </p>
    </div>
  );
}
