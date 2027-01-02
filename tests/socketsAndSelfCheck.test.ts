import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { analyzeGeometry } from '../src/engine/selfcheck';
import { Studio } from '../src/engine/studio';

describe('studio.socket', () => {
  it('creates a tagged mount point and reports world-space transforms', () => {
    const studio = new Studio();
    const parent = studio.group('Mount');
    parent.position.set(1, 0, 0);
    parent.rotation.set(0, Math.PI / 2, 0);

    const socket = studio.socket('Nozzle', [0, 0, 1], [0, 0, Math.PI / 2], parent);
    assert.equal(socket.userData.socket, true);
    assert.equal(socket.name, 'Nozzle');

    const description = studio.describe();
    assert.equal(description.sockets.length, 1);
    const info = description.sockets[0];
    assert.equal(info.name, 'Nozzle');
    assert.deepEqual(info.position, [2, 0, 0]);

    const expectedQuaternion = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, Math.PI / 2, 0, 'XYZ'),
    );
    expectedQuaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2, 'XYZ')));
    const expectedEuler = new THREE.Euler().setFromQuaternion(expectedQuaternion, 'XYZ');
    const rounded = (value: number): number => {
      const result = Math.round(value * 1e4) / 1e4;
      return Object.is(result, -0) ? 0 : result;
    };
    assert.deepEqual(info.rotation, [
      rounded(expectedEuler.x),
      rounded(expectedEuler.y),
      rounded(expectedEuler.z),
    ]);
  });

  it('tracks default root parenting and local rotation', () => {
    const studio = new Studio();
    studio.root.position.set(0, 2, 0);
    studio.socket('Tip', [0.5, -2, 0], [Math.PI / 2, 0, 0]);

    const description = studio.describe();
    assert.deepEqual(description.sockets, [
      {
        name: 'Tip',
        position: [0.5, 0, 0],
        rotation: [roundedAngle(Math.PI / 2), 0, 0],
      },
    ]);
  });
});

function roundedAngle(value: number): number {
  const result = Math.round(value * 1e4) / 1e4;
  return Object.is(result, -0) ? 0 : result;
}

describe('self-check allowOverlapWith', () => {
  function buildOverlappingScene(): { studio: Studio; a: THREE.Mesh; b: THREE.Mesh } {
    const studio = new Studio();
    const material = new THREE.MeshStandardMaterial();
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    a.name = 'A';
    a.position.set(0, 0.5, 0);
    studio.add(a);
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    b.name = 'B';
    b.position.set(0, 0.5, 0);
    studio.add(b);
    return { studio, a, b };
  }

  it('flags heavily overlapping meshes by default', () => {
    const { studio } = buildOverlappingScene();
    const report = analyzeGeometry(studio.root);
    assert.equal(report.summary.overlaps, 1);
    assert.equal(report.issues.filter((issue) => issue.code === 'mesh-overlap').length, 1);
  });

  it('skips mesh-overlap when either mesh allows the other name', () => {
    const { studio, a, b } = buildOverlappingScene();
    a.userData.allowOverlapWith = ['B'];
    const forward = analyzeGeometry(studio.root);
    assert.equal(forward.summary.overlaps, 0);
    assert.equal(forward.issues.filter((issue) => issue.code === 'mesh-overlap').length, 0);

    a.userData.allowOverlapWith = [];
    b.userData.allowOverlapWith = ['A'];
    const reverse = analyzeGeometry(studio.root);
    assert.equal(reverse.summary.overlaps, 0);
    assert.equal(reverse.issues.filter((issue) => issue.code === 'mesh-overlap').length, 0);
  });

  it('does not skip unrelated names', () => {
    const { studio, a } = buildOverlappingScene();
    a.userData.allowOverlapWith = ['SomeOtherMesh'];
    const report = analyzeGeometry(studio.root);
    assert.equal(report.summary.overlaps, 1);
    assert.equal(report.issues.filter((issue) => issue.code === 'mesh-overlap').length, 1);
  });
});
