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
 * Shared materials require `useGroups`; all inputs must have the same attributes.
 */
export function merge(
  geometries: THREE.BufferGeometry[],
  useGroups = false,
): THREE.BufferGeometry {
  if (geometries.length === 0) throw new Error('geo.merge requires at least one geometry.');
  const normalized = geometries.map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry));
  const merged = mergeGeometries(normalized, useGroups);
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

/** Frees the GPU buffers owned by a geometry. */
export function dispose(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
}
