import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  mergeGeometries,
  mergeVertices,
  toCreasedNormals,
} from 'three/addons/utils/BufferGeometryUtils.js';

export type Vec3 = [number, number, number];

export interface GeoTransform {
  /** Translation in metres. */
  position?: Vec3;
  /** Euler rotation in radians (XYZ order). */
  rotation?: Vec3;
  /** Uniform number or per-axis scale. */
  scale?: Vec3 | number;
}

export interface PrimitiveOptions extends GeoTransform {
  segments?: number;
  widthSegments?: number;
  heightSegments?: number;
  depthSegments?: number;
  openEnded?: boolean;
  arc?: number;
}

const WELD_TOLERANCE = 1e-5;

/**
 * Spatial vertex welding: merges vertices whose positions are within `tolerance`
 * into shared indexed vertices. Other attributes keep the first representative's
 * values; normals are typically recomputed by the caller afterwards.
 */
function weldGeometry(
  geometry: THREE.BufferGeometry,
  tolerance: number,
  matchNormals = false,
): THREE.BufferGeometry {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position || position.count === 0) return geometry.clone();
  const normal = matchNormals
    ? (geometry.getAttribute('normal') as THREE.BufferAttribute | undefined)
    : undefined;
  const tol = Math.max(tolerance, 1e-9);
  const tolSq = tol * tol;
  const normalTol = 1e-4;

  const cells = new Map<string, number[]>();
  const representatives: number[] = [];
  const remap = new Uint32Array(position.count);

  for (let i = 0; i < position.count; i++) {
    const px = position.getX(i);
    const py = position.getY(i);
    const pz = position.getZ(i);
    const cx = Math.floor(px / tol);
    const cy = Math.floor(py / tol);
    const cz = Math.floor(pz / tol);

    let merged = -1;
    search: for (let ox = -1; ox <= 1 && merged < 0; ox++) {
      for (let oy = -1; oy <= 1 && merged < 0; oy++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = cells.get(`${cx + ox},${cy + oy},${cz + oz}`);
          if (!bucket) continue;
          for (const candidate of bucket) {
            const rep = representatives[candidate];
            const dx = px - position.getX(rep);
            const dy = py - position.getY(rep);
            const dz = pz - position.getZ(rep);
            if (dx * dx + dy * dy + dz * dz > tolSq) continue;
            if (normal) {
              if (
                Math.abs(normal.getX(i) - normal.getX(rep)) > normalTol ||
                Math.abs(normal.getY(i) - normal.getY(rep)) > normalTol ||
                Math.abs(normal.getZ(i) - normal.getZ(rep)) > normalTol
              ) {
                continue;
              }
            }
            merged = candidate;
            break search;
          }
        }
      }
    }

    if (merged < 0) {
      merged = representatives.length;
      representatives.push(i);
      const key = `${cx},${cy},${cz}`;
      let bucket = cells.get(key);
      if (!bucket) {
        bucket = [];
        cells.set(key, bucket);
      }
      bucket.push(merged);
    }
    remap[i] = merged;
  }

  const result = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const itemSize = attribute.itemSize;
    const interleaved = Boolean(
      (attribute as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute,
    );
    const sourceArray = interleaved
      ? undefined
      : (attribute as THREE.BufferAttribute).array;
    let targetArray: typeof sourceArray;
    if (sourceArray) {
      const SourceCtor = sourceArray.constructor as unknown as {
        new (length: number): typeof sourceArray;
      };
      targetArray = new SourceCtor(representatives.length * itemSize);
    } else {
      targetArray = new Float32Array(representatives.length * itemSize);
    }
    if (!targetArray) continue;
    for (let unique = 0; unique < representatives.length; unique++) {
      const source = representatives[unique];
      for (let component = 0; component < itemSize; component++) {
        targetArray[unique * itemSize + component] = interleaved
          ? attribute.getComponent(source, component)
          : (sourceArray as ArrayLike<number>)[source * itemSize + component];
      }
    }
    result.setAttribute(
      name,
      new THREE.BufferAttribute(targetArray as unknown as Float32Array, itemSize, attribute.normalized),
    );
  }

  const indexCount = geometry.index ? geometry.index.count : position.count;
  const indices =
    representatives.length > 65535
      ? new Uint32Array(indexCount)
      : new Uint16Array(indexCount);
  if (geometry.index) {
    for (let i = 0; i < indexCount; i++) {
      indices[i] = remap[geometry.index.getX(i)];
    }
  } else {
    for (let i = 0; i < indexCount; i++) {
      indices[i] = remap[i];
    }
  }
  result.setIndex(new THREE.BufferAttribute(indices, 1));
  for (const group of geometry.groups) {
    result.addGroup(group.start, group.count, group.materialIndex);
  }
  return result;
}

