/**
 * IzGAdapter — the single seam between the Paz_26 UI and a 3D engine.
 *
 * Default implementation: plain Three.js (ThreeDefaultAdapter).
 * To plug IZ-G_Engine in, pass your modules to createEngineAdapter({ ... }):
 *   - IzGEngine:        if it implements IzGEngineAdapter fully, every call is delegated to it.
 *   - MaterialFactory:  builds materials for procedural meshes.
 *   - RealisticHumanRig: builds character rigs (returns a THREE.Object3D).
 *   - CharacterController / VehicleController: drive the playtest target each frame.
 *   - WorldStreamer:    receives every object placed by buildWorldStep.
 * The UI never imports three.js directly; it only uses this interface.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { StudioPhysics } from "@/lib/studio/physics";
import { buildManualModel, buildPhotoModel, exportGLB, disposeObject, type ModelPart, type PhotoMode } from "@/lib/studio/modeling";
import type {
  AnimationClipName,
  AssetKind,
  AssetParams,
  PlaytestInput,
  ValidatedAssetItem,
  WorldBuildStep,
  SceneInstance,
} from "./EngineTypes";

export interface InspectableAsset {
  name: string;
  kind: AssetKind;
  glbUrl: string | null;
  params: AssetParams;
}

export type PlaytestMode = "character" | "vehicle";

export interface IzGEngineAdapter {
  mountViewport(container: HTMLElement): void;
  inspectAsset(asset: InspectableAsset | null): Promise<void>;
  setAnimation(clip: AnimationClipName): void;
  resetWorld(): void;
  buildWorldStep(step: WorldBuildStep, validatedAssets: ValidatedAssetItem[]): Promise<string[]>;
  startPlaytest(mode: PlaytestMode): boolean;
  stopPlaytest(): void;
  setInput(input: Partial<PlaytestInput>): void;
  dispose(): void;
  previewModel(parts: ModelPart[]): void;
  previewPhoto(url: string, depth: number, mode: PhotoMode, points: [number, number][]): Promise<void>;
  exportModel(): Promise<Blob>;
  setWireframe(enabled: boolean): void;
  sculpt(enabled: boolean, strength: number, radius: number): void;
  showInstances(instances: SceneInstance[], assets: { id: string; asset: InspectableAsset }[]): Promise<void>;
  selectInstance(id: string | null, mode: "translate" | "rotate" | "scale", onChange: (id: string, transform: Pick<SceneInstance, "position" | "rotation" | "scale">) => void): void;
  simulatePhysics(enabled: boolean): Promise<void>;
  setRenderQuality(quality: "mobile" | "high" | "ultra", exposure: number): void;
}

/* ---------- IZ-G module contracts (all optional) ---------- */
export interface IzGMaterialFactory {
  create(kind: AssetKind, look: Look, slot: "primary" | "secondary"): THREE.Material;
}
export interface IzGRealisticHumanRig {
  build(look: Look): THREE.Object3D;
}
export interface IzGMotionController {
  update(target: THREE.Object3D, input: PlaytestInput, dt: number, look: Look): void;
}
export interface IzGWorldStreamer {
  register(object: THREE.Object3D, meta: { step: number; assetId?: string }): void;
  clear?(): void;
}
export interface IzGModules {
  IzGEngine?: IzGEngineAdapter;
  MaterialFactory?: IzGMaterialFactory;
  RealisticHumanRig?: IzGRealisticHumanRig;
  CharacterController?: IzGMotionController;
  VehicleController?: IzGMotionController;
  WorldStreamer?: IzGWorldStreamer;
}

export function createEngineAdapter(modules: IzGModules = {}): IzGEngineAdapter {
  return modules.IzGEngine ?? new ThreeDefaultAdapter(modules);
}

/* ---------- normalized look ---------- */
export interface Look {
  name: string;
  color: string;
  secondaryColor: string;
  shape: { length: number; width: number; height: number };
  roughness: number;
  reflectivity: number;
  wetness: number;
  tileSize: number;
  suspensionHeight: number;
  maxSpeed: number;
  grip: number;
  scale: number;
  density: number;
  collisions: boolean;
  role: "player" | "npc";
}

function lookFromParams(name: string, p: AssetParams): Look {
  return {
    name,
    color: p.color,
    secondaryColor: p.secondaryColor,
    shape: p.shape,
    roughness: p.surface?.roughness ?? 0.6,
    reflectivity: p.surface?.reflectivity ?? 0.2,
    wetness: p.surface?.wetness ?? 0,
    tileSize: p.surface?.tileSize ?? 4,
    suspensionHeight: p.vehicle?.suspensionHeight ?? 0.18,
    maxSpeed: p.vehicle?.maxSpeed ?? 200,
    grip: p.vehicle?.grip ?? 0.8,
    scale: p.placement?.scale ?? 1,
    density: p.placement?.density ?? 0.5,
    collisions: p.placement?.collisions ?? true,
    role: p.character?.role ?? "npc",
  };
}

function lookFromValidated(v: ValidatedAssetItem): Look {
  return {
    name: v.name,
    color: v.pbr.color,
    secondaryColor: v.pbr.secondaryColor,
    shape: v.shape,
    roughness: v.pbr.roughness ?? 0.6,
    reflectivity: v.pbr.reflectivity ?? 0.2,
    wetness: v.pbr.wetness ?? 0,
    tileSize: v.pbr.tileSize ?? 4,
    suspensionHeight: v.physics.suspensionHeight ?? 0.18,
    maxSpeed: v.physics.maxSpeed ?? 200,
    grip: v.physics.grip ?? 0.8,
    scale: v.placement?.scale ?? 1,
    density: v.placement?.density ?? 0.5,
    collisions: v.physics.collisions ?? true,
    role: v.character?.role ?? "npc",
  };
}

