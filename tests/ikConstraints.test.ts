import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ikPoleTrack, ikTargetTrack } from '../src/engine/animation';
import {
  addIKChain,
  bakeIKClips,
  buildSkeleton,
  solveIKChain,
  type IkChainSpec,
} from '../src/engine/rig';

function assertEulerWithin(
  bone: THREE.Bone,
  min: [number, number, number],
  max: [number, number, number],
  epsilon = 1e-3,
): void {
  const euler = new THREE.Euler().setFromQuaternion(bone.quaternion, 'XYZ');
  const degrees = [
    THREE.MathUtils.radToDeg(euler.x),
    THREE.MathUtils.radToDeg(euler.y),
    THREE.MathUtils.radToDeg(euler.z),
  ];
  degrees.forEach((value, index) => {
    assert.ok(
      value >= min[index] - epsilon && value <= max[index] + epsilon,
      `${bone.name} axis ${index} angle ${value.toFixed(2)} outside [${min[index]}, ${max[index]}]`,
    );
  });
}

test('CCD IK clamps per-bone Euler angles to their configured limits', () => {
  const scene = new THREE.Group();
  const rig = buildSkeleton([
    { name: 'upper', position: [0, 0, 0], tail: [0, 0.5, 0] },
    { name: 'middle', parent: 'upper', position: [0, 0.5, 0], tail: [0, 0.5, 0] },
    { name: 'tip', parent: 'middle', position: [0, 0.5, 0], tail: [0, 0.5, 0] },
  ]);
  scene.add(rig.root);

  const limits = {
    upper: { min: [-15, -15, -15] as [number, number, number], max: [15, 15, 15] as [number, number, number] },
    middle: { min: [-20, -20, -20] as [number, number, number], max: [20, 20, 20] as [number, number, number] },
    tip: { min: [-10, -10, -10] as [number, number, number], max: [10, 10, 10] as [number, number, number] },
  };
  const spec: IkChainSpec = {
    name: 'limited',
    bones: ['upper', 'middle', 'tip'],
    target: [0.9, 0.4, 0],
    iterations: 48,
    constraints: limits,
  };
  const chain = addIKChain(rig, spec);
  solveIKChain(chain);

  for (const [name, limit] of Object.entries(limits)) {
    assertEulerWithin(rig.byName[name], limit.min, limit.max);
  }
});

test('poleTarget creates a hidden pole object and aligns the joint in its plane', () => {
  const scene = new THREE.Group();
  const rig = buildSkeleton([
    { name: 'upper', position: [0, 0, 0], tail: [0, -0.5, 0] },
    { name: 'lower', parent: 'upper', position: [0, -0.5, 0], tail: [0, -0.5, 0] },
  ]);
  scene.add(rig.root);

  const chain = addIKChain(rig, {
    name: 'leg',
    bones: ['upper', 'lower'],
    target: [0, -0.8, 0],
    poleTarget: [0, 0, 1],
    poleTargetName: 'kneePole',
  });
  assert.ok(chain.poleTarget);
  assert.equal(chain.poleTargetName, 'kneePole');
  assert.equal(chain.poleTarget.name, 'kneePole');
  assert.equal(chain.poleTarget.visible, false);
  assert.equal(chain.poleTarget.userData.ikPoleTarget, 'leg');

  const error = solveIKChain(chain);
  assert.ok(error < 0.01, `expected reachable target, got error ${error}`);
  const kneeFront = rig.byName.lower.getWorldPosition(new THREE.Vector3());
  assert.ok(kneeFront.z > 0.2, `expected knee toward +Z, got ${kneeFront.z}`);

  chain.poleTarget.position.set(0, 0, -1);
  solveIKChain(chain);
  const kneeBack = rig.byName.lower.getWorldPosition(new THREE.Vector3());
  assert.ok(kneeBack.z < -0.2, `expected knee toward -Z, got ${kneeBack.z}`);
});

test('bakeIKClips evaluates ikPoleTrack and removes hidden target tracks', () => {
  const scene = new THREE.Group();
  const rig = buildSkeleton([
    { name: 'upper', position: [0, 0, 0], tail: [0, -0.5, 0] },
    { name: 'lower', parent: 'upper', position: [0, -0.5, 0], tail: [0, -0.5, 0] },
  ]);
  scene.add(rig.root);

  const chain = addIKChain(rig, {
    name: 'leg',
    bones: ['upper', 'lower'],
    target: [0, -0.8, 0],
    poleTarget: [0, 0, 1],
    poleTargetName: 'kneePole',
  });
  const clip = new THREE.AnimationClip('PoleSwing', 1, [
    ikTargetTrack(chain.targetName, [
      [0, [0, -0.8, 0]],
      [1, [0, -0.8, 0]],
    ]),
    ikPoleTrack(chain.poleTargetName!, [
      [0, [0, 0, 1]],
      [1, [0, 0, -1]],
    ]),
  ]);

  const [baked] = bakeIKClips(scene, [clip]);
  assert.ok(baked);
  const trackNames = baked.tracks.map((track) => track.name);
  assert.ok(!trackNames.some((name) => name.startsWith(`${chain.targetName}.`)));
  assert.ok(!trackNames.some((name) => name.startsWith('kneePole.')));

  const upperTrack = baked.tracks.find((track) => track.name === 'upper.quaternion');
  assert.ok(upperTrack instanceof THREE.QuaternionKeyframeTrack);
  const values = upperTrack.values;
  const start = new THREE.Quaternion(values[0], values[1], values[2], values[3]);
  const last = values.length - 4;
  const end = new THREE.Quaternion(values[last], values[last + 1], values[last + 2], values[last + 3]);
  assert.ok(start.angleTo(end) > 0.1, 'pole target animation should change the baked bones');
});