/** Welds duplicate vertices within `tolerance` into an indexed BufferGeometry. */
export function weldVertices(
  geometry: THREE.BufferGeometry,
  tolerance = WELD_TOLERANCE,
): THREE.BufferGeometry {
  return weldGeometry(geometry, tolerance);
}

function applyTransform<T extends THREE.BufferGeometry>(geometry: T, t: GeoTransform): T {
  if (!t.position && !t.rotation && t.scale === undefined) return geometry;
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3().fromArray(t.position ?? [0, 0, 0]);
  const quaternion = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(...(t.rotation ?? [0, 0, 0]), 'XYZ'),
  );
  const scale =
    t.scale === undefined
      ? new THREE.Vector3(1, 1, 1)
      : typeof t.scale === 'number'
        ? new THREE.Vector3(t.scale, t.scale, t.scale)
        : new THREE.Vector3().fromArray(t.scale);
  matrix.compose(position, quaternion, scale);
  geometry.applyMatrix4(matrix);
  return geometry;
}

export function box(
  width = 1,
  height = 1,
  depth = 1,
  options: PrimitiveOptions = {},
): THREE.BoxGeometry {
  const geometry = new THREE.BoxGeometry(
    width,
    height,
    depth,
    options.widthSegments ?? 1,
    options.heightSegments ?? 1,
    options.depthSegments ?? 1,
  );
  return applyTransform(geometry, options);
}

/** Rounded box with smooth corners. `segments` controls corner smoothness. */
export function roundedBox(
  width = 1,
  height = 1,
  depth = 1,
  radius = 0.08,
  options: PrimitiveOptions = {},
): THREE.BufferGeometry {
  const segments = Math.max(1, Math.round(options.segments ?? 3));
  const geometry = new RoundedBoxGeometry(width, height, depth, segments, radius);
  return applyTransform(geometry, options);
}

export function sphere(
  radius = 1,
  options: PrimitiveOptions = {},
): THREE.SphereGeometry {
  const geometry = new THREE.SphereGeometry(
    radius,
    options.widthSegments ?? 32,
    options.heightSegments ?? 16,
  );
  return applyTransform(geometry, options);
}

export function cylinder(
  radiusTop = 1,
  radiusBottom = 1,
  height = 1,
  options: PrimitiveOptions = {},
): THREE.CylinderGeometry {
  const geometry = new THREE.CylinderGeometry(
    radiusTop,
    radiusBottom,
    height,
    options.segments ?? 24,
    options.heightSegments ?? 1,
    options.openEnded ?? false,
  );
  return applyTransform(geometry, options);
}

export function cone(
  radius = 1,
  height = 1,
  options: PrimitiveOptions = {},
): THREE.CylinderGeometry {
  return cylinder(0, radius, height, options);
}

export function torus(
  radius = 1,
  tube = 0.25,
  options: PrimitiveOptions = {},
): THREE.TorusGeometry {
  const geometry = new THREE.TorusGeometry(
    radius,
    tube,
    options.segments ?? 16,
    options.widthSegments ?? 48,
    options.arc ?? Math.PI * 2,
  );
  return applyTransform(geometry, options);
}

export function capsule(
  radius = 0.5,
  length = 1,
  options: PrimitiveOptions = {},
): THREE.CapsuleGeometry {
  const geometry = new THREE.CapsuleGeometry(radius, length, options.heightSegments ?? 8, options.segments ?? 24);
  return applyTransform(geometry, options);
}

export function plane(
  width = 1,
  height = 1,
  options: PrimitiveOptions = {},
): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(
    width,
    height,
    options.widthSegments ?? 1,
    options.heightSegments ?? 1,
  );
  return applyTransform(geometry, options);
}

export function circle(
  radius = 1,
  options: PrimitiveOptions = {},
): THREE.CircleGeometry {
  const geometry = new THREE.CircleGeometry(radius, options.segments ?? 32);
  return applyTransform(geometry, options);
}

/** Bakes a position / rotation (radians) / scale transform into the geometry. */
export function apply<T extends THREE.BufferGeometry>(
  geometry: T,
  transform: GeoTransform,
): T {
  return applyTransform(geometry, transform);
}

/**
 * Merges compatible geometries. Indexing is normalized to non-indexed so
 * indexed primitives and non-indexed rounded boxes / CSG outputs can mix.
 * Missing attributes (notably `uv` on CSG outputs) are synthesized as zero-filled
 * attributes so CSG results can be merged with standard primitives.
 * Shared materials require `useGroups`.
 */
