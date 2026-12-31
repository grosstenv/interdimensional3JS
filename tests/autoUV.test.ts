import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { csg } from '../src/engine/csg';
import { autoUV, merge, sculpt } from '../src/engine/geometry';

function uvValues(geometry: THREE.BufferGeometry): Float32Array {
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  assert.ok(uv, 'expected a uv attribute');
  assert.equal(uv.itemSize, 2);
  assert.equal(uv.count, geometry.getAttribute('position').count);
  return uv.array as Float32Array;
}

function assertFiniteInRange(values: Float32Array, min: number, max: number): void {
  for (const value of values) {
    assert.ok(Number.isFinite(value), `expected finite UV, got ${value}`);
    assert.ok(value >= min - 1e-5, `expected UV >= ${min}, got ${value}`);
    assert.ok(value <= max + 1e-5, `expected UV <= ${max}, got ${value}`);
  }
}

test('autoUV generates bounded UVs for indexed box geometry', () => {
  const source = new THREE.BoxGeometry(2, 1, 1);
  source.deleteAttribute('uv');
  const baked = autoUV(source);

  assert.equal(source.getAttribute('uv'), undefined, 'input geometry must not be mutated');
  assert.ok(baked.index, 'indexed input stays indexed');
  const values = uvValues(baked);
  assert.equal(values.length, source.getAttribute('position').count * 2);
  assertFiniteInRange(values, 0, 1);
});

test('autoUV supports scale and padding options', () => {
  const source = new THREE.BoxGeometry(1, 1, 1);
  source.deleteAttribute('uv');
  const padded = autoUV(source, { mode: 'box', scale: [2, 3], padding: 0.1 });
  const values = uvValues(padded);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < values.length; i += 2) {
    minU = Math.min(minU, values[i]);
    maxU = Math.max(maxU, values[i]);
    minV = Math.min(minV, values[i + 1]);
    maxV = Math.max(maxV, values[i + 1]);
  }
  assert.ok(minU >= 0.2 - 1e-5 && maxU <= 1.8 + 1e-5, `unexpected U range ${minU}..${maxU}`);
  assert.ok(minV >= 0.3 - 1e-5 && maxV <= 2.7 + 1e-5, `unexpected V range ${minV}..${maxV}`);
  assert.ok(maxU > minU && maxV > minV, 'projection should span multiple UV units');
});

test('autoUV cylindrical mode wraps around Y and handles caps', () => {
  const source = new THREE.CylinderGeometry(0.5, 0.5, 2, 16, 2);
  source.deleteAttribute('uv');
  const baked = autoUV(source, { mode: 'cylindrical' });
  const values = uvValues(baked);
  assertFiniteInRange(values, 0, 1);
});

test('autoUV preserves non-indexed BufferGeometry topology', () => {
  const source = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  source.deleteAttribute('uv');
  const baked = autoUV(source);
  assert.equal(baked.index, null);
  assert.equal(baked.getAttribute('position').count, source.getAttribute('position').count);
  assertFiniteInRange(uvValues(baked), 0, 1);
});

test('autoUV works on sculpted geometry', () => {
  const base = new THREE.SphereGeometry(1, 20, 14);
  base.deleteAttribute('uv');
  const sculpted = sculpt(base, [
    { brush: 'clay', center: [0, 0.6, 0.7], delta: [0, 0.15, 0.25], radius: 0.8, strength: 0.35 },
    { brush: 'inflate', center: [0.4, -0.2, 0.7], radius: 0.6, strength: 0.15 },
  ]);
  const baked = autoUV(sculpted);
  assertFiniteInRange(uvValues(baked), 0, 1);
});

test('autoUV works on CSG merged geometry without existing UVs', () => {
  const solid = csg.subtract(
    new THREE.BoxGeometry(1.2, 1.2, 1.2),
    new THREE.CylinderGeometry(0.35, 0.35, 1.6, 12),
  );
  const merged = merge([solid, new THREE.BoxGeometry(0.4, 0.4, 0.4, 1, 1, 1)]);
  assert.ok(merged.getAttribute('uv'), 'merge zero-fills missing UV');
  const baked = autoUV(merged);
  assertFiniteInRange(uvValues(baked), 0, 1);
});
