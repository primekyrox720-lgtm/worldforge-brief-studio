import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { HF_SPACE, imageRequestSchema, generationSettings, safeModelPath, gradioFrames } from "@/lib/studio/photo-contract";

const resultFile = z.object({ path: z.string(), url: z.string().nullish() });
function callerAllowed(request: Request) {
  const origin = request.headers.get("origin");
  return origin === new URL(request.url).origin && request.headers.get("x-paz-photo") === "1";
}
export const Route = createFileRoute("/api/public/photo-3d")({ server: { handlers: {
  GET: async ({ request }) => {
    // Fixed provider origin and GLB-only paths: never proxy arbitrary URLs.
    if (request.headers.get("x-paz-photo") !== "1") return new Response("Accès refusé", { status: 403 });
    try {
      const path = safeModelPath(new URL(request.url).searchParams.get("path") ?? "");
      const response = await fetch(`${HF_SPACE}${path}`, { redirect: "manual", signal: request.signal });
      if (!response.ok || !response.body) throw new Error("GLB indisponible");
      if (Number(response.headers.get("content-length") ?? 0) > 80_000_000) return new Response("Modèle trop volumineux", { status: 413 });
      return new Response(response.body, { headers: { "Content-Type": "model/gltf-binary", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    } catch { return new Response("Le GLB n’est plus disponible sur Hugging Face.", { status: 502 }); }
  },
  POST: async ({ request }) => {
    if (!callerAllowed(request)) return new Response("Origine refusée", { status: 403 });
    if (Number(request.headers.get("content-length") ?? 0) > 6_100_000) return new Response("Image trop volumineuse", { status: 413 });
    const raw = await request.text();
    if (raw.length > 6_100_000) return new Response("Image trop volumineuse", { status: 413 });
    let data: z.infer<typeof imageRequestSchema>;
    try { data = imageRequestSchema.parse(JSON.parse(raw)); } catch { return new Response("Image ou options invalides", { status: 400 }); }
    const abort = new AbortController();
    request.signal.addEventListener("abort", () => abort.abort(), { once: true });
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(out) {
        const emit = (event: unknown) => { if (!abort.signal.aborted) out.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); };
        try {
          emit({ type: "progress", message: "Envoi de l’image à Hugging Face…" });
          const encoded = data.image.split(",")[1];
          if (!encoded) throw new Error("Image vide");
          const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
          const mime = data.image.slice(5, data.image.indexOf(";"));
          const form = new FormData();
          form.append("files", new Blob([bytes], { type: mime }), `photo.${mime === "image/jpeg" ? "jpg" : mime.split("/")[1]}`);
          const upload = await fetch(`${HF_SPACE}/upload`, { method: "POST", body: form, signal: abort.signal, redirect: "manual" });
          if (!upload.ok) throw new Error("Upload refusé");
          const paths = z.array(z.string()).parse(await upload.json());
          const path = paths[0];
          if (!path) throw new Error("Image manquante");
          const options = generationSettings(data);
          // Hunyuan uses the image for appearance; no invented material/prompt control.
          const job = await fetch(`${HF_SPACE}/call/generation_all`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: [null, { path, meta: { _type: "gradio.FileData" } }, null, null, null, null, options.steps, 5, 1234, options.resolution, options.removeBackground, 8000, true] }), signal: abort.signal, redirect: "manual" });
          if (!job.ok) throw new Error("Générateur indisponible");
          const { event_id } = z.object({ event_id: z.string().regex(/^[a-zA-Z0-9_-]+$/) }).parse(await job.json());
          emit({ type: "progress", message: "File GPU Hugging Face · reconstruction et textures en cours…" });
          const events = await fetch(`${HF_SPACE}/call/generation_all/${event_id}`, { signal: abort.signal, redirect: "manual" });
          if (!events.ok || !events.body) throw new Error("File indisponible");
          const reader = events.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "", complete = false;
          try {
            while (true) {
              const chunk = await reader.read();
              buffer += decoder.decode(chunk.value, { stream: !chunk.done });
              if (chunk.done) buffer += "\n\n";
              const frames = gradioFrames(buffer); buffer = frames.rest;
              for (const frame of frames.events) {
                if (frame.event === "error") throw new Error("GPU quota ou calcul refusé");
                if (frame.event !== "complete") continue;
                const outputs = z.array(z.unknown()).parse(JSON.parse(frame.data));
                const textured = resultFile.safeParse(outputs[1]);
                const shape = resultFile.safeParse(outputs[0]);
                const file = textured.success ? textured.data : shape.success ? shape.data : null;
                if (!file) throw new Error("Aucun modèle retourné");
                const modelPath = safeModelPath(file.url ?? `${HF_SPACE}/file=${file.path}`);
                emit({ type: "done", path: modelPath, textured: textured.success }); complete = true;
              }
              if (complete || chunk.done) break;
            }
          } finally { await reader.cancel(); }
          if (!complete) throw new Error("Génération interrompue");
        } catch (error) {
          if (!abort.signal.aborted) {
            console.error("[photo-3d]", error instanceof Error ? error.message : "Échec");
            emit({ type: "error", message: "Hugging Face n’a pas livré de GLB (service ou quota GPU indisponible). Aucun modèle de substitution n’a été créé. Réessaie plus tard ou importe un .glb." });
          }
        } finally { if (!abort.signal.aborted) out.close(); }
      }, cancel() { abort.abort(); },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  },
} } });