export function merge(
  geometries: THREE.BufferGeometry[],
  useGroups = false,
): THREE.BufferGeometry {
  if (geometries.length === 0) throw new Error('geo.merge requires at least one geometry.');
  const normalized = geometries.map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry));

  // Collect the union of attributes and a reference itemSize for each.
  const attributeSizes = new Map<string, number>();
  for (const geometry of normalized) {
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      if (!attributeSizes.has(name)) attributeSizes.set(name, attribute.itemSize);
    }
  }

  const unified = normalized.map((geometry) => {
    let target = geometry;
    for (const [name, itemSize] of attributeSizes) {
      if (target.getAttribute(name)) continue;
      if (target === geometry) target = geometry.clone();
      const count = target.getAttribute('position')?.count ?? 0;
      target.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(count * itemSize), itemSize),
      );
    }
    return target;
  });

  const merged = mergeGeometries(unified, useGroups);
  if (!merged) {
    throw new Error('geo.merge failed: all geometries must share the same attributes (position, normal, uv).');
  }
  // Re-index shared vertices (matching position, normal, and uv) to keep buffers compact.
  return mergeVertices(merged, 1e-4);
}

/** Recomputes creased normals. `creaseDeg` is the smoothing angle in degrees. */
export function smooth(
  geometry: THREE.BufferGeometry,
  creaseDeg = 60,
): THREE.BufferGeometry {
  const welded = weldVertices(geometry);
  const creased = toCreasedNormals(welded, THREE.MathUtils.degToRad(creaseDeg));
  // Keep the indexed/compact form while preserving creased normal splits.
  return weldGeometry(creased, WELD_TOLERANCE, true);
}

export type SculptBrush = 'clay' | 'inflate' | 'flatten' | 'pinch' | 'smooth' | 'crease';
export type SculptFalloff = 'smooth' | 'sharp' | 'linear';

export interface SculptOp {
  brush?: SculptBrush;
  /** Brush center in metres. */
  center: Vec3;
  /** Optional directional displacement override. */
  delta?: Vec3;
  strength?: number;
  /** Uniform radius or per-axis ellipsoid radii [rx, ry, rz]. */
  radius: number | Vec3;
  falloff?: SculptFalloff;
  /** Mirrors the brush across the X axis (center.x and delta.x are negated). */
  symmetric?: boolean;
}

function sculptFalloff(falloff: SculptFalloff, t: number): number {
  const clamped = THREE.MathUtils.clamp(t, 0, 1);
  if (falloff === 'linear') return 1 - clamped;
  if (falloff === 'sharp') return Math.pow(1 - clamped, 3);
  const w = 1 - clamped;
  return w * w * (3 - 2 * w);
}

function buildAdjacency(geometry: THREE.BufferGeometry): Map<number, Set<number>> {
  const adjacency = new Map<number, Set<number>>();
  const connect = (a: number, b: number): void => {
    let list = adjacency.get(a);
    if (!list) {
      list = new Set<number>();
      adjacency.set(a, list);
    }
    list.add(b);
  };
  const index = geometry.index;
  const count = geometry.getAttribute('position')?.count ?? 0;
  if (index) {
    const array = index.array;
    for (let i = 0; i + 2 < array.length; i += 3) {
      const a = array[i];
      const b = array[i + 1];
      const c = array[i + 2];
      connect(a, b);
      connect(b, a);
      connect(b, c);
      connect(c, b);
      connect(c, a);
      connect(a, c);
    }
  } else {
    for (let i = 0; i + 2 < count; i += 3) {
      const a = i;
      const b = i + 1;
      const c = i + 2;
      connect(a, b);
      connect(b, a);
      connect(b, c);
      connect(c, b);
      connect(c, a);
      connect(a, c);
    }
  }
  return adjacency;
}

