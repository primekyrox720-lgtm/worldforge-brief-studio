import { createFileRoute } from "@tanstack/react-router";
import { BriefScreen } from "@/components/studio/BriefScreen";
import { Studio } from "@/components/studio/Studio";
import { useStudio, startAutosave } from "@/store/studio";
import { useEffect } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Paz_26 — Studio open-world 3D" },
      { name: "description", content: "Décris ton jeu : l'IA organise ton studio 3D en monde ouvert, assets, agents spécialistes et assemblage du monde." },
      { property: "og:title", content: "Paz_26 — Studio open-world 3D" },
      { property: "og:description", content: "Studio modulaire de création de jeux 3D en monde ouvert, assisté par IA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const bp = useStudio((s) => s.blueprint);
  useEffect(() => startAutosave(() => toast.error("Sauvegarde impossible : vérifie l’espace disponible dans ton navigateur.")), []);
  return bp ? <Studio /> : <BriefScreen />;
}
