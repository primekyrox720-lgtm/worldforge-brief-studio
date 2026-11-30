import { describe, expect, it } from "vitest";
import { estimateSilhouette } from "@/lib/studio/photo-silhouette";
import { buildEstimatedVolume } from "@/lib/studio/modeling";
describe("Capture silhouette estimation", () => {
  it("uses visible alpha pixels, without inventing hidden image detail", () => {
    const pixels = new Uint8ClampedArray(5 * 5 * 4);
    for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) pixels[(y * 5 + x) * 4 + 3] = 255;
    expect(estimateSilhouette(pixels, 5, 5)).toEqual([[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]]);
  });
  it("detects contrast against the capture background", () => {
    const pixels = new Uint8ClampedArray(5 * 5 * 4).fill(255);
    for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) for (let c = 0; c < 3; c++) pixels[(y * 5 + x) * 4 + c] = 0;
    expect(estimateSilhouette(pixels, 5, 5)).toHaveLength(4);
  });
  it("requires a manual contour when the capture has no detectable silhouette", () => {
    expect(() => estimateSilhouette(new Uint8ClampedArray(100).fill(255), 5, 5)).toThrow("Silhouette indétectable");
  });
  it("generates a closed mesh with estimated rear caps and the selected thickness", () => {
    const geometry = buildEstimatedVolume([[0, 0], [1, 0], [1, 1], [0, 1]], 1, 0.3);
    const positions = geometry.getAttribute("position");
    const key = (i: number) => [positions.getX(i), positions.getY(i), positions.getZ(i)].map(v => v.toFixed(5)).join(",");
    const edges = new Map<string, number>();
    for (let i = 0; i < positions.count; i += 3) {
      for (const [a, b] of [[i, i + 1], [i + 1, i + 2], [i + 2, i]]) {
        if (a === undefined || b === undefined) throw new Error("Missing triangle");
        const edge = [key(a), key(b)].sort().join("|");
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
    }
    expect(edges.size).toBeGreaterThan(0);
    expect([...edges.values()].every(count => count === 2)).toBe(true);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.z).toBeCloseTo(-0.15);
    expect(geometry.boundingBox?.max.z).toBeCloseTo(0.15);
    geometry.dispose();
  });
});