function applySculptOp(
  geometry: THREE.BufferGeometry,
  brush: SculptBrush,
  center: Vec3,
  delta: Vec3,
  strength: number,
  radii: Vec3,
  falloff: SculptFalloff,
  centerline: 'none' | 'clamp' | 'skip' = 'none',
): void {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position) return;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const count = position.count;
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radii;
  const [dx, dy, dz] = delta;
  const deltaLen = Math.hypot(dx, dy, dz);
  const hasDelta = deltaLen > 1e-12;

  const weightAt = (x: number, y: number, z: number): number => {
    const ex = (x - cx) / rx;
    const ey = (y - cy) / ry;
    const ez = (z - cz) / rz;
    const t2 = ex * ex + ey * ey + ez * ez;
    if (t2 >= 1) return 0;
    return sculptFalloff(falloff, Math.sqrt(t2));
  };

  if (brush === 'smooth') {
    const adjacency = buildAdjacency(geometry);
    const original = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      original[i * 3] = position.getX(i);
      original[i * 3 + 1] = position.getY(i);
      original[i * 3 + 2] = position.getZ(i);
    }
    const blend = THREE.MathUtils.clamp(strength, 0, 1);
    for (let i = 0; i < count; i++) {
      const x = original[i * 3];
      const y = original[i * 3 + 1];
      const z = original[i * 3 + 2];
      if (centerline === 'skip' && Math.abs(x) < 1e-4) continue;
      const weight = weightAt(x, y, z);
      if (weight <= 0) continue;
      const neighbors = adjacency.get(i);
      if (!neighbors || neighbors.size === 0) continue;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const j of neighbors) {
        sx += original[j * 3];
        sy += original[j * 3 + 1];
        sz += original[j * 3 + 2];
      }
      const inv = 1 / neighbors.size;
      const factor = blend * weight;
      const nextX = centerline === 'clamp' && Math.abs(x) < 1e-4 ? x : x + (sx * inv - x) * factor;
      position.setXYZ(
        i,
        nextX,
        y + (sy * inv - y) * factor,
        z + (sz * inv - z) * factor,
      );
    }
    geometry.computeVertexNormals();
    return;
  }

  let planeNormal: THREE.Vector3 | null = null;
  if (brush === 'flatten') {
    if (hasDelta) {
      planeNormal = new THREE.Vector3(dx, dy, dz).normalize();
    } else {
      const average = new THREE.Vector3();
      if (normal) {
        for (let i = 0; i < count; i++) {
          const weight = weightAt(position.getX(i), position.getY(i), position.getZ(i));
          if (weight <= 0) continue;
          average.x += normal.getX(i) * weight;
          average.y += normal.getY(i) * weight;
          average.z += normal.getZ(i) * weight;
        }
      }
      if (average.lengthSq() < 1e-12) average.set(0, 1, 0);
      planeNormal = average.normalize();
    }
  }

  for (let i = 0; i < count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const onCenterline = Math.abs(x) < 1e-4;
    if (onCenterline && centerline === 'skip') continue;
    const weight = weightAt(x, y, z);
    if (weight <= 0) continue;

    let px = 0;
    let py = 0;
    let pz = 0;
    if (brush === 'pinch') {
      px = (cx - x) * strength * weight + dx * strength * weight;
      py = (cy - y) * strength * weight + dy * strength * weight;
      pz = (cz - z) * strength * weight + dz * strength * weight;
    } else if (brush === 'flatten' && planeNormal) {
      const distance = (x - cx) * planeNormal.x + (y - cy) * planeNormal.y + (z - cz) * planeNormal.z;
      const amount = -distance * strength * weight;
      px = planeNormal.x * amount;
      py = planeNormal.y * amount;
      pz = planeNormal.z * amount;
    } else {
      let nx = normal ? normal.getX(i) : 0;
      let ny = normal ? normal.getY(i) : 1;
      let nz = normal ? normal.getZ(i) : 0;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-12) {
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
      } else {
        nx = 0;
        ny = 1;
        nz = 0;
      }
      if (brush === 'crease') {
        if (hasDelta) {
          px = dx * strength * weight;
          py = dy * strength * weight;
          pz = dz * strength * weight;
        } else {
          px = -nx * strength * weight;
          py = -ny * strength * weight;
          pz = -nz * strength * weight;
        }
      } else if (brush === 'inflate') {
        const magnitude = hasDelta ? deltaLen : 1;
        px = (nx * magnitude + dx * 0.5) * strength * weight;
        py = (ny * magnitude + dy * 0.5) * strength * weight;
        pz = (nz * magnitude + dz * 0.5) * strength * weight;
      } else {
        // clay (also the fallback for any unknown brush name)
        if (hasDelta) {
          px = dx * strength * weight;
          py = dy * strength * weight;
          pz = dz * strength * weight;
        } else {
          px = nx * strength * weight;
          py = ny * strength * weight;
          pz = nz * strength * weight;
        }
      }
    }
    // Symmetry-plane vertices stay on X = 0 instead of being split by mirrored ops.
    if (onCenterline && centerline === 'clamp') px = 0;
    position.setXYZ(i, x + px, y + py, z + pz);
  }
  geometry.computeVertexNormals();
}

/**
 * Applies sculpt-like brush operations to a cloned geometry and recomputes
 * vertex normals. Supports clay, inflate, flatten, pinch, smooth, and crease
 * brushes with optional X-axis symmetry.
 */
