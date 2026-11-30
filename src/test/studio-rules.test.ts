import { describe, expect, it } from "vitest";
import {
  buildBlueprint,
  defaultParams,
  buildManifest,
  emptyPlan,
  applyChanges,
} from "@/engine-bridge/blueprint";
import { rankCatalog, RESEARCH_MIN_MS } from "@/lib/studio/asset-catalog";
import { partialReply } from "@/lib/studio/chat-contract";
import { getThreads, createThread, putThread } from "@/lib/studio/chat-history";
describe("Requested studio rules", () => {
  it("researches assets for at least one minute", () =>
    expect(RESEARCH_MIN_MS).toBeGreaterThanOrEqual(60_000));
  it("new projects never contain a basic low-poly model", () => {
    const p = buildBlueprint("Réalisme", "Ville", [
      { name: "Autos", kind: "vehicle", assets: [{ name: "Sport", prompt: "réaliste" }] },
    ]);
    expect(p.categories[0]?.assets[0]?.glbUrl).toBeNull();
  });
  it("ranks matching realistic assets above unrelated objects", () => {
    const rows = rankCatalog(
      [
        { id: "chair", name: "Chair", tags: ["furniture"], score: 0 },
        { id: "barrel", name: "Barrel", tags: ["industrial"], score: 0 },
      ],
      "chaise réaliste",
    );
    expect(rows[0]?.id).toBe("chair");
  });
  it("keeps separate discussion histories after reload", () => {
    localStorage.clear();
    const a = createThread("project");
    const b = createThread("project");
    putThread({
      ...a,
      messages: [{ id: "a", role: "user", parts: [{ type: "text", text: "Forêt" }] }],
    });
    putThread({
      ...b,
      messages: [{ id: "b", role: "user", parts: [{ type: "text", text: "Ville" }] }],
    });
    expect(getThreads().find((t) => t.id === a.id)?.messages[0]?.parts[0]).toEqual({
      type: "text",
      text: "Forêt",
    });
    expect(getThreads().find((t) => t.id === b.id)?.messages[0]?.parts[0]).toEqual({
      type: "text",
      text: "Ville",
    });
  });
  it("applies AI changes without changing unrelated physics", () => {
    const p = defaultParams("vehicle");
    const next = applyChanges(p, "#abcdef", null, [{ key: "shape.length", value: 0.6 }]);
    expect(next.shape.length).toBe(0.6);
    expect(next.vehicle?.mass).toBe(p.vehicle?.mass);
    expect(p.shape.length).toBe(1);
  });
  it("extracts streamed reply text without exposing action JSON", () =>
    expect(partialReply('{"reply":"Bonjour\\nmonde","actions":')).toBe("Bonjour\nmonde"));
  it("exports the validated model, not an obsolete preview", () => {
    const p = buildBlueprint("Réalisme", "Ville", [
      { name: "Autos", kind: "vehicle", assets: [{ name: "Sport", prompt: "réaliste" }] },
    ]);
    const asset = p.categories[0]?.assets[0];
    if (!asset) throw new Error("asset missing");
    asset.glbUrl = "https://example.org/real.glb";
    asset.status = "validated";
    expect(buildManifest(p, emptyPlan()).validatedAssets[0]?.glbUrl).toBe(asset.glbUrl);
  });
});
