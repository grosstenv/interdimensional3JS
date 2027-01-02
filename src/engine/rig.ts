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

// ---------------------------------------------------------------------------
// Inverse kinematics
// ---------------------------------------------------------------------------

export interface IkChainSpec {
  /** Unique chain name; used for the default hidden target name `ikTarget_<name>`. */
  name: string;
  /** Bone names ordered root-to-tip (e.g. ['upperArmL', 'lowerArmL', 'handL']). */
  bones: string[];
  /** Optional explicit target object name (default `ikTarget_<name>`). */
  targetName?: string;
  /** Initial target position in rig rest space (default [0, 0, 0]). */
  target?: Vec3;
  /** Maximum solver iterations (default 24). */
  iterations?: number;
  /** Convergence distance in metres (default 0.005). */
  tolerance?: number;
  /**
   * Optional pole point in rig rest space. For chains with at least two bones,
   * the middle joint (e.g. knee/elbow) is biased toward this point so the limb
   * bends in a stable plane instead of rolling inward.
   */
  pole?: Vec3;
  /**
   * Optional initial position of an animatable pole target object in rig rest
   * space. Creates a hidden pole target sibling of `rig.root` that can be
   * animated with `anim.ikPoleTrack`.
   */
  poleTarget?: Vec3;
  /** Optional explicit pole target object name (default `ikPoleTarget_<name>`). */
  poleTargetName?: string;
  /**
   * Optional per-bone Euler XYZ angle limits in degrees. Missing min/max axes
   * default to -180/180 degrees.
   */
  constraints?: Record<string, { min?: Vec3; max?: Vec3 }>;
}

export interface IkEulerConstraint {
  /** Minimum local Euler XYZ angles in radians. */
  min: THREE.Vector3;
  /** Maximum local Euler XYZ angles in radians. */
  max: THREE.Vector3;
}

export interface IkChain {
  name: string;
  bones: THREE.Bone[];
  /** Hidden target Object3D (sibling of rig.root, in rig rest space), animated by `anim.ikTargetTrack`. */
  target: THREE.Object3D;
  targetName: string;
  /** Hidden pole target Object3D, animated by `anim.ikPoleTrack`, when configured. */
  poleTarget?: THREE.Object3D;
  poleTargetName?: string;
  tailLocal: THREE.Vector3;
  iterations: number;
  tolerance: number;
  /** Optional static pole point in rig rest space. */
  pole?: THREE.Vector3;
  /** Per-bone local Euler XYZ angle constraints in radians. */
  constraints: Map<string, IkEulerConstraint>;
  restQuaternions: Map<THREE.Bone, THREE.Quaternion>;
}

const IK_CHAINS = new WeakMap<THREE.Object3D, IkChain[]>();

/** Returns the IK chains registered on a rig root. */
export function getIKChains(rigRoot: THREE.Object3D): IkChain[] {
  return IK_CHAINS.get(rigRoot) ?? [];
}

/** Recursively collects every IK chain registered under a scene root. */
export function collectIKChains(root: THREE.Object3D): IkChain[] {
  const found: IkChain[] = [];
  const visit = (object: THREE.Object3D): void => {
    const chains = IK_CHAINS.get(object);
    if (chains) found.push(...chains);
    for (const child of object.children) visit(child);
  };
  visit(root);
  return found;
}

/**
 * Registers an IK chain on a rig and creates its animatable target object.
 * The target is added as a sibling of `rig.root` (in the rig's rest/scene
 * space) as a hidden Object3D tagged with `userData.ikTarget`, so target
 * coordinates match geometry and pole coordinates and do not inherit the root
 * bone's offset or animated motion. Animate it with
 * `anim.ikTargetTrack(targetName, keys)`. Solve with `rig.applyIK(root)` or let
 * exporters bake it into standard bone quaternion keyframes.
 */