export function sculpt(
  geometry: THREE.BufferGeometry,
  ops: SculptOp[],
): THREE.BufferGeometry {
  let result = geometry.clone();
  if (!result.getAttribute('position')) return result;
  result = weldVertices(result);
  if (!result.getAttribute('normal')) result.computeVertexNormals();

  for (const op of ops) {
    const radius = op.radius;
    const radii: Vec3 = typeof radius === 'number' ? [radius, radius, radius] : radius;
    if (radii[0] <= 0 || radii[1] <= 0 || radii[2] <= 0) continue;
    const brush = op.brush ?? 'clay';
    const falloff = op.falloff ?? 'smooth';
    const strength = op.strength ?? 1;
    const center = op.center;
    const delta = op.delta ?? [0, 0, 0];

    applySculptOp(
      result,
      brush,
      center,
      delta,
      strength,
      radii,
      falloff,
      op.symmetric ? 'clamp' : 'none',
    );
    if (op.symmetric) {
      applySculptOp(
        result,
        brush,
        [-center[0], center[1], center[2]],
        [-delta[0], delta[1], delta[2]],
        strength,
        radii,
        falloff,
        'skip',
      );
    }
  }
  result = weldVertices(result);
  result.computeVertexNormals();
  return result;
}

export type DeformAxis = 'x' | 'y' | 'z';

export interface DeformOp {
  type: 'bend' | 'twist' | 'taper' | 'wave';
  axis?: DeformAxis;
  /** Bend/twist angle in radians (alias: strength/amount). */
  angle?: number;
  strength?: number;
  amount?: number;
  turns?: number;
  /** Taper scale at the positive end of the axis (default 0.5). */
  factor?: number;
  amplitude?: number;
  frequency?: number;
  phase?: number;
  wavelength?: number;
}

const AXIS_INDEX: Record<DeformAxis, number> = { x: 0, y: 1, z: 2 };
const AXIS_PERP: Record<DeformAxis, [number, number]> = {
  x: [1, 2],
  y: [0, 2],
  z: [0, 1],
};

function axisBounds(array: ArrayLike<number>, axis: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < array.length; i += 3) {
    const value = array[i + axis];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 0];
  return [min, max];
}

/** Applies procedural bend / twist / taper / wave deformations to a cloned geometry. */
export function deform(
  geometry: THREE.BufferGeometry,
  ops: DeformOp[],
): THREE.BufferGeometry {
  const result = geometry.clone();
  const position = result.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position) return result;
  const array = position.array as unknown as number[];

  for (const op of ops) {
    const axisName = op.axis ?? 'y';
    const axis = AXIS_INDEX[axisName] ?? 1;
    const [p1, p2] = AXIS_PERP[axisName] ?? AXIS_PERP.y;
    const [minA, maxA] = axisBounds(array, axis);
    const extent = maxA - minA;
    const midA = (minA + maxA) / 2;
    const [minP1, maxP1] = axisBounds(array, p1);
    const [minP2, maxP2] = axisBounds(array, p2);
    const midP1 = (minP1 + maxP1) / 2;
    const midP2 = (minP2 + maxP2) / 2;

    if (op.type === 'bend') {
      const totalAngle = op.angle ?? op.strength ?? op.amount ?? 0.5;
      if (Math.abs(extent) < 1e-9 || Math.abs(totalAngle) < 1e-9) continue;
      const radius = extent / totalAngle;
      for (let i = 0; i < array.length; i += 3) {
        const u = array[i + axis] - midA;
        const v = array[i + p1];
        const theta = u / radius;
        const offset = radius - v;
        array[i + axis] = midA + offset * Math.sin(theta);
        array[i + p1] = radius - offset * Math.cos(theta);
      }
    } else if (op.type === 'twist') {
      let totalAngle: number;
      if (op.angle !== undefined) totalAngle = op.angle;
      else if (op.turns !== undefined) totalAngle = op.turns * Math.PI * 2;
      else if (op.strength !== undefined) totalAngle = op.strength;
      else if (op.amount !== undefined) totalAngle = op.amount;
      else totalAngle = 1;
      if (Math.abs(extent) < 1e-9 || Math.abs(totalAngle) < 1e-9) continue;
      for (let i = 0; i < array.length; i += 3) {
        const t = (array[i + axis] - midA) / extent;
        const theta = totalAngle * t;
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        const a = array[i + p1] - midP1;
        const b = array[i + p2] - midP2;
        array[i + p1] = midP1 + a * c - b * s;
        array[i + p2] = midP2 + a * s + b * c;
      }
    } else if (op.type === 'taper') {
      if (Math.abs(extent) < 1e-9) continue;
      const factor =
        op.factor ?? (op.amount !== undefined ? 1 - op.amount : op.strength !== undefined ? op.strength : 0.5);
      for (let i = 0; i < array.length; i += 3) {
        const t = (array[i + axis] - minA) / extent;
        const scale = 1 + (factor - 1) * THREE.MathUtils.clamp(t, 0, 1);
        array[i + p1] = midP1 + (array[i + p1] - midP1) * scale;
        array[i + p2] = midP2 + (array[i + p2] - midP2) * scale;
      }
    } else if (op.type === 'wave') {
      const amplitude = op.amplitude ?? op.strength ?? op.amount ?? 0.1;
      const frequency = op.frequency ?? 1;
      const phase = op.phase ?? 0;
      const waveNumber =
        op.wavelength !== undefined && op.wavelength !== 0
          ? (Math.PI * 2) / op.wavelength
          : frequency * Math.PI * 2;
      for (let i = 0; i < array.length; i += 3) {
        const offset = Math.sin(array[i + axis] * waveNumber + phase) * amplitude;
        array[i + p1] += offset;
      }
    }
  }
  position.needsUpdate = true;
  result.computeVertexNormals();
  return result;
}