/* ---------- procedural textures ---------- */
function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function surfaceTexture(look: Look, lanes: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  if (!g) throw new Error("Canvas indisponible");
  g.fillStyle = look.color;
  g.fillRect(0, 0, 256, 256);
  const r = rand(7);
  for (let i = 0; i < 2600; i++) {
    const v = Math.floor(r() * 60);
    g.fillStyle = `rgba(${v > 30 ? 255 : 0},${v > 30 ? 255 : 0},${v > 30 ? 255 : 0},${0.04 + r() * 0.06})`;
    g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2);
  }
  if (look.wetness > 0.3) {
    for (let i = 0; i < 14; i++) {
      g.fillStyle = `rgba(0,0,0,${0.12 * look.wetness})`;
      g.beginPath();
      g.ellipse(r() * 256, r() * 256, 10 + r() * 30, 5 + r() * 14, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (lanes) {
    g.fillStyle = look.secondaryColor;
    for (let y = 0; y < 256; y += 64) g.fillRect(124, y + 8, 8, 36);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function windowTexture(look: Look): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d");
  if (!g) throw new Error("Canvas indisponible");
  g.fillStyle = look.color;
  g.fillRect(0, 0, 128, 256);
  const r = rand(3);
  for (let y = 12; y < 250; y += 32)
    for (let x = 10; x < 120; x += 28) {
      g.fillStyle = r() > 0.7 ? "#f6d58a" : look.secondaryColor;
      g.fillRect(x, y, 16, 20);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* ---------- default adapter ---------- */
interface Rig {
  body: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
}

interface Agent {
  obj: THREE.Object3D;
  rig?: Rig;
  heading: number;
  speed: number;
  timer: number;
}

const TEMP_BOX = new THREE.Box3();

export class ThreeDefaultAdapter implements IzGEngineAdapter {
  private modules: IzGModules;
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.1, 800);
  private controls: OrbitControls | null = null;
  private clock = new THREE.Clock();
  private inspectGroup = new THREE.Group();
  private worldGroup = new THREE.Group();
  private grid: THREE.GridHelper;
  private loader = new GLTFLoader();
  private glbCache = new Map<string, Promise<THREE.Group & { animations: THREE.AnimationClip[] }>>();
  private mixers: THREE.AnimationMixer[] = [];
  private inspectMixer: THREE.AnimationMixer | null = null;
  private inspectClips: THREE.AnimationClip[] = [];
  private inspectRig: Rig | null = null;
  private clip: AnimationClipName = "Idle";
  private agents: Agent[] = [];
  private colliders: THREE.Box3[] = [];
  private worldHalf = 60;
  private frame = 0;
  private resizeObs: ResizeObserver | null = null;
  private inspectToken = 0;
  private editGroup = new THREE.Group();
  private transform: TransformControls | null = null;
  private physics = new StudioPhysics();
  private physicsReady: Promise<void> | null = null;
  private simulating = false;
  private editorInstances: SceneInstance[] = [];
  private editToken = 0;
  private wireframe = false;
  private sculptSettings = { enabled: false, strength: 0.04, radius: 0.25 };
  private sculptDown = false;
  private transformCallback: ((id: string, t: Pick<SceneInstance, "position" | "rotation" | "scale">) => void) | null = null;
  private renderSize: (() => void) | null = null;
  private environmentTarget: THREE.WebGLRenderTarget | null = null;
  private modelToken = 0;

  private playtest: { mode: PlaytestMode; target: THREE.Object3D; rig?: Rig; look: Look; speed: number; vy: number } | null = null;
  private players: { character?: { obj: THREE.Object3D; rig?: Rig; look: Look }; vehicle?: { obj: THREE.Object3D; look: Look } } = {};
  private input: PlaytestInput = { forward: 0, turn: 0, jump: false, boost: false };
  private keys = new Set<string>();

  constructor(modules: IzGModules = {}) {
    this.modules = modules;
    this.grid = new THREE.GridHelper(40, 40, 0x4b5563, 0x262b33);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.6;
  }

  mountViewport(container: HTMLElement) {
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    this.renderer = renderer;

    const bg = new THREE.Color("#15181d");
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg, 60, 220);

    // studio environment (local, no network)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color("#3a3f47");
    const panel = (color: string, intensity: number, pos: [number, number, number], s: [number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
      m.position.set(...pos);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    };
    panel("#ffffff", 3, [0, 8, 0], [10, 10]);
    panel("#ffd9b0", 1.6, [8, 2, 4], [6, 4]);
    panel("#9cc4ff", 1.4, [-8, 2, -3], [6, 4]);
    this.environmentTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.environmentTarget.texture;
    pmrem.dispose();
    disposeObject(envScene);

    const hemi = new THREE.HemisphereLight("#cfd8e6", "#1c1f24", 0.6);
    const key = new THREE.DirectionalLight("#fff1dc", 2.2);
    key.position.set(8, 14, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = sc.bottom = -30;
    sc.right = sc.top = 30;
    sc.far = 80;
    const rim = new THREE.DirectionalLight("#8fb4ff", 0.8);
    rim.position.set(-6, 5, -8);
    key.shadow.bias = -0.0001;
    key.shadow.normalBias = 0.02;
    this.scene.add(hemi, key, rim, this.grid, this.inspectGroup, this.worldGroup, this.editGroup);
    this.editGroup.visible = false;

    const floor = new THREE.Mesh(new THREE.CircleGeometry(20, 48), new THREE.ShadowMaterial({ opacity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = "studio-floor";
    this.scene.add(floor);

    this.camera.position.set(5, 3.2, 6);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 0.9, 0);
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.transform = new TransformControls(this.camera, renderer.domElement);
    this.transform.setSize(0.85);
    this.scene.add(this.transform.getHelper());
    this.transform.addEventListener("dragging-changed", e => { if (this.controls) this.controls.enabled = !e.value; });
    this.transform.addEventListener("mouseUp", () => {
      const obj = this.transform?.object;
      if (obj) this.transformCallback?.(obj.name, {position:obj.position.toArray(), rotation:[obj.rotation.x, obj.rotation.y, obj.rotation.z].map(v=>v*180/Math.PI) as [number,number,number], scale:obj.scale.toArray()});
    });
    renderer.domElement.addEventListener("pointerdown",this.onSculptDown);
    renderer.domElement.addEventListener("pointermove",this.onSculptMove);
    window.addEventListener("pointerup",this.onSculptUp);

    const resize = () => {
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    resize();
    this.renderSize = resize;
    this.resizeObs = new ResizeObserver(resize);
    this.resizeObs.observe(container);

    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    renderer.setAnimationLoop(this.tick);
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.playtest) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    if (e.type === "keydown") this.keys.add(k);
    else this.keys.delete(k);
  };

  private tick = () => {
    if (!this.renderer) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    for (const m of this.mixers) m.update(dt);
    this.inspectMixer?.update(dt);
    if (this.inspectRig) animateRig(this.inspectRig, this.clip, t);
    this.updateAgents(dt, t);
    if (this.playtest) this.updatePlaytest(dt, t);
    else this.controls?.update();
    if (this.simulating) this.physics.step(dt,(id,p,q)=>{const o=this.editGroup.getObjectByName(id);if(o){o.position.set(p.x,p.y,p.z);o.quaternion.set(q.x,q.y,q.z,q.w);}});
    this.renderer.render(this.scene, this.camera);
    if (++this.frame === 2 && this.container) this.container.dataset["sceneReady"] = "true";
  };

  /* ----- materials & meshes ----- */
  private mat(kind: AssetKind, look: Look, slot: "primary" | "secondary", extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
    const f = this.modules.MaterialFactory;
    if (f) return f.create(kind, look, slot);
    return new THREE.MeshStandardMaterial({ color: slot === "primary" ? look.color : look.secondaryColor, roughness: 0.55, metalness: 0.05, ...extra });
  }

  private buildProcedural(kind: AssetKind, look: Look): { obj: THREE.Object3D; rig?: Rig } {
    const s = look.shape;
    switch (kind) {
      case "character": {
        if (this.modules.RealisticHumanRig) return { obj: this.modules.RealisticHumanRig.build(look) };
        return buildHuman(look, (slot, extra) => this.mat(kind, look, slot, extra));
      }
      case "vehicle": {
        const g = new THREE.Group();
        const paint = this.mat(kind, look, "primary", { metalness: 0.6, roughness: 0.25, envMapIntensity: 1.4 } as Partial<THREE.MeshStandardMaterialParameters>);
        const dark = this.mat(kind, look, "secondary", { roughness: 0.5 });
        const glass = new THREE.MeshStandardMaterial({ color: "#1b2430", roughness: 0.05, metalness: 0.9 });
        const L = 4.2 * s.length, W = 1.85 * s.width, H = 0.6 * s.height, clearance = 0.25 + look.suspensionHeight;
        const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, L), paint);
        body.position.y = clearance + H / 2;
        const hood = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, H * 0.35, L * 0.3), paint);
        hood.position.set(0, clearance + H, L * 0.32);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.55 * s.height, L * 0.45), glass);
        cabin.position.set(0, clearance + H + 0.27 * s.height, -L * 0.06);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.06, L * 0.36), paint);
        roof.position.set(0, clearance + H + 0.56 * s.height, -L * 0.08);
        g.add(body, hood, cabin, roof);
        const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 22).rotateZ(Math.PI / 2);
        const tire = new THREE.MeshStandardMaterial({ color: "#111", roughness: 0.9 });
        const rim = new THREE.MeshStandardMaterial({ color: look.secondaryColor, metalness: 0.8, roughness: 0.3 });
        for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
          const w = new THREE.Mesh(wheelGeo, tire);
          w.position.set((x * W) / 2, 0.36, (z * L) / 3);
          const r = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 12).rotateZ(Math.PI / 2), rim);
          r.position.copy(w.position);
          g.add(w, r);
        }
        const lightMat = new THREE.MeshStandardMaterial({ color: "#fff", emissive: "#fff6d8", emissiveIntensity: 2 });
        const tailMat = new THREE.MeshStandardMaterial({ color: "#600", emissive: "#ff2020", emissiveIntensity: 1.5 });
        for (const x of [-1, 1]) {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.05), lightMat);
          hl.position.set(x * W * 0.32, clearance + H * 0.7, L / 2 + 0.01);
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.05), tailMat);
          tl.position.set(x * W * 0.32, clearance + H * 0.7, -L / 2 - 0.01);
          g.add(hl, tl);
        }
        if (/police/i.test(look.name)) {
          const bar = new THREE.Group();
          const red = new THREE.Mesh(new THREE.BoxGeometry(W * 0.3, 0.1, 0.25), new THREE.MeshStandardMaterial({ color: "#f00", emissive: "#f00", emissiveIntensity: 2 }));
          const blue = red.clone();
          blue.material = new THREE.MeshStandardMaterial({ color: "#04f", emissive: "#06f", emissiveIntensity: 2 });
          red.position.x = -W * 0.16;
          blue.position.x = W * 0.16;
          bar.add(red, blue);
          bar.position.set(0, clearance + H + 0.64 * s.height, -L * 0.08);
          g.add(bar);
        }
        return { obj: g };
      }
      case "ground": {
        const tex = surfaceTexture(look, /asphalte|route|road|rue/i.test(look.name));
        tex.repeat.set(12 / look.tileSize, 12 / look.tileSize);
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(12, 12),
          new THREE.MeshStandardMaterial({ map: tex, roughness: Math.max(0.04, look.roughness * (1 - look.wetness * 0.6)), metalness: look.reflectivity * 0.35, envMapIntensity: 0.6 + look.reflectivity * 1.6 }),
        );
        m.rotation.x = -Math.PI / 2;
        m.position.y = 0.01;
        m.receiveShadow = true;
        const g = new THREE.Group();
        g.add(m);
        // reference sphere to show reflections
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), new THREE.MeshStandardMaterial({ color: "#d9d9d9", metalness: 1, roughness: 0.1 }));
        ball.position.y = 0.5;
        ball.castShadow = true;
        g.add(ball);
        return { obj: g };
      }
      case "building": {
        const g = new THREE.Group();
        const tall = /immeuble|tour|building/i.test(look.name);
        const h = (tall ? 9 : 4) * s.height * look.scale, w = (tall ? 4 : 5) * s.width * look.scale, d = (tall ? 4 : 4.5) * s.length * look.scale;
        const tex = windowTexture(look);
        tex.repeat.set(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 3)));
        const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
        walls.position.y = h / 2;
        g.add(walls);
        if (!tall) {
          const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.75, 2 * look.scale, 4), this.mat("building", look, "secondary", { roughness: 0.7 }));
          roof.rotation.y = Math.PI / 4;
          roof.position.y = h + look.scale;
          g.add(roof);
        }
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.9 * look.scale, 1.9 * look.scale, 0.05), new THREE.MeshStandardMaterial({ color: "#3b2a1e" }));
        door.position.set(0, 0.95 * look.scale, d / 2 + 0.02);
        g.add(door);
        return { obj: g };
      }
      case "nature": {
        const g = new THREE.Group();
        const sc = look.scale;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * sc, 0.25 * sc, 2 * sc * s.height, 8), this.mat("nature", look, "secondary", { roughness: 0.9 }));
        trunk.position.y = sc * s.height;
        g.add(trunk);
        const leaf = this.mat("nature", look, "primary", { roughness: 0.8, flatShading: true });
        if (/pin|sapin|conif/i.test(look.name)) {
          for (let i = 0; i < 4; i++) {
            const c = new THREE.Mesh(new THREE.ConeGeometry((1.4 - i * 0.28) * sc * s.width, 1.6 * sc, 9), leaf);
            c.position.y = (1.6 + i * 0.9) * sc * s.height;
            g.add(c);
          }
        } else {
          const r = rand(11);
          for (let i = 0; i < 6; i++) {
            const c = new THREE.Mesh(new THREE.IcosahedronGeometry((0.8 + r() * 0.5) * sc * s.width, 1), leaf);
            c.position.set((r() - 0.5) * 1.6 * sc, (2.4 + r() * 1.2) * sc * s.height, (r() - 0.5) * 1.6 * sc);
            g.add(c);
          }
        }
        return { obj: g };
      }
      case "prop": {
        const g = new THREE.Group();
        if (/pluie|rain|météo|meteo|orage|neige/i.test(look.name)) {
          const n = 1500;
          const pos = new Float32Array(n * 3);
          const r = rand(5);
          for (let i = 0; i < n; i++) {
            pos[i * 3] = (r() - 0.5) * 10;
            pos[i * 3 + 1] = r() * 8;
            pos[i * 3 + 2] = (r() - 0.5) * 10;
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: "#9fb7d6", size: 0.05 }));
          pts.userData["rain"] = true;
          g.add(pts);
          const cloud = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 10), new THREE.MeshStandardMaterial({ color: look.color, roughness: 1, transparent: true, opacity: 0.85 }));
          cloud.scale.set(1.8, 0.5, 1.2);
          cloud.position.y = 8.5;
          g.add(cloud);
          return { obj: g };
        }
        const m = this.mat("prop", look, "primary", { metalness: 0.7, roughness: 0.35 });
        const sl = 0.7 * s.length * look.scale;
        const slide = new THREE.Mesh(new THREE.BoxGeometry(0.14 * look.scale, 0.16 * look.scale, sl), m);
        slide.position.y = 1.2;
        const grip = new THREE.Mesh(new THREE.BoxGeometry(0.12 * look.scale, 0.42 * look.scale * s.height, 0.16 * look.scale), this.mat("prop", look, "secondary", { roughness: 0.8 }));
        grip.position.set(0, 1.0, -sl * 0.3);
        grip.rotation.x = -0.25;
        g.add(slide, grip);
        g.scale.setScalar(2.5);
        g.position.y = -1.6;
        return { obj: g };
      }
    }
  }

  private loadGlb(url: string) {
    let p = this.glbCache.get(url);
    if (!p) {
      p = this.loader.loadAsync(url).then((gltf) => {
        const scene = gltf.scene as THREE.Group & { animations: THREE.AnimationClip[] };
        scene.animations = gltf.animations;
        return scene;
      });
      this.glbCache.set(url, p);
    }
    return p;
  }

  private async instantiate(kind: AssetKind, look: Look, glbUrl: string | null): Promise<{ obj: THREE.Object3D; rig?: Rig; mixer?: THREE.AnimationMixer; clips?: THREE.AnimationClip[] }> {
    if (glbUrl) {
      try {
        const src = await this.loadGlb(glbUrl);
        const obj = cloneSkinned(src);
        // Materials must be per-instance: edits never mutate the cached imported model.
        obj.traverse(c=>{if(c instanceof THREE.Mesh){const materials=Array.isArray(c.material)?c.material:[c.material];const cloned=materials.map(m=>{const copy=m.clone();if(copy instanceof THREE.MeshStandardMaterial){if(!copy.map)copy.color.set(look.color);copy.roughness=look.roughness;copy.metalness=Math.max(copy.metalness,look.reflectivity*.3);copy.envMapIntensity=1.2;}return copy;});c.material=Array.isArray(c.material)?cloned:cloned[0]??c.material;}});
        normalize(obj, kind, look);
        const wrapper = new THREE.Group();
        wrapper.add(obj);
        const clips = src.animations;
        const mixer = clips.length ? new THREE.AnimationMixer(obj) : undefined;
        return mixer ? { obj: wrapper, mixer, clips } : { obj: wrapper };
      } catch (err) {
        console.warn("[IzGAdapter] GLB failed", err);
        throw new Error("Impossible de charger le modèle 3D : vérifie le fichier et ses textures.");
      }
    }
    throw new Error("Importe, modélise ou télécharge un vrai modèle avant de l’assembler.");
  }

  /* ----- inspection ----- */
  async inspectAsset(asset: InspectableAsset | null) {
    const token = ++this.inspectToken;
    this.transform?.detach();
    this.editGroup.visible=false;
    this.inspectGroup.visible=true;
    this.worldGroup.visible=false;
    this.grid.visible=true;
    if (!asset || !asset.glbUrl) {
      this.clearInspect();
      return;
    }
    const look = lookFromParams(asset.name, asset.params);
    const res = await this.instantiate(asset.kind, look, asset.glbUrl);
    if (token !== this.inspectToken) return;
    this.clearInspect();
    shadowAll(res.obj);
    this.inspectGroup.add(res.obj);
    this.inspectRig = res.rig ?? null;
    this.inspectMixer = res.mixer ?? null;
    this.inspectClips = res.clips ?? [];
    this.setAnimation(this.clip);
    this.inspectGroup.visible = true;
    this.worldGroup.visible = false;
    this.grid.visible = true;
    this.setWireframe(this.wireframe);
    if (!this.playtest) this.frameObject(res.obj);
  }

  private clearInspect() {
    this.inspectGroup.clear();
    this.inspectMixer?.stopAllAction();
    this.inspectMixer = null;
    this.inspectRig = null;
    this.inspectClips = [];
  }

  private frameObject(obj: THREE.Object3D) {
    TEMP_BOX.setFromObject(obj);
    const size = TEMP_BOX.getSize(new THREE.Vector3());
    const center = TEMP_BOX.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 1);
    this.controls?.target.copy(center);
    this.camera.position.set(center.x + r * 1.1, center.y + r * 0.6, center.z + r * 1.4);
  }

  setAnimation(clip: AnimationClipName) {
    this.clip = clip;
    if (this.inspectMixer && this.inspectClips.length) {
      this.inspectMixer.stopAllAction();
      const found = this.inspectClips.find((c) => c.name.toLowerCase().includes(clip.toLowerCase())) ?? this.inspectClips[0];
      if (found) this.inspectMixer.clipAction(found).play();
    }
  }

  /* ----- world assembly ----- */
  resetWorld() {
    this.stopPlaytest();
    this.worldGroup.clear();
    this.mixers = [];
    this.agents = [];
    this.colliders = [];
    this.players = {};
    this.modules.WorldStreamer?.clear?.();
  }

  previewModel(parts:ModelPart[]) {
    ++this.modelToken; ++this.inspectToken;
    this.clearInspect();this.transform?.detach();this.inspectGroup.visible=true;this.worldGroup.visible=false;this.editGroup.visible=false;this.grid.visible=true;
    this.inspectGroup.add(buildManualModel(parts));this.setWireframe(this.wireframe);
    if(parts.length)this.frameObject(this.inspectGroup);
  }
  async previewPhoto(url:string,depth:number,mode:PhotoMode,points:[number,number][]) {
    const token=++this.modelToken;const obj=await buildPhotoModel(url,depth,mode,points);if(token!==this.modelToken){disposeObject(obj);return;}
    ++this.inspectToken;this.clearInspect();this.transform?.detach();this.inspectGroup.visible=true;this.worldGroup.visible=false;this.editGroup.visible=false;this.grid.visible=true;this.inspectGroup.add(obj);this.setWireframe(this.wireframe);this.frameObject(obj);
  }
  async exportModel(){
    // Inspection translucency must never become the exported asset material.
    const copy=this.inspectGroup.clone(true);
    const materials:THREE.Material[]=[];
    copy.traverse(c=>{if(c instanceof THREE.Mesh){
      const clones=(Array.isArray(c.material)?c.material:[c.material]).map((material:THREE.Material)=>{
        const m=material.clone();materials.push(m);
        if(m instanceof THREE.MeshStandardMaterial){m.wireframe=false;m.transparent=false;m.opacity=1;m.depthWrite=true;}
        return m;
      });
      c.material=Array.isArray(c.material)?clones:clones[0]??c.material;
    }});
    try{return await exportGLB(copy);}finally{materials.forEach(m=>m.dispose());}
  }
  setWireframe(enabled:boolean){this.wireframe=enabled;this.inspectGroup.traverse(c=>{if(c instanceof THREE.Mesh){const ms=Array.isArray(c.material)?c.material:[c.material];for(const m of ms)if(m instanceof THREE.MeshStandardMaterial){m.wireframe=enabled;m.transparent=enabled;m.opacity=enabled?.35:1;m.depthWrite=!enabled;}}});}
  sculpt(enabled:boolean,strength:number,radius:number){this.sculptSettings={enabled,strength,radius};if(this.controls)this.controls.enabled=!enabled;}
  private onSculptDown=(e:PointerEvent)=>{if(this.sculptSettings.enabled){this.sculptDown=true;this.onSculptMove(e);}};
  private onSculptUp=()=>{this.sculptDown=false;};
  private onSculptMove=(e:PointerEvent)=>{if(!this.sculptDown||!this.sculptSettings.enabled||!this.renderer)return;const rect=this.renderer.domElement.getBoundingClientRect();const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),this.camera);const hit=ray.intersectObjects(this.inspectGroup.children,true)[0];if(!hit||!(hit.object instanceof THREE.Mesh))return;const mesh=hit.object;const pos=mesh.geometry.getAttribute("position");const normal=hit.face?.normal??new THREE.Vector3(0,0,1);const local=mesh.worldToLocal(hit.point.clone());const v=new THREE.Vector3();for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i);const d=v.distanceTo(local);if(d<this.sculptSettings.radius){v.addScaledVector(normal,this.sculptSettings.strength*(1-d/this.sculptSettings.radius));pos.setXYZ(i,v.x,v.y,v.z);}}pos.needsUpdate=true;mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();};
  async showInstances(instances:SceneInstance[],assets:{id:string;asset:InspectableAsset}[]){
    const token=++this.editToken; ++this.inspectToken;this.stopPlaytest();this.simulating=false;this.transform?.detach();this.inspectGroup.visible=false;this.worldGroup.visible=false;this.editGroup.visible=true;this.grid.visible=true;
    const group=new THREE.Group();
    for(const inst of instances){const a=assets.find(x=>x.id===inst.assetId);if(!a?.asset.glbUrl)continue;const r=await this.instantiate(a.asset.kind,lookFromParams(a.asset.name,a.asset.params),a.asset.glbUrl);const root=new THREE.Group();root.name=inst.id;root.userData['kind']=a.asset.kind;root.userData['look']=lookFromParams(a.asset.name,a.asset.params);root.add(r.obj);root.position.fromArray(inst.position);root.rotation.set(...inst.rotation.map(v=>v*Math.PI/180) as [number,number,number]);root.scale.fromArray(inst.scale);shadowAll(root);group.add(root);}
    if(token!==this.editToken)return;
    this.editGroup.clear();this.editGroup.add(...[...group.children]);this.editorInstances=structuredClone(instances);
    this.colliders=[];
    for(const inst of instances){const object=this.editGroup.getObjectByName(inst.id);if(object&&inst.physics.mode!=="none"&&object.userData['kind']!=="character"&&object.userData['kind']!=="vehicle"&&object.userData['kind']!=="ground")this.colliders.push(new THREE.Box3().setFromObject(object));}
    if(this.frame<5||this.camera.position.length()<15)this.camera.position.set(12,10,12);
    this.controls?.target.set(0,1,0);
  }
  selectInstance(id:string|null,mode:"translate"|"rotate"|"scale",onChange:(id:string,t:Pick<SceneInstance,"position"|"rotation"|"scale">)=>void){this.transformCallback=onChange;this.transform?.setMode(mode);const obj=id?this.editGroup.getObjectByName(id):undefined;if(obj)this.transform?.attach(obj);else this.transform?.detach();}
  async simulatePhysics(enabled:boolean){
    this.transform?.detach();if(!enabled){this.simulating=false;for(const i of this.editorInstances){const o=this.editGroup.getObjectByName(i.id);if(o){o.position.fromArray(i.position);o.rotation.set(...i.rotation.map(v=>v*Math.PI/180) as [number,number,number]);}}return;}
    if(!this.physicsReady)this.physicsReady=this.physics.init().catch(e=>{this.physicsReady=null;throw e;});await this.physicsReady;this.physics.reset();
    for(const i of this.editorInstances){const o=this.editGroup.getObjectByName(i.id);if(!o)continue;const p=o.position.clone(),q=o.quaternion.clone();o.position.set(0,0,0);o.quaternion.identity();o.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(o),size=b.getSize(new THREE.Vector3()).multiplyScalar(.5),center=b.getCenter(new THREE.Vector3());o.position.copy(p);o.quaternion.copy(q);o.updateMatrixWorld(true);this.physics.add(i,{half:size.toArray(),center:center.toArray(),rotation:{x:q.x,y:q.y,z:q.z,w:q.w}});}
    this.simulating=true;
  }
  setRenderQuality(quality:"mobile"|"high"|"ultra",exposure:number){if(!this.renderer)return;this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,quality==="mobile"?1:quality==="high"?1.5:2));this.renderer.toneMappingExposure=exposure;this.scene.traverse(o=>{if(o instanceof THREE.DirectionalLight&&o.castShadow){const n=quality==="mobile"?1024:quality==="high"?2048:4096;o.shadow.mapSize.set(n,n);o.shadow.map?.dispose();o.shadow.map=null;}});this.renderSize?.();}

  private place(obj: THREE.Object3D, step: number, assetId?: string) {
    shadowAll(obj);
    this.worldGroup.add(obj);
    this.modules.WorldStreamer?.register(obj, assetId ? { step, assetId } : { step });
  }

  async buildWorldStep(step: WorldBuildStep, validated: ValidatedAssetItem[]): Promise<string[]> {
    const log: string[] = [];
    const assets = validated.filter((v) => step.kinds.includes(v.kind));
    this.inspectGroup.visible = false;
    this.worldGroup.visible = true;
    this.grid.visible = false;
    const H = this.worldHalf;
    const r = rand(42 + step.id);
    const roadsAt = [-30, 0, 30];
    const onRoad = (x: number, z: number, m = 5) => roadsAt.some((p) => Math.abs(x - p) < m || Math.abs(z - p) < m);

    if (step.id === 1) {
      const road = assets[0];
      const side = assets[1] ?? assets[0];
      const base = new THREE.Mesh(new THREE.PlaneGeometry(H * 2 + 80, H * 2 + 80), new THREE.MeshStandardMaterial({ color: "#3c5a2c", roughness: 1 }));
      base.rotation.x = -Math.PI / 2;
      base.receiveShadow = true;
      this.place(base, 1);
      if (side) {
        const look = lookFromValidated(side);
        const tex = surfaceTexture(look, false);
        tex.repeat.set((H * 2) / look.tileSize, (H * 2) / look.tileSize);
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: look.roughness, metalness: look.reflectivity * 0.3 }));
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = 0.01;
        this.place(ground, 1, side.id);
        log.push(`Grille ${H * 2}×${H * 2} m générée avec « ${side.name} ».`);
      }
      if (road) {
        const look = lookFromValidated(road);
        const lanes = /asphalte|route|rue|road/i.test(road.name);
        for (const p of roadsAt)
          for (const vertical of [true, false]) {
            const tex = surfaceTexture(look, lanes);
            tex.repeat.set(1, (H * 2) / Math.max(2, look.tileSize * 2));
            const m = new THREE.Mesh(
              new THREE.PlaneGeometry(8, H * 2),
              new THREE.MeshStandardMaterial({ map: tex, roughness: Math.max(0.04, look.roughness * (1 - look.wetness * 0.6)), metalness: look.reflectivity * 0.35, envMapIntensity: 0.6 + look.reflectivity * 1.6 }),
            );
            m.rotation.x = -Math.PI / 2;
            if (!vertical) m.rotation.z = Math.PI / 2;
            m.position.set(vertical ? p : 0, 0.02 + (vertical ? 0 : 0.001), vertical ? 0 : p);
            this.place(m, 1, road.id);
          }
        log.push(`${roadsAt.length * 2} axes routiers posés avec « ${road.name} » (friction ${road.physics.friction ?? 0.9}).`);
      }
      log.push("Collisions au sol : plan statique + limites du monde activés.");
    }

    if (step.id === 2) {
      for (const a of assets) {
        const look = lookFromValidated(a);
        const count =
          a.kind === "building" ? Math.round(4 + (a.placement?.density ?? 0.5) * 14) : a.kind === "nature" ? Math.round(10 + (a.placement?.density ?? 0.5) * 50) : 1;
        const proto = await this.instantiate(a.kind, look, a.glbUrl);
        let placed = 0;
        for (let i = 0; i < count * 6 && placed < count; i++) {
          let x: number, z: number;
          if (a.kind === "nature") {
            const ang = r() * Math.PI * 2;
            const rad = H * (0.75 + r() * 0.5);
            x = Math.cos(ang) * rad;
            z = Math.sin(ang) * rad;
          } else if (a.kind === "prop") {
            x = 0;
            z = 0;
          } else {
            x = (r() - 0.5) * (H * 2 - 14);
            z = (r() - 0.5) * (H * 2 - 14);
            if (onRoad(x, z, 9)) continue;
          }
          const obj = placed === 0 ? proto.obj : cloneSkinned(proto.obj);
          obj.position.set(x, 0, z);
          obj.rotation.y = a.kind === "building" ? Math.round(r() * 4) * (Math.PI / 2) : r() * Math.PI * 2;
          if (a.kind === "prop" && /pluie|rain|météo|meteo/i.test(a.name)) {
            obj.scale.set(14, 1.5, 14);
            obj.position.y = 0;
          }
          this.place(obj, 2, a.id);
          if (look.collisions && a.kind !== "prop") {
            obj.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(obj);
            if (a.kind === "nature") box.expandByScalar(-0.7);
            this.colliders.push(box);
          }
          placed++;
        }
        log.push(`« ${a.name} » × ${placed} placé(s)${look.collisions ? " avec collisions" : ""}.`);
      }
      if (!assets.length) log.push("Aucun asset validé pour cette étape.");
    }

    if (step.id === 3) {
      let i = 0;
      for (const a of assets) {
        const look = lookFromValidated(a);
        const proto = await this.instantiate("vehicle", look, a.glbUrl);
        const isPlayer = /joueur|player|sport/i.test(a.name) || i === 0;
        const n = isPlayer ? 1 : 3;
        for (let k = 0; k < n; k++) {
          const obj = k === 0 ? proto.obj : cloneSkinned(proto.obj);
          if (isPlayer && k === 0 && !this.players.vehicle) {
            obj.position.set(3, 0, 6);
            this.players.vehicle = { obj, look };
          } else {
            const lane = roadsAt[Math.floor(r() * roadsAt.length)] ?? 0;
            obj.position.set(lane + 2.2, 0, (r() - 0.5) * H * 1.6);
          }
          this.place(obj, 3, a.id);
        }
        log.push(`« ${a.name} » : ${n} instance(s), ${a.physics.mass ?? "?"} kg, ${a.physics.maxSpeed ?? "?"} km/h, adhérence ${a.physics.grip ?? "?"}.`);
        i++;
      }
      if (!assets.length) log.push("Aucun véhicule validé.");
    }

    if (step.id === 4) {
      for (const a of assets) {
        const look = lookFromValidated(a);
        const isPlayer = a.character?.role === "player";
        const n = isPlayer ? 1 : 6;
        for (let k = 0; k < n; k++) {
          const inst = await this.instantiate("character", look, a.glbUrl);
          const obj = inst.obj;
          if (inst.mixer && inst.clips) {
            const walk = inst.clips.find((c) => /walk|marche/i.test(c.name)) ?? inst.clips[0];
            if (walk) inst.mixer.clipAction(walk).play();
            this.mixers.push(inst.mixer);
          }
          if (isPlayer && !this.players.character) {
            obj.position.set(0, 0, 4);
            this.players.character = inst.rig ? { obj, rig: inst.rig, look } : { obj, look };
          } else {
            obj.position.set((r() - 0.5) * H * 1.6, 0, (r() - 0.5) * H * 1.6);
            this.agents.push(inst.rig ? { obj, rig: inst.rig, heading: r() * 6.28, speed: 1.2 + r(), timer: r() * 4 } : { obj, heading: r() * 6.28, speed: 1.2 + r(), timer: r() * 4 });
          }
          this.place(obj, 4, a.id);
        }
        log.push(`« ${a.name} » (${isPlayer ? "Joueur" : "PNJ"}) × ${n}, animations : ${a.character?.animations.join(", ") ?? "—"}.`);
      }
      if (!assets.length) log.push("Aucun personnage validé.");
    }

    // overview camera
    if (!this.playtest) {
      this.controls?.target.set(0, 0, 0);
      this.camera.position.set(55, 45, 55);
    }
    return log;
  }

  private updateAgents(dt: number, t: number) {
    for (const a of this.agents) {
      a.timer -= dt;
      if (a.timer < 0) {
        a.heading += (Math.random() - 0.5) * 2;
        a.timer = 2 + Math.random() * 4;
      }
      const nx = a.obj.position.x + Math.sin(a.heading) * a.speed * dt;
      const nz = a.obj.position.z + Math.cos(a.heading) * a.speed * dt;
      if (Math.abs(nx) > this.worldHalf - 2 || Math.abs(nz) > this.worldHalf - 2 || this.collides(nx, nz, 0.4)) {
        a.heading += Math.PI;
      } else a.obj.position.set(nx, 0, nz);
      a.obj.rotation.y = a.heading;
      if (a.rig) animateRig(a.rig, "Walk", t + a.speed * 3);
    }
  }

  private collides(x: number, z: number, radius: number) {
    for (const b of this.colliders)
      if (x > b.min.x - radius && x < b.max.x + radius && z > b.min.z - radius && z < b.max.z + radius) return true;
    return false;
  }

  /* ----- playtest ----- */
  startPlaytest(mode: PlaytestMode): boolean {
    let target: { obj: THREE.Object3D; rig?: Rig; look: Look } | undefined = mode === "character" ? this.players.character : this.players.vehicle;
    if(this.editGroup.visible){
      const obj=this.editGroup.children.find(object=>object.userData['kind']===mode);
      if(!obj)return false;
      const instance=this.editorInstances.find(i=>i.id===obj.name);
      if(!instance)return false;
      target={obj,look:obj.userData['look'] as Look};
      this.transform?.detach();
    }
    if (!target) {
      // fallback: whatever is in the inspector
      const obj = this.inspectGroup.children[0];
      if (!obj) return false;
      target = { obj, look: lookFromParams("inspect", { color: "#fff", secondaryColor: "#000", shape: { length: 1, width: 1, height: 1 } }), ...(this.inspectRig ? { rig: this.inspectRig } : {}) };
      this.grid.visible = true;
    }
    this.playtest = { mode, target: target.obj, look: target.look, speed: 0, vy: 0, ...(target.rig ? { rig: target.rig } : {}) };
    if (this.controls) this.controls.enabled = false;
    return true;
  }

  stopPlaytest() {
    if(this.playtest&&this.editGroup.visible){const instance=this.editorInstances.find(i=>i.id===this.playtest?.target.name);if(instance){this.playtest.target.position.fromArray(instance.position);this.playtest.target.rotation.set(...instance.rotation.map(v=>v*Math.PI/180) as [number,number,number]);}}
    this.playtest = null;
    this.keys.clear();
    this.input = { forward: 0, turn: 0, jump: false, boost: false };
    if (this.controls) this.controls.enabled = true;
  }

  setInput(input: Partial<PlaytestInput>) {
    this.input = { ...this.input, ...input };
  }

  private updatePlaytest(dt: number, t: number) {
    const p = this.playtest;
    if (!p) return;
    const k = this.keys;
    const fwd = Math.max(-1, Math.min(1, this.input.forward + (k.has("w") || k.has("z") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0)));
    const turn = Math.max(-1, Math.min(1, this.input.turn + (k.has("a") || k.has("q") || k.has("arrowleft") ? 1 : 0) - (k.has("d") || k.has("arrowright") ? 1 : 0)));
    const boost = this.input.boost || k.has("shift");
    const jump = this.input.jump || k.has(" ");
    const obj = p.target;
    const input: PlaytestInput = { forward: fwd, turn, jump, boost };

    const ctrl = p.mode === "vehicle" ? this.modules.VehicleController : this.modules.CharacterController;
    if (ctrl) ctrl.update(obj, input, dt, p.look);
    else if (p.mode === "character") {
      const SPEED = boost ? 7 : 3.2;
      const TURN = 2.6;
      obj.rotation.y += turn * TURN * dt;
      p.speed = fwd * SPEED;
      if (jump && obj.position.y <= 0.001) p.vy = 5;
      p.vy -= 14 * dt;
      obj.position.y = Math.max(0, obj.position.y + p.vy * dt);
      this.moveWithCollision(obj, p.speed * dt, 0.4);
      if (p.rig) animateRig(p.rig, obj.position.y > 0.05 ? "Jump" : Math.abs(fwd) < 0.1 ? "Idle" : boost ? "Run" : "Walk", t);
    } else {
      const MAX = (p.look.maxSpeed / 3.6) * (boost ? 1 : 0.6);
      const ACCEL = 9;
      const DRAG = 0.8;
      p.speed += fwd * ACCEL * dt;
      p.speed *= Math.exp(-DRAG * dt * (fwd === 0 ? 1.5 : 0.2));
      p.speed = Math.max(-MAX * 0.3, Math.min(MAX, p.speed));
      const steer = turn * (1.2 + p.look.grip) * Math.min(1, Math.abs(p.speed) / 6) * Math.sign(p.speed || 1);
      obj.rotation.y += steer * dt;
      if (!this.moveWithCollision(obj, p.speed * dt, 1.2)) p.speed *= -0.3;
    }

    // chase camera
    const dist = p.mode === "vehicle" ? 9 : 5;
    const height = p.mode === "vehicle" ? 3.5 : 2.4;
    const back = new THREE.Vector3(-Math.sin(obj.rotation.y) * dist, height, -Math.cos(obj.rotation.y) * dist);
    const desired = obj.position.clone().add(back);
    this.camera.position.lerp(desired, 1 - Math.exp(-6 * dt));
    this.camera.lookAt(obj.position.x, obj.position.y + 1.2, obj.position.z);
  }

  private moveWithCollision(obj: THREE.Object3D, d: number, radius: number) {
    const nx = obj.position.x + Math.sin(obj.rotation.y) * d;
    const nz = obj.position.z + Math.cos(obj.rotation.y) * d;
    const lim = this.worldGroup.visible && this.worldGroup.children.length ? this.worldHalf - 1 : 19;
    if (Math.abs(nx) > lim || Math.abs(nz) > lim || this.collides(nx, nz, radius)) return false;
    obj.position.x = nx;
    obj.position.z = nz;
    return true;
  }

  dispose() {
    ++this.inspectToken; ++this.editToken; ++this.modelToken;
    this.physics.dispose();
    this.transform?.dispose();
    this.environmentTarget?.dispose();
    window.removeEventListener("pointerup",this.onSculptUp);
    this.renderer?.domElement.removeEventListener("pointerdown",this.onSculptDown);
    this.renderer?.domElement.removeEventListener("pointermove",this.onSculptMove);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    this.resizeObs?.disconnect();
    this.controls?.dispose();
    if (this.renderer) {
      this.renderer.setAnimationLoop(null);
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
    this.renderer = null;
    this.scene.clear();
    for (const url of this.glbCache.keys()) if (url.startsWith("blob:")) void 0;
  }
}