export function addIKChain(rig: Rig, spec: IkChainSpec): IkChain {
  if (!spec.name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(spec.name)) {
    throw new Error(`Invalid IK chain name "${spec.name}": use letters, digits, and underscores only.`);
  }
  if (!spec.bones || spec.bones.length === 0) {
    throw new Error(`IK chain "${spec.name}" requires at least one bone.`);
  }
  const bones = spec.bones.map((name) => {
    const bone = rig.byName[name];
    if (!bone) throw new Error(`IK chain "${spec.name}" references unknown bone "${name}".`);
    return bone;
  });
  for (let i = 1; i < bones.length; i++) {
    if (bones[i].parent !== bones[i - 1]) {
      throw new Error(
        `IK chain "${spec.name}" bones must be parent-child in order: "${bones[i].name}" is not a child of "${bones[i - 1].name}".`,
      );
    }
  }
  const chains = IK_CHAINS.get(rig.root) ?? [];
  if (chains.some((chain) => chain.name === spec.name)) {
    throw new Error(`IK chain "${spec.name}" already exists on this rig.`);
  }
  const constraints = new Map<string, IkEulerConstraint>();
  for (const [boneName, limit] of Object.entries(spec.constraints ?? {})) {
    if (!bones.some((bone) => bone.name === boneName)) {
      throw new Error(`IK chain "${spec.name}" constraint references bone "${boneName}" outside the chain.`);
    }
    const toRad = (value: Vec3 | undefined, index: number, fallback: number): number =>
      THREE.MathUtils.degToRad(value?.[index] ?? fallback);
    const min = new THREE.Vector3(
      toRad(limit.min, 0, -180),
      toRad(limit.min, 1, -180),
      toRad(limit.min, 2, -180),
    );
    const max = new THREE.Vector3(
      toRad(limit.max, 0, 180),
      toRad(limit.max, 1, 180),
      toRad(limit.max, 2, 180),
    );
    if (min.x > max.x || min.y > max.y || min.z > max.z) {
      throw new Error(`IK chain "${spec.name}" has invalid angle limits for bone "${boneName}".`);
    }
    constraints.set(boneName, { min, max });
  }
  const targetName = spec.targetName?.trim() || `ikTarget_${spec.name}`;
  const hasPoleTarget = spec.poleTarget !== undefined || spec.poleTargetName !== undefined;
  const poleTargetName = hasPoleTarget ? spec.poleTargetName?.trim() || `ikPoleTarget_${spec.name}` : undefined;
  const targetParent = rig.root.parent ?? rig.root;
  if (targetParent.getObjectByName(targetName)) {
    throw new Error(`IK target name "${targetName}" is already used in the rig.`);
  }
  if (poleTargetName && poleTargetName === targetName) {
    throw new Error(`IK pole target name "${poleTargetName}" must differ from target name "${targetName}".`);
  }
  if (poleTargetName && targetParent.getObjectByName(poleTargetName)) {
    throw new Error(`IK pole target name "${poleTargetName}" is already used in the rig.`);
  }
  const target = new THREE.Object3D();
  target.name = targetName;
  if (spec.target) target.position.fromArray(spec.target);
  target.visible = false;
  target.userData.ikTarget = spec.name;
  targetParent.add(target);

  let poleTarget: THREE.Object3D | undefined;
  if (poleTargetName) {
    poleTarget = new THREE.Object3D();
    poleTarget.name = poleTargetName;
    const poleInitial = spec.poleTarget ?? spec.pole;
    if (poleInitial) poleTarget.position.fromArray(poleInitial);
    poleTarget.visible = false;
    poleTarget.userData.ikPoleTarget = spec.name;
    targetParent.add(poleTarget);
  }

  rig.root.updateMatrixWorld(true);
  const restQuaternions = new Map<THREE.Bone, THREE.Quaternion>();
  for (const bone of bones) restQuaternions.set(bone, bone.quaternion.clone());
  const lastBone = bones[bones.length - 1];
  const tailLocal = (rig.tails.get(lastBone.name) ?? new THREE.Vector3(0, 0.2, 0)).clone();
  const chain: IkChain = {
    name: spec.name,
    bones,
    target,
    targetName,
    poleTarget,
    poleTargetName,
    tailLocal,
    iterations: Math.max(1, Math.floor(spec.iterations ?? 24)),
    tolerance: Math.max(1e-4, spec.tolerance ?? 0.005),
    pole: spec.pole ? new THREE.Vector3().fromArray(spec.pole) : undefined,
    constraints,
    restQuaternions,
  };
  chains.push(chain);
  IK_CHAINS.set(rig.root, chains);
  return chain;
}

