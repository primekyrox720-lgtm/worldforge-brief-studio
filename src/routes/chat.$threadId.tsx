import { createFileRoute } from "@tanstack/react-router";
import { StudioChat } from "@/components/studio/StudioChat";
export const Route = createFileRoute("/chat/$threadId")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Paz_26 — Discussion avec le directeur de jeu" },
      {
        name: "description",
        content:
          "Discussions IA par projet : intentions créatives, propositions et réglages du jeu.",
      },
      { property: "og:title", content: "Paz_26 — Directeur de jeu IA" },
      {
        property: "og:description",
        content: "Affiner son projet 3D avec le directeur de jeu Paz_26.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ChatRoute,
});
function ChatRoute() {
  const { threadId } = Route.useParams();
  return <StudioChat key={threadId} threadId={threadId} />;
}
