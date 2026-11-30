import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { ColladaLoader } from "three/examples/jsm/loaders/ColladaLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { exportGLB, disposeObject } from "./modeling";
export const MODEL_FORMATS = ".glb,.gltf,.obj,.mtl,.fbx,.stl,.dae,.bin,.png,.jpg,.jpeg,.webp";
export async function convertFiles(files: File[]) {
  const source = files.find((f) => /\.(glb|gltf|obj|fbx|stl|dae)$/i.test(f.name));
  if (!source) throw new Error("Sélectionne un modèle 3D et ses textures.");
  const urls = new Map<string, string>();
  for (const f of files) urls.set(f.name.toLowerCase(), URL.createObjectURL(f));
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((path) => {
    const name = decodeURIComponent(path.split("/").at(-1) ?? "").toLowerCase();
    const local = urls.get(name);
    if (local) return local;
    if (path.startsWith("data:") || path.startsWith("blob:")) return path;
    throw new Error(`Fichier lié manquant : ${name}`);
  });
  const ext = source.name.split(".").at(-1)?.toLowerCase();
  let obj: THREE.Object3D | undefined;
  let animations: THREE.AnimationClip[] = [];
  try {
    if (ext === "glb" || ext === "gltf") {
      const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
      const g = await loader.parseAsync(
        ext === "gltf" ? await source.text() : await source.arrayBuffer(),
        "",
      );
      obj = g.scene;
      animations = g.animations;
    } else if (ext === "obj") {
      const loader = new OBJLoader(manager);
      const mtl = files.find((f) => /\.mtl$/i.test(f.name));
      if (mtl) {
        const materials = new MTLLoader(manager).parse(await mtl.text(), "");
        materials.preload();
        loader.setMaterials(materials);
      }
      obj = loader.parse(await source.text());
    } else if (ext === "fbx") {
      obj = new FBXLoader(manager).parse(await source.arrayBuffer(), "");
      animations = obj.animations;
    } else if (ext === "stl")
      obj = new THREE.Mesh(
        new STLLoader(manager).parse(await source.arrayBuffer()),
        new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1 }),
      );
    else if (ext === "dae") {
      const g = new ColladaLoader(manager).parse(await source.text(), "");
      if (!g) throw new Error("Collada invalide");
      obj = g.scene;
      animations = g.scene.animations;
    }
    if (!obj) throw new Error("Format non pris en charge.");
    // Wait for image loading before embedding textures, including OBJ/MTL.
    await new Promise<void>((resolve, reject) => {
      manager.onLoad = () => resolve();
      manager.onError = (url) => reject(new Error(`Texture illisible : ${url.split("/").at(-1)}`));
      setTimeout(resolve, 1500);
    });
    const blob = await exportGLB(obj, animations);
    return { blob, name: source.name.replace(/\.[^.]+$/, ".glb") };
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    if (obj) disposeObject(obj);
  }
}
