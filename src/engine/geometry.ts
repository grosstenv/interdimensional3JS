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
  return toCreasedNormals(geometry, THREE.MathUtils.degToRad(creaseDeg));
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
      position.setXYZ(
        i,
        x + (sx * inv - x) * factor,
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
  const result = geometry.clone();
  if (!result.getAttribute('position')) return result;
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

    applySculptOp(result, brush, center, delta, strength, radii, falloff);
    if (op.symmetric) {
      applySculptOp(
        result,
        brush,
        [-center[0], center[1], center[2]],
        [-delta[0], delta[1], delta[2]],
        strength,
        radii,
        falloff,
      );
    }
  }
  result.computeVertexNormals();
  return result;
}

/** Frees the GPU buffers owned by a geometry. */
export function dispose(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
}
