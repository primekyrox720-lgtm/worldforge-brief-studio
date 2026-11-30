import { describe, it, expect } from "vitest";
import { diagnosticSchema, generationSettings, imageRequestSchema, safeModelPath, gradioFrames, HF_SPACE } from "@/lib/studio/photo-contract";
describe("Photo diagnostic and generation rules", () => {
  it("accepts only uploaded JPG PNG WebP data, not external URLs", () => {
    for (const mime of ["jpeg", "png", "webp"]) expect(imageRequestSchema.safeParse({ image: `data:image/${mime};base64,YQ==`, detail: "high", removeBackground: true }).success).toBe(true);
    expect(imageRequestSchema.safeParse({ image: "https://example.com/image.jpg", detail: "high", removeBackground: true }).success).toBe(false);
    expect(imageRequestSchema.safeParse({ image: "data:image/svg+xml;base64,YQ==", detail: "high", removeBackground: true }).success).toBe(false);
  });
  it("requires all observed attributes and 2 or 3 actionable priorities", () => {
    const diagnostic = { observed: { object: "Vase", shape: "Arrondie", proportions: "Élancé", colors: "Vert", materials: ["Verre apparent"], view: "Face" }, lowPolyRisks: ["Arrière invisible"], missing: ["Vue arrière"], readiness: "Moyen", priorities: ["Photographier l’arrière", "Ajouter une vue latérale"], generationBrief: "Vase vert" };
    expect(diagnosticSchema.safeParse(diagnostic).success).toBe(true);
    expect(diagnosticSchema.safeParse({ ...diagnostic, priorities: ["Une seule"] }).success).toBe(false);
    expect(diagnosticSchema.safeParse({ ...diagnostic, observed: { object: "Vase" } }).success).toBe(false);
    expect(diagnosticSchema.safeParse({ ...diagnostic, readiness: "Garanti photoréaliste" }).success).toBe(false);
  });
  it("passes chosen detail and background options to the real generator", () => {
    expect(generationSettings({ detail: "high", removeBackground: false })).toEqual({ steps: 50, resolution: 384, removeBackground: false });
    expect(generationSettings({ detail: "standard", removeBackground: true })).toEqual({ steps: 30, resolution: 256, removeBackground: true });
  });
  it("only downloads GLBs from the fixed Hugging Face Space", () => {
    expect(safeModelPath(`${HF_SPACE}/file=/tmp/gradio/model.glb`)).toBe("/file=/tmp/gradio/model.glb");
    expect(() => safeModelPath("https://example.com/file=/secret.glb")).toThrow();
    expect(() => safeModelPath("/file=/tmp/key.txt")).toThrow();
    expect(() => safeModelPath("/file=https://example.com/model.glb")).toThrow();
  });
  it("buffers partial streamed results until the complete event arrives", () => {
    const a=gradioFrames('event: heartbeat\ndata: null\n\nevent: complete\ndata: [{"path":');
    expect(a.events).toEqual([{event:"heartbeat",data:"null"}]);
    const b=gradioFrames(a.rest+'"mesh.glb"}]\n\n');
    expect(b.events[0]?.event).toBe("complete");
    expect(JSON.parse(b.events[0]?.data ?? "null")).toEqual([{path:"mesh.glb"}]);
  });
});