export interface NoiseOptions {
  amplitude?: number;
  frequency?: number;
  octaves?: number;
  seed?: number;
  /** Per-axis multiplier for displacement, e.g. [1, 1, 0]. */
  axisMask?: Vec3 | number;
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) +
    Math.imul(y | 0, 668265263) +
    Math.imul(z | 0, 2147483647) +
    Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  return lerp(
    lerp(lerp(c000, c100, ux), lerp(c010, c110, ux), uy),
    lerp(lerp(c001, c101, ux), lerp(c011, c111, ux), uy),
    uz,
  );
}

function fractalNoise3(
  x: number,
  y: number,
  z: number,
  octaves: number,
  seed: number,
): number {
  let total = 0;
  let norm = 0;
  let amplitude = 1;
  let frequency = 1;
  const count = Math.max(1, Math.floor(octaves));
  for (let octave = 0; octave < count; octave++) {
    total +=
      valueNoise3(x * frequency, y * frequency, z * frequency, seed + octave * 101) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return norm > 0 ? total / norm : 0;
}

/** Deterministically displaces vertices along their normals with fractal 3D noise. */
export function noise(
  geometry: THREE.BufferGeometry,
  options: NoiseOptions = {},
): THREE.BufferGeometry {
  const result = geometry.clone();
  const position = result.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position) return result;
  if (!result.getAttribute('normal')) result.computeVertexNormals();
  const normal = result.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!normal) return result;

  const amplitude = options.amplitude ?? 0.05;
  const frequency = options.frequency ?? 1;
  const octaves = options.octaves ?? 3;
  const seed = options.seed ?? 0;
  const mask = options.axisMask;
  const maskX = mask === undefined ? 1 : typeof mask === 'number' ? mask : mask[0];
  const maskY = mask === undefined ? 1 : typeof mask === 'number' ? mask : mask[1];
  const maskZ = mask === undefined ? 1 : typeof mask === 'number' ? mask : mask[2];

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const value =
      fractalNoise3(x * frequency, y * frequency, z * frequency, octaves, seed) * amplitude;
    position.setXYZ(
      i,
      x + normal.getX(i) * value * maskX,
      y + normal.getY(i) * value * maskY,
      z + normal.getZ(i) * value * maskZ,
    );
  }
  position.needsUpdate = true;
  result.computeVertexNormals();
  return result;
}

export type AutoUVMode = 'box' | 'cylindrical';

export interface AutoUVOptions {
  /** Projection mode: `box` uses dominant-normal triplanar planes; `cylindrical` wraps around Y. */
  mode?: AutoUVMode;
  /** UV repetitions across the normalized local bounds (number or `[u, v]`, default 1). */
  scale?: number | [number, number];
  /** Margin in UV units kept around each tile before scaling (0-0.49, default 0). */
  padding?: number;
}

/**
 * Generates a clean `uv` attribute for procedural or CSG geometries that lost
 * usable texture coordinates. Clones the input geometry, preserves its indexed
 * or non-indexed topology, and maps local positions into `[padding, 1-padding]`
 * before applying `scale`. Existing `uv` attributes are replaced.
 */
