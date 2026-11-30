import type { SceneInstance } from "@/engine-bridge/EngineTypes";
import type * as Rapier from "@dimforge/rapier3d-compat";
export const GRAVITY = -9.81;
export const FIXED_TIMESTEP = 1 / 60;
export interface PhysicsShape {
  half: [number, number, number];
  center: [number, number, number];
  rotation: { x: number; y: number; z: number; w: number };
}
export class StudioPhysics {
  private api: typeof Rapier | null = null;
  private world: Rapier.World | null = null;
  private bodies = new Map<string, Rapier.RigidBody>();
  private accumulator = 0;
  async init() {
    const api = await import("@dimforge/rapier3d-compat");
    await api.init();
    this.api = api;
    this.reset();
  }
  reset() {
    this.world?.free();
    this.bodies.clear();
    this.accumulator = 0;
    if (this.api) {
      this.world = new this.api.World({ x: 0, y: GRAVITY, z: 0 });
      this.world.timestep = FIXED_TIMESTEP;
      const ground = this.world.createRigidBody(
        this.api.RigidBodyDesc.fixed().setTranslation(0, -0.1, 0),
      );
      this.world.createCollider(
        this.api.ColliderDesc.cuboid(200, 0.1, 200).setFriction(0.8),
        ground,
      );
    }
  }
  add(instance: SceneInstance, shape: PhysicsShape) {
    const api = this.api,
      w = this.world;
    if (!api || !w || instance.physics.mode === "none") return;
    const old = this.bodies.get(instance.id);
    if (old) w.removeRigidBody(old);
    const d = (
      instance.physics.mode === "dynamic" ? api.RigidBodyDesc.dynamic() : api.RigidBodyDesc.fixed()
    )
      .setTranslation(...instance.position)
      .setRotation(shape.rotation);
    if (instance.physics.mode === "dynamic")
      d.setCcdEnabled(true).setLinearDamping(0.08).setAngularDamping(0.15);
    const body = w.createRigidBody(d);
    const collider = api.ColliderDesc.cuboid(
      ...(shape.half.map((v) => Math.max(0.02, v)) as [number, number, number]),
    )
      .setTranslation(...shape.center)
      .setFriction(instance.physics.friction)
      .setRestitution(instance.physics.restitution);
    if (instance.physics.mode === "dynamic") collider.setMass(instance.physics.mass);
    w.createCollider(collider, body);
    this.bodies.set(instance.id, body);
  }
  step(
    dt: number,
    read: (
      id: string,
      p: { x: number; y: number; z: number },
      q: { x: number; y: number; z: number; w: number },
    ) => void,
  ) {
    if (!this.world) return;
    this.accumulator += Math.min(dt, 0.05);
    while (this.accumulator >= FIXED_TIMESTEP) {
      this.world.step();
      this.accumulator -= FIXED_TIMESTEP;
    }
    for (const [id, b] of this.bodies) if (b.isDynamic()) read(id, b.translation(), b.rotation());
  }
  translation(id: string) {
    return this.bodies.get(id)?.translation();
  }
  dispose() {
    this.world?.free();
    this.world = null;
    this.bodies.clear();
  }
}
