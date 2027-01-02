import * as THREE from 'three';
import * as anim from './animation';
import { csg } from './csg';
import * as geo from './geometry';
import * as mat from './materials';
import * as physics from './physics';
import * as rig from './rig';
import { analyzeGeometry, type SelfCheckOptions, type SelfCheckReport } from './selfcheck';
import { prepareScript } from './script';
import type { Vec3 } from './geometry';

export interface StudioContext {
  studio: Studio;
  THREE: typeof THREE;
  geo: typeof geo;
  mat: typeof mat;
  csg: typeof csg;
  rig: typeof rig;
  anim: typeof anim;
  physics: typeof physics;
}

export interface SceneNodeInfo {
  name: string;
  type: string;
  children?: SceneNodeInfo[];
  material?: string | string[];
  vertices?: number;
  triangles?: number;
}

export interface MaterialInfo {
  name: string;
  type: string;
  color?: string;
  metalness?: number;
  roughness?: number;
}

export interface SceneSocketInfo {
  name: string;
  position: Vec3;
  rotation: Vec3;
}

export interface SceneDescription {
  source: string;
  revision: number;
  stats: {
    objects: number;
    meshes: number;
    skinnedMeshes: number;
    bones: number;
    lights: number;
    vertices: number;
    triangles: number;
  };
  objects: SceneNodeInfo[];
  materials: MaterialInfo[];
  sockets: SceneSocketInfo[];
  clips: Array<{ name: string; duration: number; tracks: number }>;
}

function triangleCount(geometry: THREE.BufferGeometry): number {
  if (geometry.index) return Math.floor(geometry.index.count / 3);
  const position = geometry.getAttribute('position');
  return position ? Math.floor(position.count / 3) : 0;
}

function nodeType(object: THREE.Object3D): string {
  if ((object as THREE.SkinnedMesh).isSkinnedMesh) return 'SkinnedMesh';
  if ((object as THREE.Mesh).isMesh) return 'Mesh';
  if ((object as THREE.Light).isLight) return 'Light';
  return object.type;
}

/**
 * DOM-free asset workspace. It owns the exportable model root, animation clips,
 * and builder-script execution. Rendering, helpers, and cameras stay in the UI.
 */
export class Studio {
  readonly root = new THREE.Group();
  clips: THREE.AnimationClip[] = [];
  revision = 0;
  sourceName = 'untitled';
  onChange?: (studio: Studio) => void;
  private sequence = 0;

  constructor() {
    this.root.name = 'Model';
  }

  get context(): StudioContext {
    return { studio: this, THREE, geo, mat, csg, rig, anim, physics };
  }

  add<T extends THREE.Object3D>(object: T, parent: THREE.Object3D = this.root): T {
    if (!object.name) object.name = `${object.type}_${++this.sequence}`;
    parent.add(object);
    return object;
  }

