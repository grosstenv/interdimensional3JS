import * as THREE from 'three';
import type { Vec3 } from './geometry';

export type SelfCheckSeverity = 'error' | 'warning';

export type SelfCheckCode =
  | 'empty-scene'
  | 'floating-part'
  | 'mesh-overlap'
  | 'off-balance'
  | 'no-ground-support';

export interface SelfCheckIssue {
  code: SelfCheckCode;
  severity: SelfCheckSeverity;
  message: string;
  objects: string[];
  details?: Record<string, unknown>;
}

export interface SelfCheckOptions {
  /** Ground plane height. Default 0. */
  groundY?: number;
  /** Distance within which parts count as touching / ground-contacting. Default 0.02. */
  contactTolerance?: number;
  /** Minimum AABB intersection volume ratio (of the smaller mesh) to flag overlap. Default 0.35. */
  overlapThreshold?: number;
  /** Minimum intersecting triangle pairs to treat an overlapping AABB pair as a real mesh overlap. Default 8. */
  minOverlapTriangles?: number;
  /** Allowed center-of-mass margin outside the support footprint. Default 0.02. */
  balanceMargin?: number;
  /** Maximum triangle intersections checked per mesh pair before short-circuiting. Default 400. */
  maxTriangleChecks?: number;
}

export interface SelfCheckSupport {
  min: Vec3;
  max: Vec3;
}

export interface SelfCheckReport {
  ok: boolean;
  issues: SelfCheckIssue[];
  summary: {
    errors: number;
    warnings: number;
    meshes: number;
    floatingParts: number;
    overlaps: number;
    balanced: boolean;
    comInsideSupport: boolean;
  };
  centerOfMass: Vec3;
  support: SelfCheckSupport | null;
  bounds: SelfCheckSupport | null;
}

interface MeshSample {
  object: THREE.Mesh;
  name: string;
  box: THREE.Box3;
  volume: number;
  triangles: Float32Array;
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  const result = Math.round(value * factor) / factor;
  return Object.is(result, -0) ? 0 : result;
}

function vec3(v: THREE.Vector3): Vec3 {
  return [round(v.x), round(v.y), round(v.z)];
}

function boxFromMesh(mesh: THREE.Mesh): THREE.Box3 {
  const box = new THREE.Box3().setFromObject(mesh);
  if (!box.isEmpty()) return box;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const local = mesh.geometry.boundingBox;
  if (!local) return new THREE.Box3();
  return local.clone().applyMatrix4(mesh.matrixWorld);
}

function worldTriangles(mesh: THREE.Mesh): Float32Array {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  if (!position || position.count === 0) return new Float32Array();
  const index = geometry.index;
  const triCount = Math.floor((index ? index.count : position.count) / 3);
  const result = new Float32Array(triCount * 9);
  const vertex = new THREE.Vector3();
  let out = 0;
  const push = (vertexIndex: number): void => {
    vertex.fromBufferAttribute(position as THREE.BufferAttribute, vertexIndex).applyMatrix4(mesh.matrixWorld);
    result[out++] = vertex.x;
    result[out++] = vertex.y;
    result[out++] = vertex.z;
  };
  for (let t = 0; t < triCount; t++) {
    if (index) {
      push(index.getX(t * 3));
      push(index.getX(t * 3 + 1));
      push(index.getX(t * 3 + 2));
    } else {
      push(t * 3);
      push(t * 3 + 1);
      push(t * 3 + 2);
    }
  }
  return result;
}

function boxesOverlap(a: THREE.Box3, b: THREE.Box3, tolerance: number): boolean {
  return (
    a.min.x <= b.max.x + tolerance &&
    a.max.x >= b.min.x - tolerance &&
    a.min.y <= b.max.y + tolerance &&
    a.max.y >= b.min.y - tolerance &&
    a.min.z <= b.max.z + tolerance &&
    a.max.z >= b.min.z - tolerance
  );
}

function intersectionBox(a: THREE.Box3, b: THREE.Box3): THREE.Box3 | null {
  const min = new THREE.Vector3(Math.max(a.min.x, b.min.x), Math.max(a.min.y, b.min.y), Math.max(a.min.z, b.min.z));
  const max = new THREE.Vector3(Math.min(a.max.x, b.max.x), Math.min(a.max.y, b.max.y), Math.min(a.max.z, b.max.z));
  if (min.x >= max.x || min.y >= max.y || min.z >= max.z) return null;
  return new THREE.Box3(min, max);
}

