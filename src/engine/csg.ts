import * as THREE from 'three';
import {
  ADDITION,
  Brush,
  Evaluator,
  INTERSECTION,
  SUBTRACTION,
  type CSGOperation,
} from 'three-bvh-csg';

const evaluator = new Evaluator();
evaluator.attributes = ['position', 'normal'];
evaluator.useGroups = false;

const sharedMaterial = new THREE.MeshStandardMaterial();

function toBrush(geometry: THREE.BufferGeometry): Brush {
  // Clone so input geometries can be reused and evaluators never mutate caller data.
  const brush = new Brush(geometry.clone(), sharedMaterial);
  brush.updateMatrixWorld(true);
  return brush;
}

function evaluate(
  operation: CSGOperation,
  base: THREE.BufferGeometry,
  tools: THREE.BufferGeometry[],
): THREE.BufferGeometry {
  if (tools.length === 0) throw new Error('CSG operations require at least one tool geometry.');
  let result = toBrush(base);
  for (const tool of tools) {
    result = evaluator.evaluate(result, toBrush(tool), operation);
    result.updateMatrixWorld(true);
  }
  const geometry = result.geometry;
  geometry.name = '';
  return geometry;
}

/** CSG boolean helpers. Inputs are baked geometries in a shared space; outputs are new geometries. */
export const csg = {
  union(base: THREE.BufferGeometry, ...tools: THREE.BufferGeometry[]): THREE.BufferGeometry {
    return evaluate(ADDITION, base, tools);
  },
  subtract(base: THREE.BufferGeometry, ...tools: THREE.BufferGeometry[]): THREE.BufferGeometry {
    return evaluate(SUBTRACTION, base, tools);
  },
  intersect(base: THREE.BufferGeometry, ...tools: THREE.BufferGeometry[]): THREE.BufferGeometry {
    return evaluate(INTERSECTION, base, tools);
  },
};
