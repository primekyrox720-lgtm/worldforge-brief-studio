<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Studio UI: one shared EngineViewport in src/components/studio/Studio.tsx; panels swap per tab. Why: a single WebGL context avoids remount costs on mobile.
- Index route is ssr:false. Why: the Three.js engine touches window on mount.
- Store project snapshots and converted model blobs in IndexedDB; recreate runtime URLs on restore. Why: browser blob URLs do not survive reloads.
- Use one shared adapter for manual modeling, imports, inspection and scene instances; run rigid-body simulation through StudioPhysics. Why: every source must share placement and collision behavior without another WebGL context.
- Chat threads have dedicated /chat/$threadId pages and local message history; stream gateway calls through a validated server route. Why: conversations must survive reloads without exposing credentials.
- Keep photo reconstruction labeled as relief/extrusion/profile estimation and wireframe inspection, never recovery of hidden image data. Why: a single photo cannot reveal occluded geometry.
- X-ray capture meshes use a traced contour or a contrast/alpha convex silhouette with an explicit depth, and exports strip inspection translucency. Why: inferred rear caps must remain honest estimates and usable solid assets.
- Analyze uploaded reference images with a validated server-side vision call; Hunyuan3D generation uses a fixed-origin Gradio streaming route and never substitutes procedural geometry on failure. Why: diagnostics and generated GLBs must represent real provider results without browser credentials or arbitrary URL proxying.
- The game preview renders saved scene instances through the shared adapter and restores controlled instance transforms after testing. Why: preview and placement must show the same world without adding another WebGL context.