const _joint = new THREE.Vector3();
const _effector = new THREE.Vector3();
const _target = new THREE.Vector3();
const _toEffector = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _deltaWorld = new THREE.Quaternion();
const _parentWorld = new THREE.Quaternion();
const _localDelta = new THREE.Quaternion();
const _inverseParent = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _midJoint = new THREE.Vector3();
const _poleWorld = new THREE.Vector3();
const _bendCurrent = new THREE.Vector3();
const _bendTarget = new THREE.Vector3();
const _bendCross = new THREE.Vector3();
const _bendDelta = new THREE.Quaternion();
const _segLocal = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _zeroDir = new THREE.Vector3();
const _zeroWorldQ = new THREE.Quaternion();
const _desiredWorldQ = new THREE.Quaternion();
const _limitEuler = new THREE.Euler();

function hasPole(chain: IkChain): boolean {
  return Boolean(chain.poleTarget || chain.pole);
}

function resolvePoleWorld(chain: IkChain, out: THREE.Vector3): boolean {
  if (chain.poleTarget) {
    chain.poleTarget.updateWorldMatrix(true, false);
    chain.poleTarget.getWorldPosition(out);
    return true;
  }
  if (chain.pole) {
    out.copy(chain.pole);
    if (chain.target.parent) chain.target.parent.localToWorld(out);
    return true;
  }
  return false;
}

function clampBoneToConstraints(chain: IkChain, bone: THREE.Bone): void {
  const limit = chain.constraints.get(bone.name);
  if (!limit) return;
  _limitEuler.setFromQuaternion(bone.quaternion, 'XYZ');
  const x = THREE.MathUtils.clamp(_limitEuler.x, limit.min.x, limit.max.x);
  const y = THREE.MathUtils.clamp(_limitEuler.y, limit.min.y, limit.max.y);
  const z = THREE.MathUtils.clamp(_limitEuler.z, limit.min.z, limit.max.z);
  if (x !== _limitEuler.x || y !== _limitEuler.y || z !== _limitEuler.z) {
    _limitEuler.set(x, y, z, 'XYZ');
    bone.quaternion.setFromEuler(_limitEuler);
  }
}

/**
 * Analytic two-bone solve with a pole vector. Places the middle joint in the
 * root/pole plane without introducing a 180° roll flip around the limb axis.
 */
