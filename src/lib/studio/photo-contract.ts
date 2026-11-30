import { z } from "zod";

export const photoOptionsSchema = z.object({
  detail: z.enum(["standard", "high"]),
  removeBackground: z.boolean(),
});
export type PhotoOptions = z.infer<typeof photoOptionsSchema>;
export const diagnosticSchema = z.object({
  observed: z.object({ object: z.string(), shape: z.string(), proportions: z.string(), colors: z.string(), materials: z.array(z.string()), view: z.string() }),
  lowPolyRisks: z.array(z.string()).min(1).max(8),
  missing: z.array(z.string()).min(1).max(8),
  readiness: z.enum(["Faible", "Moyen", "Bon"]),
  priorities: z.array(z.string()).min(2).max(3),
  generationBrief: z.string(),
});
export type PhotoDiagnostic = z.infer<typeof diagnosticSchema>;
export const imageRequestSchema = photoOptionsSchema.extend({
  image: z.string().max(6_000_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
});
export const HF_SPACE = "https://tencent-hunyuan3d-2.hf.space";
export function safeModelPath(value: string): string {
  const url = new URL(value, HF_SPACE);
  if (url.origin !== HF_SPACE || !url.pathname.startsWith("/file=") || !url.pathname.toLowerCase().endsWith(".glb") || url.search || url.hash)
    throw new Error("Fichier GLB externe non autorisé.");
  return url.pathname;
}
export function generationSettings(options: PhotoOptions) {
  return { steps: options.detail === "high" ? 50 : 30, resolution: options.detail === "high" ? 384 : 256, removeBackground: options.removeBackground };
}
export function gradioFrames(buffer: string) {
  const frames = buffer.replace(/\r\n/g, "\n").split("\n\n");
  const rest = frames.pop() ?? "";
  return { rest, events: frames.map(frame => ({
    event: frame.split("\n").find(l => l.startsWith("event:"))?.slice(6).trim() ?? "message",
    data: frame.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5).trim()).join("\n"),
  })) };
}