export function autoUV(
  geometry: THREE.BufferGeometry,
  options: AutoUVOptions = {},
): THREE.BufferGeometry {
  const result = geometry.clone();
  const position = result.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position) {
    result.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(0), 2));
    return result;
  }

  const count = position.count;
  let normal = result.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!normal || normal.count !== count) {
    result.computeVertexNormals();
    normal = result.getAttribute('normal') as THREE.BufferAttribute | undefined;
  }

  const mode: AutoUVMode = options.mode === 'cylindrical' ? 'cylindrical' : 'box';
  const scaleRaw = options.scale ?? 1;
  const [rawScaleU, rawScaleV] = Array.isArray(scaleRaw) ? scaleRaw : [scaleRaw, scaleRaw];
  const scaleU = Number.isFinite(rawScaleU) && rawScaleU > 0 ? rawScaleU : 1;
  const scaleV = Number.isFinite(rawScaleV) && rawScaleV > 0 ? rawScaleV : 1;
  const paddingRaw = options.padding ?? 0;
  const padding = THREE.MathUtils.clamp(Number.isFinite(paddingRaw) ? paddingRaw : 0, 0, 0.49);
  const inset = 1 - padding * 2;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    minX = minY = minZ = 0;
    maxX = maxY = maxZ = 0;
  }
  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const extentX = maxX - minX;
  const extentY = maxY - minY;
  const extentZ = maxZ - minZ;
  const maxExtent = Math.max(extentX, extentY, extentZ) || 1;
  const height = extentY || 1;

  const centered = (value: number, center: number): number =>
    THREE.MathUtils.clamp(0.5 + (value - center) / maxExtent, 0, 1);
  const mapTile = (value: number, scale: number): number => {
    const safe = Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
    return (padding + safe * inset) * scale;
  };

  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    let u: number;
    let v: number;

    if (mode === 'cylindrical') {
      const ny = Math.abs(normal ? normal.getY(i) : 0);
      if (ny > 0.75) {
        // Caps use a planar top/bottom projection instead of pinching at the pole.
        u = centered(x, centerX);
        v = centered(z, centerZ);
      } else {
        const dx = x - centerX;
        const dz = z - centerZ;
        u = Math.hypot(dx, dz) < 1e-9 ? 0.5 : Math.atan2(dz, dx) / (Math.PI * 2) + 0.5;
        v = (y - minY) / height;
      }
    } else {
      const nx = normal ? normal.getX(i) : 0;
      const ny = normal ? normal.getY(i) : 1;
      const nz = normal ? normal.getZ(i) : 0;
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);
      const az = Math.abs(nz);
      if (ax >= ay && ax >= az) {
        u = centered(z, centerZ);
        v = centered(y, centerY);
      } else if (ay >= ax && ay >= az) {
        u = centered(x, centerX);
        v = centered(z, centerZ);
      } else {
        u = centered(x, centerX);
        v = centered(y, centerY);
      }
    }

    uv[i * 2] = mapTile(u, scaleU);
    uv[i * 2 + 1] = mapTile(v, scaleV);
  }

  result.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return result;
}

/** Midpoint triangle subdivision (up to 2 iterations), preserving all vertex attributes. */
export function subdivide(
  geometry: THREE.BufferGeometry,
  iterations = 1,
): THREE.BufferGeometry {
  const rounds = THREE.MathUtils.clamp(Math.floor(iterations), 0, 2);
  if (rounds <= 0) return geometry.clone();
  if (!geometry.getAttribute('position')) return geometry.clone();

  let current = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const order = [0, 3, 5, 1, 4, 3, 2, 5, 4, 3, 4, 5];

  for (let round = 0; round < rounds; round++) {
    const next = new THREE.BufferGeometry();
    for (const [name, raw] of Object.entries(current.attributes)) {
      const attribute = raw as THREE.BufferAttribute;
      const itemSize = attribute.itemSize;
      const source = attribute.array as unknown as ArrayLike<number>;
      const sourceCount = attribute.count;
      const triangles = Math.floor(sourceCount / 3);
      const out = new Float32Array(triangles * 12 * itemSize);
      const values = new Float32Array(6);

      for (let tri = 0; tri < triangles; tri++) {
        const base = tri * 3;
        const outBase = tri * 12;
        for (let comp = 0; comp < itemSize; comp++) {
          const v0 = source[base * itemSize + comp];
          const v1 = source[(base + 1) * itemSize + comp];
          const v2 = source[(base + 2) * itemSize + comp];
          values[0] = v0;
          values[1] = v1;
          values[2] = v2;
          values[3] = (v0 + v1) * 0.5;
          values[4] = (v1 + v2) * 0.5;
          values[5] = (v2 + v0) * 0.5;
          for (let k = 0; k < 12; k++) {
            out[(outBase + k) * itemSize + comp] = values[order[k]];
          }
        }
      }
      next.setAttribute(name, new THREE.BufferAttribute(out, itemSize));
    }
    next.morphAttributes = current.morphAttributes;
    current = next;
  }
  current = weldVertices(current);
  current.computeVertexNormals();
  return current;
}

export type Vec2 = [number, number];
export type Point2 = Vec2 | THREE.Vector2 | { x: number; y: number };
export type PathPoint = Vec3 | THREE.Vector3;