function solveTwoBonePole(chain: IkChain): number {
  const rootBone = chain.bones[0];
  const midBone = chain.bones[1];
  const last = midBone;
  const l1 = midBone.position.length();
  const l2 = chain.tailLocal.length();
  if (l1 < 1e-6 || l2 < 1e-6) return Number.POSITIVE_INFINITY;

  rootBone.getWorldPosition(_joint);
  _axis.subVectors(_target, _joint);
  const dist = _axis.length();
  if (dist < 1e-7) return dist;
  _axis.divideScalar(dist);

  const minReach = Math.abs(l1 - l2) + 1e-4;
  const maxReach = l1 + l2 - 1e-4;
  const reach = THREE.MathUtils.clamp(dist, minReach, maxReach);

  resolvePoleWorld(chain, _poleWorld);
  _bendTarget.subVectors(_poleWorld, _joint);
  _bendTarget.addScaledVector(_axis, -_bendTarget.dot(_axis));
  if (_bendTarget.lengthSq() < 1e-10) {
    midBone.getWorldPosition(_midJoint);
    _bendTarget.subVectors(_midJoint, _joint);
    _bendTarget.addScaledVector(_axis, -_bendTarget.dot(_axis));
  }
  if (_bendTarget.lengthSq() < 1e-10) {
    _bendTarget.set(0, 0, 1).addScaledVector(_axis, -_axis.z);
    if (_bendTarget.lengthSq() < 1e-10) _bendTarget.set(1, 0, 0).addScaledVector(_axis, -_axis.x);
  }
  _bendTarget.normalize();

  const along = (l1 * l1 - l2 * l2 + reach * reach) / (2 * reach);
  const bend = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _midJoint.copy(_joint).addScaledVector(_axis, along).addScaledVector(_bendTarget, bend);
  _effector.copy(_joint).addScaledVector(_axis, reach);

  // Orient the upper bone using the minimal rotation from its rest-aligned direction.
  const upperRest = chain.restQuaternions.get(rootBone) ?? rootBone.quaternion;
  if (rootBone.parent) rootBone.parent.getWorldQuaternion(_parentWorld);
  else _parentWorld.identity();
  _zeroWorldQ.copy(_parentWorld).multiply(upperRest);
  _segLocal.copy(midBone.position).normalize();
  _zeroDir.copy(_segLocal).applyQuaternion(_zeroWorldQ);
  _segDir.subVectors(_midJoint, _joint).normalize();
  _deltaWorld.setFromUnitVectors(_zeroDir, _segDir);
  _desiredWorldQ.copy(_deltaWorld).multiply(_zeroWorldQ);
  _inverseParent.copy(_parentWorld).invert();
  rootBone.quaternion.copy(_inverseParent).multiply(_desiredWorldQ).normalize();
  clampBoneToConstraints(chain, rootBone);
  rootBone.updateMatrixWorld(true);

  // Orient the lower bone from the posed upper bone toward the ankle/end.
  midBone.getWorldPosition(_midJoint);
  rootBone.getWorldQuaternion(_parentWorld);
  const lowerRest = chain.restQuaternions.get(midBone) ?? midBone.quaternion;
  _zeroWorldQ.copy(_parentWorld).multiply(lowerRest);
  _zeroDir.copy(chain.tailLocal).normalize().applyQuaternion(_zeroWorldQ);
  _segDir.subVectors(_effector, _midJoint).normalize();
  _deltaWorld.setFromUnitVectors(_zeroDir, _segDir);
  _desiredWorldQ.copy(_deltaWorld).multiply(_zeroWorldQ);
  _inverseParent.copy(_parentWorld).invert();
  midBone.quaternion.copy(_inverseParent).multiply(_desiredWorldQ).normalize();
  clampBoneToConstraints(chain, midBone);
  midBone.updateMatrixWorld(true);

  last.localToWorld(_effector.copy(chain.tailLocal));
  return _effector.distanceTo(_target);
}

