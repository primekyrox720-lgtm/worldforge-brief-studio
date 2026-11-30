import type { IzGModules } from "./IzGAdapter";

/**
 * Inject IZ-G_Engine here. Example:
 *   import { IzGEngine, MaterialFactory, RealisticHumanRig, VehicleController, CharacterController, WorldStreamer } from "iz-g-engine";
 *   export const engineModules: IzGModules = { MaterialFactory, RealisticHumanRig, VehicleController, CharacterController, WorldStreamer };
 * Providing IzGEngine (a full IzGEngineAdapter) replaces the default Three.js adapter entirely.
 */
export const engineModules: IzGModules = {};