function toPoint2(point: Point2): THREE.Vector2 {
  if (Array.isArray(point)) return new THREE.Vector2(point[0], point[1]);
  return new THREE.Vector2(point.x, point.y);
}

function toPoint3(point: PathPoint): THREE.Vector3 {
  if (Array.isArray(point)) return new THREE.Vector3(point[0], point[1], point[2]);
  return new THREE.Vector3(point.x, point.y, point.z);
}

export interface LatheOptions extends PrimitiveOptions {
  radialSegments?: number;
  phiStart?: number;
  phiLength?: number;
}

/** Revolves a 2D profile ([radius, height] pairs) around the Y axis. */
export function lathe(
  points: Point2[],
  options: LatheOptions = {},
): THREE.BufferGeometry {
  if (points.length < 2) throw new Error('geo.lathe requires at least two profile points.');
  const profile = points.map(toPoint2);
  const geometry = new THREE.LatheGeometry(
    profile,
    options.segments ?? options.radialSegments ?? 24,
    options.phiStart ?? 0,
    options.phiLength ?? Math.PI * 2,
  );
  // Weld the phi = 0 / 2*PI seam (and coincident pole vertices) before normals.
  const welded = weldVertices(geometry);
  welded.computeVertexNormals();
  return applyTransform(welded, options);
}

export interface TubeOptions extends PrimitiveOptions {
  tubularSegments?: number;
  radialSegments?: number;
  radius?: number;
  closed?: boolean;
  /** Radial multiplier at normalized path position t in [0, 1]. */
  taper?: (t: number) => number;
  curveType?: 'centripetal' | 'chordal' | 'catmullrom';
  tension?: number;
}

/** Sweeps a circular cross-section along a 3D polyline/spline path. */
export function tube(
  points: PathPoint[],
  options: TubeOptions = {},
): THREE.TubeGeometry {
  if (points.length < 2) throw new Error('geo.tube requires at least two path points.');
  const path = new THREE.CatmullRomCurve3(
    points.map(toPoint3),
    options.closed ?? false,
    options.curveType ?? 'centripetal',
    options.tension ?? 0.5,
  );
  const tubularSegments = Math.max(1, Math.floor(options.segments ?? options.tubularSegments ?? 32));
  const radialSegments = Math.max(3, Math.floor(options.radialSegments ?? 12));
  const radius = options.radius ?? 0.1;
  const closed = options.closed ?? false;
  const geometry = new THREE.TubeGeometry(
    path,
    tubularSegments,
    radius,
    radialSegments,
    closed,
  );

  if (options.taper) {
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const ringStride = radialSegments + 1;
    for (let i = 0; i <= tubularSegments; i++) {
      const t = closed && i === tubularSegments ? 0 : i / tubularSegments;
      const scale = options.taper(t);
      if (!Number.isFinite(scale) || scale === 1) continue;
      const center = path.getPointAt(t);
      for (let j = 0; j < ringStride; j++) {
        const index = i * ringStride + j;
        if (index >= position.count) break;
        position.setXYZ(
          index,
          center.x + (position.getX(index) - center.x) * scale,
          center.y + (position.getY(index) - center.y) * scale,
          center.z + (position.getZ(index) - center.z) * scale,
        );
      }
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  return applyTransform(geometry, options);
}

export interface ExtrudeOptions extends PrimitiveOptions {
  depth?: number;
  steps?: number;
  bevelEnabled?: boolean;
  bevelThickness?: number;
  bevelSize?: number;
  bevelOffset?: number;
  bevelSegments?: number;
  curveSegments?: number;
  holes?: Point2[][];
}

/** Extrudes a closed 2D shape outline along +Z with optional holes and bevels. */
export function extrude(
  shapePoints: Point2[],
  options: ExtrudeOptions = {},
): THREE.ExtrudeGeometry {
  if (shapePoints.length < 3) throw new Error('geo.extrude requires at least three shape points.');
  const shape = new THREE.Shape(shapePoints.map(toPoint2));
  if (options.holes) {
    for (const holePoints of options.holes) {
      if (holePoints.length < 3) continue;
      shape.holes.push(new THREE.Path(holePoints.map(toPoint2)));
    }
  }
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: options.depth ?? 1,
    steps: options.steps ?? 1,
    curveSegments: options.curveSegments ?? 12,
    bevelEnabled: options.bevelEnabled ?? false,
    bevelThickness: options.bevelThickness ?? 0.2,
    bevelSize: options.bevelSize ?? 0.1,
    bevelOffset: options.bevelOffset ?? 0,
    bevelSegments: options.bevelSegments ?? 3,
  });
  return applyTransform(geometry, options);
}

/** Frees the GPU buffers owned by a geometry. */
export function dispose(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
}