/** Solves one IK chain in world space with cyclic coordinate descent (CCD). Returns residual error. */
export function solveIKChain(chain: IkChain, iterations = chain.iterations): number {
  const last = chain.bones[chain.bones.length - 1];
  let rigRoot: THREE.Object3D = chain.bones[0];
  while (rigRoot.parent && (rigRoot.parent as THREE.Bone).isBone) rigRoot = rigRoot.parent;
  if (rigRoot.parent) {
    // Chain registered before the rig root was added to a scene: move the
    // target and pole target up to share the rig root's parent space.
    if (chain.target.parent === rigRoot) rigRoot.parent.add(chain.target);
    if (chain.poleTarget && chain.poleTarget.parent === rigRoot) rigRoot.parent.add(chain.poleTarget);
  }
  let root: THREE.Object3D = last;
  while (root.parent) root = root.parent;
  root.updateMatrixWorld(true);
  chain.target.updateWorldMatrix(true, false);
  chain.target.getWorldPosition(_target);

  if (hasPole(chain) && chain.bones.length === 2) {
    return solveTwoBonePole(chain);
  }

  let error = Number.POSITIVE_INFINITY;
  for (let iteration = 0; iteration < iterations; iteration++) {
    for (let i = chain.bones.length - 1; i >= 0; i--) {
      const bone = chain.bones[i];
      root.updateMatrixWorld(true);
      bone.getWorldPosition(_joint);
      last.localToWorld(_effector.copy(chain.tailLocal));
      _toEffector.subVectors(_effector, _joint);
      _toTarget.subVectors(_target, _joint);
      const effLen = _toEffector.length();
      const targetLen = _toTarget.length();
      if (effLen < 1e-7 || targetLen < 1e-7) continue;
      _toEffector.divideScalar(effLen);
      _toTarget.divideScalar(targetLen);
      _deltaWorld.setFromUnitVectors(_toEffector, _toTarget);
      if (bone.parent) {
        bone.parent.getWorldQuaternion(_parentWorld);
        _inverseParent.copy(_parentWorld).invert();
        _localDelta.copy(_inverseParent).multiply(_deltaWorld).multiply(_parentWorld);
      } else {
        _localDelta.copy(_deltaWorld);
      }
      bone.quaternion.premultiply(_localDelta).normalize();
      clampBoneToConstraints(chain, bone);
      bone.updateMatrixWorld(true);
    }
    root.updateMatrixWorld(true);
    last.localToWorld(_effector.copy(chain.tailLocal));

    if (hasPole(chain) && chain.bones.length >= 2) {
      const rootBone = chain.bones[0];
      const midBone = chain.bones[1];
      rootBone.getWorldPosition(_joint);
      midBone.getWorldPosition(_midJoint);
      _axis.subVectors(_effector, _joint);
      const axisLen = _axis.length();
      if (axisLen > 1e-7 && resolvePoleWorld(chain, _poleWorld)) {
        _axis.divideScalar(axisLen);

        // Project the current middle joint and the pole point onto the plane
        // perpendicular to the root->effector axis.
        _bendCurrent.subVectors(_midJoint, _joint);
        _bendCurrent.addScaledVector(_axis, -_bendCurrent.dot(_axis));
        _bendTarget.subVectors(_poleWorld, _joint);
        _bendTarget.addScaledVector(_axis, -_bendTarget.dot(_axis));
        if (_bendCurrent.lengthSq() > 1e-10 && _bendTarget.lengthSq() > 1e-10) {
          _bendCurrent.normalize();
          _bendTarget.normalize();
          _bendCross.crossVectors(_bendCurrent, _bendTarget);
          const angle = Math.atan2(_axis.dot(_bendCross), _bendCurrent.dot(_bendTarget));
          _bendDelta.setFromAxisAngle(_axis, angle);
          if (rootBone.parent) {
            rootBone.parent.getWorldQuaternion(_parentWorld);
            _inverseParent.copy(_parentWorld).invert();
            _localDelta.copy(_inverseParent).multiply(_bendDelta).multiply(_parentWorld);
          } else {
            _localDelta.copy(_bendDelta);
          }
          rootBone.quaternion.premultiply(_localDelta).normalize();
          clampBoneToConstraints(chain, rootBone);
          rootBone.updateMatrixWorld(true);
          root.updateMatrixWorld(true);
          last.localToWorld(_effector.copy(chain.tailLocal));
        }
      }
    }

    error = _effector.distanceTo(_target);
    if (error <= chain.tolerance) break;
  }
  if (chain.constraints.size > 0) {
    for (const bone of chain.bones) clampBoneToConstraints(chain, bone);
    root.updateMatrixWorld(true);
    last.localToWorld(_effector.copy(chain.tailLocal));
    error = _effector.distanceTo(_target);
  }
  return error;
}

/** Restores chain bones to their rest rotations captured when the chain was registered. */
export function resetIKChains(root: THREE.Object3D): void {
  const chains = collectIKChains(root);
  if (chains.length === 0) return;
  for (const chain of chains) {
    for (const bone of chain.bones) {
      const rest = chain.restQuaternions.get(bone);
      if (rest) bone.quaternion.copy(rest);
    }
  }
  root.updateMatrixWorld(true);
}

/**
 * Solves every registered IK chain in the scene using current target positions.
 * Pass `reset = true` for deterministic playback from the rest pose each frame.
 */
export function applyIK(root: THREE.Object3D, reset = false): number {
  const chains = collectIKChains(root);
  if (chains.length === 0) return 0;
  if (reset) resetIKChains(root);
  for (const chain of chains) solveIKChain(chain);
  root.updateMatrixWorld(true);
  return chains.length;
}

interface TransformSnapshot {
  object: THREE.Object3D;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
}