/* ---------- helpers ---------- */
function shadowAll(o: THREE.Object3D) {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
}

function normalize(obj: THREE.Object3D, kind: AssetKind, look: Look) {
  TEMP_BOX.setFromObject(obj);
  const size = TEMP_BOX.getSize(new THREE.Vector3());
  const target = kind === "character" ? 1.8 : kind === "vehicle" ? 4.4 : kind === "building" ? 8 : kind === "nature" ? 5 : 2;
  const dim = kind === "character" || kind === "building" || kind === "nature" ? size.y : Math.max(size.x, size.z);
  const s = dim > 0 ? (target / dim) * look.scale : 1;
  obj.scale.multiplyScalar(s);
  obj.scale.x *= look.shape.width;
  obj.scale.y *= look.shape.height;
  obj.scale.z *= look.shape.length;
  TEMP_BOX.setFromObject(obj);
  const c = TEMP_BOX.getCenter(new THREE.Vector3());
  obj.position.x -= c.x;
  obj.position.z -= c.z;
  obj.position.y -= TEMP_BOX.min.y;
}

function buildHuman(
  look: Look,
  mat: (slot: "primary" | "secondary", extra?: Partial<THREE.MeshStandardMaterialParameters>) => THREE.Material,
): { obj: THREE.Object3D; rig: Rig } {
  const s = look.shape;
  const cloth = mat("primary", { roughness: 0.75 });
  const skin = mat("secondary", { roughness: 0.6 });
  const pants = new THREE.MeshStandardMaterial({ color: "#23262d", roughness: 0.8 });
  const shoe = new THREE.MeshStandardMaterial({ color: "#121214", roughness: 0.5 });
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.95 * s.height;
  root.add(body);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2 * s.width, 0.42 * s.height, 6, 14), cloth);
  torso.position.y = 0.32 * s.height;
  torso.scale.z = 0.72;
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.17 * s.width, 0.08, 4, 10), pants);
  pelvis.position.y = 0.02;
  pelvis.scale.z = 0.8;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.1, 10), skin);
  neck.position.y = 0.66 * s.height;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), skin);
  head.scale.set(0.9, 1.1, 1);
  head.position.y = 0.8 * s.height;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#2a1d14", roughness: 0.9 }));
  hair.position.y = 0.83 * s.height;
  body.add(torso, pelvis, neck, head, hair);
  if (/police|agent|flic/i.test(look.name)) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 16), cloth);
    cap.position.y = 0.92 * s.height;
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.015, 0.1), shoe);
    brim.position.set(0, 0.885 * s.height, 0.13);
    body.add(cap, brim);
  }
  const limb = (x: number, y: number, len: number, r: number, m: THREE.Material, end: THREE.Material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), m);
    upper.position.y = -len / 2 - r;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 10, 8), end);
    tip.position.y = -len - r * 2;
    if (end === shoe) tip.scale.set(1, 0.6, 1.8), (tip.position.z = 0.04);
    pivot.add(upper, tip);
    body.add(pivot);
    return pivot;
  };
  const armL = limb(0.27 * s.width, 0.56 * s.height, 0.5 * s.height, 0.055, cloth, skin);
  const armR = limb(-0.27 * s.width, 0.56 * s.height, 0.5 * s.height, 0.055, cloth, skin);
  const legL = limb(0.1 * s.width, -0.04, 0.72 * s.height, 0.075, pants, shoe);
  const legR = limb(-0.1 * s.width, -0.04, 0.72 * s.height, 0.075, pants, shoe);
  return { obj: root, rig: { body, armL, armR, legL, legR } };
}