  /** Creates a shadow-casting mesh and adds it to the asset root. */
  mesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
    name?: string,
  ): THREE.Mesh {
    const object = new THREE.Mesh(geometry, material);
    object.castShadow = true;
    object.receiveShadow = true;
    if (name) object.name = name;
    return this.add(object);
  }

  group(name?: string): THREE.Group {
    const object = new THREE.Group();
    if (name) object.name = name;
    return this.add(object);
  }

  /**
   * Creates a tagged empty Object3D mount point. Position/rotation are local to
   * the parent; describe() reports their evaluated world-space transforms.
   */
  socket(name: string, position: Vec3, rotation: Vec3 = [0, 0, 0], parent: THREE.Object3D = this.root): THREE.Object3D {
    const object = new THREE.Object3D();
    object.name = name;
    object.position.set(position[0], position[1], position[2]);
    object.rotation.set(rotation[0], rotation[1], rotation[2]);
    object.userData.socket = true;
    return this.add(object, parent);
  }

  /** Removes and disposes all generated content. */
  clear(): void {
    this.resetContent();
    this.sourceName = 'untitled';
    this.revision++;
    this.emitChange();
  }

  /** Replaces the live asset with a prepared root and clips (used by undo/redo). */
  setContent(root: THREE.Group, clips: THREE.AnimationClip[]): void {
    this.resetContent();
    this.root.name = root.name || 'Model';
    this.root.position.copy(root.position);
    this.root.quaternion.copy(root.quaternion);
    this.root.scale.copy(root.scale);
    this.root.visible = root.visible;
    for (const child of [...root.children]) this.root.add(child);
    this.clips = clips;
    this.revision++;
    this.emitChange();
  }

  /** Notifies listeners after an in-place scene mutation (transform, paste, delete). */
  notifyChange(): void {
    this.revision++;
    this.emitChange();
  }

  /** Replaces the live asset with an imported model and optional animation clips. */
  importAsset(object: THREE.Object3D, clips: THREE.AnimationClip[] = [], sourceName = 'imported'): void {
    this.resetContent();
    this.root.add(object);
    this.clips = clips;
    this.sourceName = sourceName;
    this.revision++;
    this.emitChange();
  }

  async runScript(code: string, sourceName = 'builder.ts'): Promise<void> {
    const prepared = prepareScript(code, sourceName);
    this.resetContent();
    try {
      await prepared.run(this.context);
    } catch (error) {
      this.resetContent();
      this.revision++;
      this.emitChange();
      throw error;
    }
    this.sourceName = sourceName;
    this.revision++;
    this.emitChange();
  }

  /** Runs the geometric self-check analyzer on the current asset root. */
  selfCheck(options: SelfCheckOptions = {}): SelfCheckReport {
    return analyzeGeometry(this.root, options);
  }

  describe(): SceneDescription {
    this.root.updateWorldMatrix(true, true);
    const stats: SceneDescription['stats'] = {
      objects: 0,
      meshes: 0,
      skinnedMeshes: 0,
      bones: 0,
      lights: 0,
      vertices: 0,
      triangles: 0,
    };
    const materials = new Map<string, MaterialInfo>();
    const sockets: SceneSocketInfo[] = [];
    const round = (value: number): number => {
      const result = Math.round(value * 1e4) / 1e4;
      return Object.is(result, -0) ? 0 : result;
    };
    const vec3 = (v: THREE.Vector3): Vec3 => [round(v.x), round(v.y), round(v.z)];

    const visit = (object: THREE.Object3D): SceneNodeInfo => {
      stats.objects++;
      const mesh = object as THREE.Mesh;
      const node: SceneNodeInfo = { name: object.name, type: nodeType(object) };

      if (object.userData.socket) {
        const worldPosition = new THREE.Vector3();
        const worldQuaternion = new THREE.Quaternion();
        const worldEuler = new THREE.Euler();
        object.getWorldPosition(worldPosition);
        object.getWorldQuaternion(worldQuaternion);
        worldEuler.setFromQuaternion(worldQuaternion, 'XYZ');
        sockets.push({
          name: object.name,
          position: vec3(worldPosition),
          rotation: [round(worldEuler.x), round(worldEuler.y), round(worldEuler.z)],
        });
      }

      if (mesh.isMesh) {
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) stats.skinnedMeshes++;
        else stats.meshes++;
        stats.vertices += mesh.geometry.getAttribute('position')?.count ?? 0;
        stats.triangles += triangleCount(mesh.geometry);
        node.vertices = mesh.geometry.getAttribute('position')?.count ?? 0;
        node.triangles = triangleCount(mesh.geometry);
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        node.material = list.map((item) => item.name || item.type);
        for (const item of list) {
          if (materials.has(item.uuid)) continue;
          const standard = item as THREE.MeshStandardMaterial;
          materials.set(item.uuid, {
            name: item.name || item.type,
            type: item.type,
            ...(standard.color ? { color: `#${standard.color.getHexString()}` } : {}),
            ...(standard.metalness !== undefined ? { metalness: standard.metalness } : {}),
            ...(standard.roughness !== undefined ? { roughness: standard.roughness } : {}),
          });
        }
      } else if ((object as THREE.Bone).isBone) {
        stats.bones++;
      } else if ((object as THREE.Light).isLight) {
        stats.lights++;
      }

      if (object.children.length > 0) node.children = object.children.map(visit);
      return node;
    };

    return {
      source: this.sourceName,
      revision: this.revision,
      stats,
      objects: this.root.children.map(visit),
      materials: [...materials.values()],
      sockets,
      clips: this.clips.map((clip) => ({
        name: clip.name,
        duration: Number(clip.duration.toFixed(3)),
        tracks: clip.tracks.length,
      })),
    };
  }

  private resetContent(): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry) geometries.add(mesh.geometry);
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const item of list) if (item) materials.add(item);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.root.clear();
    this.clips = [];
    this.sequence = 0;
  }

  private emitChange(): void {
    this.onChange?.(this);
  }
}
