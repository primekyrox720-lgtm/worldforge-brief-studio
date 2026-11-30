import { describe, expect, it } from "vitest";
import { StudioPhysics, FIXED_TIMESTEP } from "@/lib/studio/physics";
import type { SceneInstance } from "@/engine-bridge/EngineTypes";
describe("Real rigid-body physics", () => {
  it("drops a dynamic imported model and rests on the floor", async () => {
    const physics = new StudioPhysics();
    await physics.init();
    const i: SceneInstance = {
      id: "model",
      assetId: "imported",
      name: "Imported",
      position: [0, 4, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      physics: { mode: "dynamic", mass: 20, friction: 0.7, restitution: 0 },
    };
    physics.add(i, {
      half: [0.5, 0.5, 0.5],
      center: [0, 0.5, 0],
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
    for (let n = 0; n < 180; n++) physics.step(FIXED_TIMESTEP, () => {});
    expect(physics.translation("model")?.y).toBeLessThan(0.1);
    expect(physics.translation("model")?.y).toBeGreaterThan(-0.1);
    physics.dispose();
  });
  it("keeps a static building exactly where the creator placed it", async () => {
    const physics = new StudioPhysics();
    await physics.init();
    physics.add(
      {
        id: "house",
        assetId: "house",
        name: "House",
        position: [12, 5, -8],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        physics: { mode: "fixed", mass: 100, friction: 0.8, restitution: 0 },
      },
      { half: [2, 2, 2], center: [0, 2, 0], rotation: { x: 0, y: 0, z: 0, w: 1 } },
    );
    for (let n = 0; n < 60; n++) physics.step(FIXED_TIMESTEP, () => {});
    expect(physics.translation("house")).toEqual({ x: 12, y: 5, z: -8 });
    physics.dispose();
  });
});