function animateRig(rig: Rig, clip: AnimationClipName, t: number) {
  const baseY = rig.body.userData["baseY"] ?? (rig.body.userData["baseY"] = rig.body.position.y);
  let arm = 0, leg = 0, bob = 0, lean = 0, armFwd = 0, legFwd = 0;
  switch (clip) {
    case "Idle":
      arm = Math.sin(t * 1.5) * 0.04;
      bob = Math.sin(t * 2) * 0.008;
      break;
    case "Walk":
      arm = Math.sin(t * 6) * 0.55;
      leg = Math.sin(t * 6) * 0.6;
      bob = Math.abs(Math.cos(t * 6)) * 0.04;
      lean = 0.05;
      break;
    case "Run":
      arm = Math.sin(t * 11) * 1.0;
      leg = Math.sin(t * 11) * 1.0;
      bob = Math.abs(Math.cos(t * 11)) * 0.09;
      lean = 0.22;
      break;
    case "Jump": {
      const ph = (t * 1.4) % 1;
      bob = Math.sin(ph * Math.PI) * 0.7;
      armFwd = -2.6 * Math.sin(ph * Math.PI);
      legFwd = -0.6 * Math.sin(ph * Math.PI);
      break;
    }
    case "Drive":
      armFwd = -1.2;
      legFwd = -1.5;
      bob = -0.42;
      break;
  }
  rig.armL.rotation.x = arm + armFwd;
  rig.armR.rotation.x = -arm + armFwd;
  rig.legL.rotation.x = -leg + legFwd;
  rig.legR.rotation.x = leg + legFwd;
  rig.body.position.y = (baseY as number) + bob;
  rig.body.rotation.x = lean;
}
