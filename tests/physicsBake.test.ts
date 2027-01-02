import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bakeClips, markBody } from '../src/engine/physics';

function makeMarkedMesh(name = 'Pendulum'): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial());
  mesh.name = name;
  mesh.position.set(0, 5, 0);
  markBody(mesh, { stiffness: 0, damping: 0, bounce: 0, windScale: 0, gravityScale: 1, mass: 1 });
  return mesh;
}

test('bakeClips returns the original clips when no secondary bodies exist', () => {
  const root = new THREE.Group();
  const clip = new THREE.AnimationClip('empty', 1, []);
  const result = bakeClips(root, [clip]);
  assert.equal(result.length, 1);
  assert.equal(result[0], clip);
});

test('bakeClips appends position and quaternion tracks for marked bodies', () => {
  const root = new THREE.Group();
  const body = makeMarkedMesh();
  const other = new THREE.Object3D();
  other.name = 'Other';
  root.add(body, other);

  const existing = new THREE.VectorKeyframeTrack('Other.position', [0, 1], [0, 0, 0, 1, 2, 3]);
  const clip = new THREE.AnimationClip('drop', 1, [existing]);
  const [baked] = bakeClips(root, [clip], { fps: 30 });

  assert.ok(baked);
  assert.equal(baked.name, 'drop');
  assert.equal(baked.duration, 1);
  assert.equal(baked.tracks.includes(existing), true);

  const position = baked.tracks.find((track) => track.name === 'Pendulum.position');
  const quaternion = baked.tracks.find((track) => track.name === 'Pendulum.quaternion');
  assert.ok(position instanceof THREE.VectorKeyframeTrack);
  assert.ok(quaternion instanceof THREE.QuaternionKeyframeTrack);
  assert.equal(position.times.length, 31);
  assert.equal(quaternion.times.length, 31);
  assert.equal(position.times[position.times.length - 1], 1);
  assert.equal(quaternion.values.length, 31 * 4);

  // Gravity pulls the body downward, while the original clip and object stay clean.
  assert.equal(position.values[1], 5);
  assert.ok(position.values[(31 - 1) * 3 + 1] < 5);
  assert.equal(clip.tracks.length, 1);
  assert.equal(body.position.y, 5);
});

test('bakeClips honors the fps option and replaces existing body tracks', () => {
  const root = new THREE.Group();
  const body = makeMarkedMesh('Banner');
  root.add(body);

  const stalePosition = new THREE.VectorKeyframeTrack('Banner.position', [0, 1], [0, 0, 0, 0, 0, 0]);
  const staleQuaternion = new THREE.QuaternionKeyframeTrack('Banner.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]);
  const keep = new THREE.VectorKeyframeTrack('Other.position', [0, 1], [0, 0, 0, 1, 1, 1]);
  const clip = new THREE.AnimationClip('wave', 0.5, [stalePosition, staleQuaternion, keep]);
  const [baked] = bakeClips(root, [clip], { fps: 10 });

  assert.ok(baked);
  assert.equal(baked.tracks.filter((track) => track.name === 'Banner.position').length, 1);
  assert.equal(baked.tracks.filter((track) => track.name === 'Banner.quaternion').length, 1);
  assert.equal(baked.tracks.includes(keep), true);
  const position = baked.tracks.find((track) => track.name === 'Banner.position');
  assert.ok(position);
  assert.equal(position.times.length, 6);
  assert.equal(position.times[position.times.length - 1], 0.5);
});