function boxVolume(box: THREE.Box3): number {
  const size = box.getSize(new THREE.Vector3());
  return Math.max(0, size.x) * Math.max(0, size.y) * Math.max(0, size.z);
}

function triangleBoxOverlap(tri: Float32Array, offset: number, box: THREE.Box3): boolean {
  const x0 = tri[offset], y0 = tri[offset + 1], z0 = tri[offset + 2];
  const x1 = tri[offset + 3], y1 = tri[offset + 4], z1 = tri[offset + 5];
  const x2 = tri[offset + 6], y2 = tri[offset + 7], z2 = tri[offset + 8];
  const minX = Math.min(x0, x1, x2), maxX = Math.max(x0, x1, x2);
  const minY = Math.min(y0, y1, y2), maxY = Math.max(y0, y1, y2);
  const minZ = Math.min(z0, z1, z2), maxZ = Math.max(z0, z1, z2);
  return maxX >= box.min.x && minX <= box.max.x && maxY >= box.min.y && minY <= box.max.y && maxZ >= box.min.z && minZ <= box.max.z;
}

const EPS = 1e-7;

/** Möller–Trumbore segment (p0->p1) / triangle intersection test. */
function segmentIntersectsTriangle(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
): boolean {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const e1 = new THREE.Vector3().subVectors(b, a);
  const e2 = new THREE.Vector3().subVectors(c, a);
  const h = new THREE.Vector3().crossVectors(dir, e2);
  const det = e1.dot(h);
  if (det > -EPS && det < EPS) return false;
  const inv = 1 / det;
  const s = new THREE.Vector3().subVectors(p0, a);
  const u = s.dot(h) * inv;
  if (u < -EPS || u > 1 + EPS) return false;
  const q = new THREE.Vector3().crossVectors(s, e1);
  const v = dir.dot(q) * inv;
  if (v < -EPS || u + v > 1 + EPS) return false;
  const t = e2.dot(q) * inv;
  return t >= -EPS && t <= 1 + EPS;
}

function trianglesIntersect(a: Float32Array, ao: number, b: Float32Array, bo: number): boolean {
  const av0 = new THREE.Vector3(a[ao], a[ao + 1], a[ao + 2]);
  const av1 = new THREE.Vector3(a[ao + 3], a[ao + 4], a[ao + 5]);
  const av2 = new THREE.Vector3(a[ao + 6], a[ao + 7], a[ao + 8]);
  const bv0 = new THREE.Vector3(b[bo], b[bo + 1], b[bo + 2]);
  const bv1 = new THREE.Vector3(b[bo + 3], b[bo + 4], b[bo + 5]);
  const bv2 = new THREE.Vector3(b[bo + 6], b[bo + 7], b[bo + 8]);
  if (segmentIntersectsTriangle(av0, av1, bv0, bv1, bv2)) return true;
  if (segmentIntersectsTriangle(av1, av2, bv0, bv1, bv2)) return true;
  if (segmentIntersectsTriangle(av2, av0, bv0, bv1, bv2)) return true;
  if (segmentIntersectsTriangle(bv0, bv1, av0, av1, av2)) return true;
  if (segmentIntersectsTriangle(bv1, bv2, av0, av1, av2)) return true;
  if (segmentIntersectsTriangle(bv2, bv0, av0, av1, av2)) return true;
  return false;
}

function countTriangleIntersections(
  a: MeshSample,
  b: MeshSample,
  overlap: THREE.Box3,
  minNeeded: number,
  maxChecks: number,
): { count: number; checked: number } {
  const aTris = a.triangles;
  const bTris = b.triangles;
  const aCount = Math.floor(aTris.length / 9);
  const bCount = Math.floor(bTris.length / 9);
  let count = 0;
  let checked = 0;
  for (let i = 0; i < aCount && count < minNeeded && checked < maxChecks; i++) {
    const ao = i * 9;
    if (!triangleBoxOverlap(aTris, ao, overlap)) continue;
    for (let j = 0; j < bCount && count < minNeeded && checked < maxChecks; j++) {
      const bo = j * 9;
      if (!triangleBoxOverlap(bTris, bo, overlap)) continue;
      checked++;
      if (trianglesIntersect(aTris, ao, bTris, bo)) count++;
    }
  }
  return { count, checked };
}

