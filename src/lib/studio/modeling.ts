import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { estimateSilhouette } from "./photo-silhouette";
export type Primitive = "box" | "sphere" | "cylinder" | "cone" | "torus";
export interface ModelPart {
  id: string;
  name: string;
  type: Primitive;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
  roughness: number;
  metalness: number;
}
export function buildManualModel(parts: ModelPart[]) {
  const root = new THREE.Group();
  for (const p of parts) {
    const geo =
      p.type === "box"
        ? new THREE.BoxGeometry(1, 1, 1, 8, 8, 8)
        : p.type === "sphere"
          ? new THREE.SphereGeometry(0.5, 48, 32)
          : p.type === "cylinder"
            ? new THREE.CylinderGeometry(0.5, 0.5, 1, 48, 8)
            : p.type === "cone"
              ? new THREE.ConeGeometry(0.5, 1, 48, 8)
              : new THREE.TorusGeometry(0.4, 0.12, 24, 64);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: p.color,
        roughness: p.roughness,
        metalness: p.metalness,
      }),
    );
    mesh.name = p.id;
    mesh.position.fromArray(p.position);
    mesh.rotation.set(...(p.rotation.map((v) => (v * Math.PI) / 180) as [number, number, number]));
    mesh.scale.fromArray(p.scale);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
  return root;
}
export async function exportGLB(object: THREE.Object3D, animations: THREE.AnimationClip[] = []) {
  const result = await new GLTFExporter().parseAsync(object, {
    binary: true,
    animations,
    onlyVisible: true,
  });
  if (!(result instanceof ArrayBuffer)) throw new Error("Échec de l’export GLB.");
  return new Blob([result], { type: "model/gltf-binary" });
}
export type PhotoMode = "relief" | "extrude" | "lathe" | "xray";
export function buildEstimatedVolume(contour: [number, number][], aspect: number, depth: number) {
  if (contour.length < 3 || !Number.isFinite(depth) || depth <= 0) throw new Error("Contour ou profondeur invalide.");
  const shape = new THREE.Shape(contour.map(([x, y]) => new THREE.Vector2((x - 0.5) * 2 * aspect, (0.5 - y) * 2)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 8 });
  geo.translate(0, 0, -depth / 2);
  const pos = geo.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / (2 * aspect) + 0.5;
    uv[i * 2 + 1] = pos.getY(i) / 2 + 0.5;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}
export async function buildPhotoModel(
  url: string,
  depth: number,
  mode: PhotoMode,
  points: [number, number][],
) {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image illisible"));
    img.src = url;
  });
  const texture = new THREE.Texture(image);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  const aspect = image.width / image.height;
  let geo: THREE.BufferGeometry;
  if (mode === "relief") {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 129;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image indisponible");
    ctx.drawImage(image, 0, 0, 129, 129);
    const px = ctx.getImageData(0, 0, 129, 129).data;
    geo = new THREE.PlaneGeometry(2 * aspect, 2, 128, 128);
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const x = Math.round((pos.getX(i) / (2 * aspect) + 0.5) * 128);
      const y = Math.round((0.5 - pos.getY(i) / 2) * 128);
      const o = (y * 129 + x) * 4;
      const r = px[o] ?? 0,
        g = px[o + 1] ?? 0,
        b = px[o + 2] ?? 0;
      pos.setZ(i, ((r * 0.2126 + g * 0.7152 + b * 0.0722) / 255) * depth);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  } else if (mode === "xray") {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Capture indisponible");
    ctx.drawImage(image, 0, 0, 128, 128);
    const contour = points.length >= 3 ? points : estimateSilhouette(ctx.getImageData(0, 0, 128, 128).data, 128, 128);
    geo = buildEstimatedVolume(contour, aspect, depth);
  } else {
    if (points.length < 3) throw new Error("Trace au moins trois points sur la photo.");
    const pts = points.map(([x, y]) => new THREE.Vector2((x - 0.5) * 2 * aspect, (0.5 - y) * 2));
    if (mode === "lathe")
      geo = new THREE.LatheGeometry(
        pts.map((p) => new THREE.Vector2(Math.abs(p.x), p.y)),
        64,
      );
    else {
      const shape = new THREE.Shape(pts);
      shape.closePath();
      geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 3,
        steps: 1,
      });
      const pos = geo.getAttribute("position");
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        uv[i * 2] = pos.getX(i) / (2 * aspect) + 0.5;
        uv[i * 2 + 1] = pos.getY(i) / 2 + 0.5;
      }
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    }
  }
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.65, side: THREE.DoubleSide }),
  );
  mesh.name = "photo-reconstruction";
  if (mode === "xray") mesh.userData = { reconstruction: "estimated-silhouette-extrusion", hiddenFaces: "estimated", depth };
  mesh.position.y = 1;
  mesh.castShadow = mesh.receiveShadow = true;
  const root = new THREE.Group();
  root.add(mesh);
  return root;
}
export function disposeObject(obj: THREE.Object3D) {
  obj.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.geometry.dispose();
      const ms = Array.isArray(c.material) ? c.material : [c.material];
      for (const m of ms) {
        if (m instanceof THREE.MeshStandardMaterial) m.map?.dispose();
        m.dispose();
      }
    }
  });
}
