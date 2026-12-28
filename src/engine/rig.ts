import * as THREE from 'three';
import type { Vec3 } from './geometry';

export interface BoneSpec {
  /** Unique name using only letters, digits, and underscores (dots break glTF animation tracks). */
  name: string;
  /** Name of an earlier bone in the list; omit for the single root bone. */
  parent?: string;
  /** Local offset from the parent joint (or world rest position for the root). */
  position?: Vec3;
  /** Local Euler rotation in radians. */
  rotation?: Vec3;
  /**
   * Optional local tail offset used when estimating skin weights. Chain bones
   * default to the first child's local offset; leaves default to [0, 0.2, 0].
   */
  tail?: Vec3;
}

export interface Rig {
  root: THREE.Bone;
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
  byName: Record<string, THREE.Bone>;
  /** Local-space segment tails used by the proximity skinner. */
  tails: Map<string, THREE.Vector3>;
}

export interface SkinOptions {
  /** Number of bone influences stored per vertex (1-4). Default 4. */
  maxInfluences?: number;
  /** Falloff exponent; higher values make weights more rigid around each bone. Default 4. */
  power?: number;
  /** Drop influences below this fraction of the strongest influence. Default 0.04. */
  minWeight?: number;
  /** Only weight vertices to bones for which this returns true. */
  filter?: (boneName: string) => boolean;
  /** Bind every vertex fully to one bone (useful for rigid armor or robot parts). */
  rigid?: string;
}

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DEFAULT_TAIL = [0, 0.2, 0] as const;

function segmentDistSq(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;
  const lengthSq = abx * abx + aby * aby + abz * abz;
  const t = lengthSq > 1e-12 ? THREE.MathUtils.clamp((apx * abx + apy * aby + apz * abz) / lengthSq, 0, 1) : 0;
  const dx = apx - abx * t;
  const dy = apy - aby * t;
  const dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Builds a named Bone hierarchy and its rest-pose Skeleton. Bones must be
 * listed parent-first. Add `rig.root` to the scene exactly once. If `rig.root`
 * is added to the studio root, both skeleton and skinned meshes must share
 * that same parent space (the default workflow does).
 */
export function buildSkeleton(specs: BoneSpec[]): Rig {
  if (specs.length === 0) throw new Error('rig.buildSkeleton requires at least one bone.');
  const byName: Record<string, THREE.Bone> = {};
  const bones: THREE.Bone[] = [];
  const tails = new Map<string, THREE.Vector3>();
  let root: THREE.Bone | undefined;

  for (const spec of specs) {
    if (!NAME_PATTERN.test(spec.name)) {
      throw new Error(`Invalid bone name "${spec.name}": use letters, digits, and underscores only.`);
    }
    if (byName[spec.name]) throw new Error(`Duplicate bone name "${spec.name}".`);
    const bone = new THREE.Bone();
    bone.name = spec.name;
    if (spec.position) bone.position.fromArray(spec.position);
    if (spec.rotation) bone.rotation.set(spec.rotation[0], spec.rotation[1], spec.rotation[2], 'XYZ');

    if (spec.parent) {
      const parent = byName[spec.parent];
      if (!parent) throw new Error(`Bone "${spec.name}" references unknown or later parent "${spec.parent}".`);
      parent.add(bone);
    } else {
      if (root) throw new Error(`Bone "${spec.name}" has no parent, but root "${root.name}" already exists.`);
      root = bone;
    }
    byName[spec.name] = bone;
    bones.push(bone);
    if (spec.tail) tails.set(spec.name, new THREE.Vector3().fromArray(spec.tail));
  }

  // Resolve default tails: a bone points at its first child, or a short local +Y stub for leaves.
  for (const bone of bones) {
    if (tails.has(bone.name)) continue;
    const child = bone.children.find((item): item is THREE.Bone => (item as THREE.Bone).isBone);
    tails.set(bone.name, child ? child.position.clone() : new THREE.Vector3().fromArray(DEFAULT_TAIL));
  }

  root!.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  return { root: root!, bones, skeleton, byName, tails };
}

/**
 * Creates a SkinnedMesh with automatically computed, normalized proximity
 * weights. Geometry is assumed to be in the same rest space as the rig root.
 * Uses the mesh's current world matrix as its bind matrix.
 */
export function skinned(
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  rig: Rig,
  options: SkinOptions = {},
): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.matrixWorld.identity();

  rig.root.updateMatrixWorld(true);
  const segments = rig.bones.map((bone) => {
    const start = bone.getWorldPosition(new THREE.Vector3());
    const end = bone.localToWorld((rig.tails.get(bone.name) ?? new THREE.Vector3(0, 0.2, 0)).clone());
    return { bone, start, end };
  });

  const count = geometry.getAttribute('position')?.count ?? 0;
  const maxInfluences = THREE.MathUtils.clamp(Math.round(options.maxInfluences ?? 4), 1, 4);
  const power = options.power ?? 4;
  const minWeight = options.minWeight ?? 0.04;
  const rigidIndex = options.rigid !== undefined ? rig.bones.findIndex((bone) => bone.name === options.rigid) : -1;
  if (options.rigid !== undefined && rigidIndex < 0) throw new Error(`Unknown rigid bone "${options.rigid}".`);

  const candidates = segments
    .map((segment, index) => ({ ...segment, index }))
    .filter((segment) => (options.rigid !== undefined ? segment.index === rigidIndex : options.filter?.(segment.bone.name) ?? true));
  if (candidates.length === 0) throw new Error('rig.skinned found no bones after applying the filter.');

  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  const point = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    point.fromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
    const offset = i * 4;

    if (options.rigid !== undefined) {
      skinIndices[offset] = rigidIndex;
      skinWeights[offset] = 1;
      continue;
    }

    const scored: Array<{ index: number; weight: number }> = [];
    let max = 0;
    for (const segment of candidates) {
      const d2 = segmentDistSq(point, segment.start, segment.end);
      const weight = 1 / Math.pow(d2 + 1e-6, power * 0.5);
      if (weight > max) max = weight;
      scored.push({ index: segment.index, weight });
    }
    scored.sort((a, b) => b.weight - a.weight);

    const kept = scored.slice(0, maxInfluences).filter((item) => item.weight >= max * minWeight);
    const total = kept.reduce((sum, item) => sum + item.weight, 0) || 1;
    kept.forEach((item, slot) => {
      skinIndices[offset + slot] = item.index;
      skinWeights[offset + slot] = item.weight / total;
    });
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  mesh.bind(rig.skeleton, mesh.matrixWorld.clone());
  return mesh;
}

/** Creates a THREE.SkeletonHelper for display. Never add this helper to the export root. */
export function helper(rig: Rig): THREE.SkeletonHelper {
  const lines = new THREE.SkeletonHelper(rig.root);
  lines.name = 'SkeletonHelper';
  lines.renderOrder = 10;
  return lines;
}