function label(object: THREE.Object3D, index: number): string {
  return object.name || `${object.type}_${index}`;
}

/**
 * Analyzes a model hierarchy for common geometric defects:
 * 1. floating parts disconnected from the ground / root assembly,
 * 2. excessive AABB / triangle intersections between sibling meshes,
 * 3. center of mass projecting outside the ground support footprint.
 */
export function analyzeGeometry(root: THREE.Object3D, options: SelfCheckOptions = {}): SelfCheckReport {
  const groundY = options.groundY ?? 0;
  const contactTolerance = options.contactTolerance ?? 0.02;
  const overlapThreshold = options.overlapThreshold ?? 0.35;
  const minOverlapTriangles = options.minOverlapTriangles ?? 8;
  const maxTriangleChecks = options.maxTriangleChecks ?? 400;
  const balanceMargin = options.balanceMargin ?? 0.02;

  root.updateWorldMatrix(true, true);
  const meshes: MeshSample[] = [];
  let meshIndex = 0;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    let visible = true;
    let current: THREE.Object3D | null = mesh;
    while (current) {
      if (!current.visible) {
        visible = false;
        break;
      }
      current = current.parent;
    }
    if (!visible) return;
    const box = boxFromMesh(mesh);
    if (box.isEmpty()) return;
    const name = label(mesh, meshIndex++);
    meshes.push({
      object: mesh,
      name,
      box,
      volume: boxVolume(box),
      triangles: worldTriangles(mesh),
    });
  });

  const issues: SelfCheckIssue[] = [];

  if (meshes.length === 0) {
    return {
      ok: false,
      issues: [
        {
          code: 'empty-scene',
          severity: 'error',
          message: 'Scene contains no visible meshes to analyze.',
          objects: [],
        },
      ],
      summary: { errors: 1, warnings: 0, meshes: 0, floatingParts: 0, overlaps: 0, balanced: false, comInsideSupport: false },
      centerOfMass: [0, 0, 0],
      support: null,
      bounds: null,
    };
  }

  // ---- 1. Floating parts (connected components to ground) ----
  const adjacency: number[][] = meshes.map(() => []);
  const grounded = new Set<number>();
  meshes.forEach((mesh, index) => {
    if (mesh.box.min.y <= groundY + contactTolerance) grounded.add(index);
    for (let other = index + 1; other < meshes.length; other++) {
      if (boxesOverlap(mesh.box, meshes[other].box, contactTolerance)) {
        adjacency[index].push(other);
        adjacency[other].push(index);
      }
    }
  });

  const reached = new Set<number>();
  const queue: number[] = [...grounded];
  for (const index of queue) reached.add(index);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adjacency[current]) {
      if (reached.has(next)) continue;
      reached.add(next);
      queue.push(next);
    }
  }

  const unreached: number[] = [];
  meshes.forEach((_, index) => {
    if (!reached.has(index)) unreached.push(index);
  });
  if (unreached.length > 0) {
    // Group unreached meshes into connected components for clearer diagnostics.
    const seen = new Set<number>();
    for (const start of unreached) {
      if (seen.has(start)) continue;
      const component: number[] = [];
      const stack = [start];
      seen.add(start);
      while (stack.length > 0) {
        const current = stack.pop()!;
        component.push(current);
        for (const next of adjacency[current]) {
          if (!reached.has(next) && !seen.has(next)) {
            seen.add(next);
            stack.push(next);
          }
        }
      }
      component.sort((a, b) => a - b);
      const names = component.map((index) => meshes[index].name);
      const lowest = Math.min(...component.map((index) => meshes[index].box.min.y));
      issues.push({
        code: 'floating-part',
        severity: 'error',
        message: `${component.length} disconnected mesh${component.length === 1 ? '' : 'es'} not connected to the ground (lowest y=${round(lowest, 3)}): ${names.join(', ')}.`,
        objects: names,
        details: { lowestY: round(lowest, 4), count: component.length },
      });
    }
  }

  // ---- 2. Excessive overlaps / self-intersections between sibling meshes ----
  let overlapCount = 0;
  for (let i = 0; i < meshes.length; i++) {
    for (let j = i + 1; j < meshes.length; j++) {
      const a = meshes[i];
      const b = meshes[j];
      const allowsOverlap = (object: THREE.Object3D, otherName: string): boolean => {
        const list = object.userData?.allowOverlapWith;
        return Array.isArray(list) && list.includes(otherName);
      };
      if (allowsOverlap(a.object, b.name) || allowsOverlap(b.object, a.name)) continue;
      if (!boxesOverlap(a.box, b.box, 0)) continue;
      const inter = intersectionBox(a.box, b.box);
      if (!inter) continue;
      const interVolume = boxVolume(inter);
      const smaller = Math.min(a.volume, b.volume);
      if (smaller <= 1e-9) continue;
      const ratio = interVolume / smaller;
      if (ratio < overlapThreshold) continue;
      const result = countTriangleIntersections(a, b, inter, minOverlapTriangles, maxTriangleChecks);
      if (result.count < minOverlapTriangles) continue;
      overlapCount++;
      issues.push({
        code: 'mesh-overlap',
        severity: 'warning',
        message: `Meshes "${a.name}" and "${b.name}" overlap heavily (${Math.round(ratio * 100)}% of the smaller bounding box; ${result.count}+ intersecting triangle pairs).`,
        objects: [a.name, b.name],
        details: {
          boxOverlapRatio: round(ratio, 3),
          intersectingTrianglePairs: result.count,
          triangleChecks: result.checked,
        },
      });
    }
  }

  // ---- 3. Balance / center of mass vs ground support footprint ----
  let totalVolume = 0;
  const com = new THREE.Vector3();
  const bounds = new THREE.Box3();
  for (const mesh of meshes) {
    const center = mesh.box.getCenter(new THREE.Vector3());
    const weight = Math.max(mesh.volume, 1e-6);
    com.addScaledVector(center, weight);
    totalVolume += weight;
    bounds.union(mesh.box);
  }
  if (totalVolume > 0) com.divideScalar(totalVolume);

  let support: SelfCheckSupport | null = null;
  let comInsideSupport = false;
  let balanced = false;
  const supports = meshes.filter((mesh) => mesh.box.min.y <= groundY + contactTolerance);
  if (supports.length > 0) {
    const supportBox = new THREE.Box3();
    for (const mesh of supports) supportBox.union(mesh.box);
    support = { min: vec3(supportBox.min), max: vec3(supportBox.max) };
    const inside =
      com.x >= supportBox.min.x - balanceMargin &&
      com.x <= supportBox.max.x + balanceMargin &&
      com.z >= supportBox.min.z - balanceMargin &&
      com.z <= supportBox.max.z + balanceMargin;
    comInsideSupport = inside;
    balanced = inside;
    if (!inside) {
      const overflowX = com.x < supportBox.min.x ? supportBox.min.x - com.x : com.x > supportBox.max.x ? com.x - supportBox.max.x : 0;
      const overflowZ = com.z < supportBox.min.z ? supportBox.min.z - com.z : com.z > supportBox.max.z ? com.z - supportBox.max.z : 0;
      issues.push({
        code: 'off-balance',
        severity: 'warning',
        message: `Center of mass [${vec3(com).join(', ')}] projects outside the ground support footprint by ${round(Math.max(overflowX, overflowZ), 3)}m.`,
        objects: supports.map((mesh) => mesh.name),
        details: {
          centerOfMass: vec3(com),
          support,
          overflowX: round(overflowX, 4),
          overflowZ: round(overflowZ, 4),
        },
      });
    }
  } else {
    issues.push({
      code: 'no-ground-support',
      severity: 'warning',
      message: `No mesh touches the ground plane y=${groundY}; cannot verify balance.`,
      objects: meshes.map((mesh) => mesh.name),
      details: { groundY, lowestY: round(bounds.min.y, 4) },
    });
  }

  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  return {
    ok: errors === 0,
    issues,
    summary: {
      errors,
      warnings,
      meshes: meshes.length,
      floatingParts: unreached.length,
      overlaps: overlapCount,
      balanced,
      comInsideSupport,
    },
    centerOfMass: vec3(com),
    support,
    bounds: { min: vec3(bounds.min), max: vec3(bounds.max) },
  };
}

/** Convenience wrapper with a deterministic boolean pass. */
export function isSelfCheckPassing(root: THREE.Object3D, options: SelfCheckOptions = {}): boolean {
  return analyzeGeometry(root, options).ok;
}