function sampleTimes(clip: THREE.AnimationClip): number[] {
  const times = new Set<number>([0, Math.max(0, clip.duration)]);
  const duration = Math.max(clip.duration, 0.001);
  const samples = Math.max(8, Math.min(48, Math.ceil(duration * 12)));
  for (let i = 0; i <= samples; i++) times.add(Number(((duration * i) / samples).toFixed(5)));
  for (const track of clip.tracks) {
    for (let i = 0; i < track.times.length; i++) {
      const t = track.times[i];
      if (t >= 0 && t <= clip.duration) times.add(Number(t.toFixed(5)));
    }
  }
  return [...times].sort((a, b) => a - b);
}

/**
 * Bakes IK chains into standard bone quaternion tracks for export. The original
 * clips are left untouched; target tracks and chain-bone tracks are replaced by
 * baked quaternion keyframes sampled over the clip duration.
 */
export function bakeIKClips(root: THREE.Object3D, clips: THREE.AnimationClip[]): THREE.AnimationClip[] {
  const chains = collectIKChains(root);
  if (chains.length === 0) return clips;
  const targetNames = new Set(chains.map((chain) => chain.targetName));
  for (const chain of chains) {
    if (chain.poleTargetName) targetNames.add(chain.poleTargetName);
  }
  const chainBoneNames = new Set(chains.flatMap((chain) => chain.bones.map((bone) => bone.name)));
  const rootObject: THREE.Object3D = (() => {
    let current: THREE.Object3D = root;
    while (current.parent) current = current.parent;
    return current;
  })();

  const snapshots: TransformSnapshot[] = [];
  rootObject.traverse((object) => {
    snapshots.push({
      object,
      position: object.position.clone(),
      quaternion: object.quaternion.clone(),
      scale: object.scale.clone(),
    });
  });
  const restore = (): void => {
    for (const snapshot of snapshots) {
      snapshot.object.position.copy(snapshot.position);
      snapshot.object.quaternion.copy(snapshot.quaternion);
      snapshot.object.scale.copy(snapshot.scale);
    }
    rootObject.updateMatrixWorld(true);
  };

  const bakedClips: THREE.AnimationClip[] = [];
  for (const clip of clips) {
    const times = sampleTimes(clip);
    const mixer = new THREE.AnimationMixer(rootObject);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();

    const values = new Map<string, Float32Array>();
    const chainBones = new Map<string, THREE.Bone>();
    for (const chain of chains) {
      for (const bone of chain.bones) {
        if (values.has(bone.name)) continue;
        values.set(bone.name, new Float32Array(times.length * 4));
        chainBones.set(bone.name, bone);
      }
    }

    times.forEach((time, timeIndex) => {
      mixer.setTime(time);
      rootObject.updateMatrixWorld(true);
      for (const chain of chains) {
        for (const bone of chain.bones) {
          const rest = chain.restQuaternions.get(bone);
          if (rest) bone.quaternion.copy(rest);
        }
      }
      rootObject.updateMatrixWorld(true);
      for (const chain of chains) solveIKChain(chain);
      for (const [name, bone] of chainBones) {
        const out = values.get(name)!;
        out[timeIndex * 4] = bone.quaternion.x;
        out[timeIndex * 4 + 1] = bone.quaternion.y;
        out[timeIndex * 4 + 2] = bone.quaternion.z;
        out[timeIndex * 4 + 3] = bone.quaternion.w;
      }
    });
    mixer.stopAllAction();
    mixer.uncacheRoot(rootObject);

    const keptTracks = clip.tracks.filter((track) => {
      const dot = track.name.lastIndexOf('.');
      const nodeName = dot >= 0 ? track.name.slice(0, dot) : track.name;
      if (targetNames.has(nodeName)) return false;
      if (chainBoneNames.has(nodeName)) return false;
      return true;
    });
    const timeArray = new Float32Array(times);
    for (const [name, trackValues] of values) {
      keptTracks.push(new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, timeArray, trackValues));
    }
    const baked = new THREE.AnimationClip(clip.name, clip.duration, keptTracks);
    baked.userData = { ...clip.userData };
    bakedClips.push(baked);
  }
  restore();
  return bakedClips;
}
