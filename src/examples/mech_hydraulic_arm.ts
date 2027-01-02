import type { BufferGeometry, Material } from 'three';
import type { StudioContext } from '../engine';

/**
 * Mechanical template: a 4-axis industrial hydraulic arm mounted on a grounded
 * pedestal and driven by a CCD IK chain that reaches an animated target.
 */
export default async function ({ studio, geo, mat, rig, anim }: StudioContext) {
  const yellow = mat.plastic(0xf2b233, { roughness: 0.42, metalness: 0.12 });
  yellow.name = 'Safety Yellow';
  const steel = mat.metal(0xaab4c0, { roughness: 0.3, metalness: 0.92 });
  steel.name = 'Machined Steel';
  const dark = mat.pbr(0x2a3038, { roughness: 0.48, metalness: 0.65 });
  dark.name = 'Dark Hydraulic Housing';
  const chrome = mat.metal(0xd8dee6, { roughness: 0.16, metalness: 0.98 });
  chrome.name = 'Chrome Piston';
  const glow = mat.glow(0x4fe3ff, 2.0);
  glow.name = 'Status Glow';

  // Static pedestal on y=0.
  studio.mesh(
    geo.merge([
      geo.cylinder(0.58, 0.66, 0.3, { position: [0, 0.15, 0], segments: 20 }),
      geo.cylinder(0.46, 0.5, 0.25, { position: [0, 0.425, 0], segments: 20 }),
    ]),
    dark,
    'Pedestal',
  );
  studio.mesh(
    geo.cylinder(0.5, 0.56, 0.06, { position: [0, 0.03, 0], segments: 20 }),
    steel,
    'BasePlate',
  );

  // 4-axis skeleton. Rest arm points along +Z at shoulder height y=1.0.
  const skeleton = rig.buildSkeleton([
    { name: 'axis1', position: [0, 0.55, 0], tail: [0, 0.45, 0] },
    { name: 'axis2', parent: 'axis1', position: [0, 0.45, 0], tail: [0, 0, 0.6] },
    { name: 'axis3', parent: 'axis2', position: [0, 0, 0.6], tail: [0, 0, 0.5] },
    { name: 'axis4', parent: 'axis3', position: [0, 0, 0.5], tail: [0, 0, 0.25] },
  ]);
  studio.add(skeleton.root);

  const part = (
    name: string,
    geometry: BufferGeometry,
    material: Material,
    bone: string,
  ) => {
    const mesh = rig.skinned(geometry, material, skeleton, { rigid: bone });
    mesh.name = name;
    studio.add(mesh);
    return mesh;
  };

  // Axis 1: yaw turret connecting the pedestal to the shoulder joint.
  part(
    'Turret',
    geo.merge([
      geo.cylinder(0.38, 0.42, 0.32, { position: [0, 0.71, 0], segments: 20 }),
      geo.box(0.5, 0.2, 0.34, { position: [0, 0.7, 0.18] }),
    ]),
    yellow,
    'axis1',
  );
  part(
    'TurretGlow',
    geo.cylinder(0.05, 0.05, 0.05, {
      position: [0.32, 0.71, 0.26],
      rotation: [0, 0, Math.PI / 2],
      segments: 12,
    }),
    glow,
    'axis1',
  );

  // Axis 2: upper arm segment from z=0 to z=0.6.
  part(
    'UpperArm',
    geo.merge([
      geo.roundedBox(0.3, 0.26, 0.6, 0.06, { position: [0, 1.0, 0.3], segments: 2 }),
      geo.cylinder(0.18, 0.18, 0.34, {
        position: [0, 1.0, 0],
        rotation: [0, 0, Math.PI / 2],
        segments: 18,
      }),
    ]),
    yellow,
    'axis2',
  );
  part(
    'UpperPiston',
    geo.cylinder(0.035, 0.035, 0.34, {
      position: [0.185, 1.02, 0.25],
      rotation: [Math.PI / 2, 0, 0],
      segments: 12,
    }),
    chrome,
    'axis2',
  );

  // Axis 3: forearm from z=0.6 to z=1.1.
  part(
    'Forearm',
    geo.merge([
      geo.roundedBox(0.26, 0.22, 0.5, 0.055, { position: [0, 1.0, 0.85], segments: 2 }),
      geo.cylinder(0.15, 0.15, 0.28, {
        position: [0, 1.0, 0.6],
        rotation: [0, 0, Math.PI / 2],
        segments: 16,
      }),
    ]),
    yellow,
    'axis3',
  );
  part(
    'ForePiston',
    geo.cylinder(0.03, 0.03, 0.3, {
      position: [-0.165, 1.02, 0.84],
      rotation: [Math.PI / 2, 0, 0],
      segments: 12,
    }),
    chrome,
    'axis3',
  );

  // Axis 4: wrist + gripper from z=1.1 to z=1.35.
  part(
    'Wrist',
    geo.merge([
      geo.cylinder(0.12, 0.13, 0.16, {
        position: [0, 1.0, 1.18],
        rotation: [Math.PI / 2, 0, 0],
        segments: 16,
      }),
      geo.box(0.12, 0.09, 0.13, { position: [0, 1.0, 1.32] }),
    ]),
    dark,
    'axis4',
  );
  part(
    'GripperJawA',
    geo.box(0.055, 0.14, 0.16, { position: [0.07, 1.0, 1.4] }),
    steel,
    'axis4',
  );
  part(
    'GripperJawB',
    geo.box(0.055, 0.14, 0.16, { position: [-0.07, 1.0, 1.4] }),
    steel,
    'axis4',
  );

  // 4-axis IK chain reaches the animated target.
  const chain = rig.addIKChain(skeleton, {
    name: 'reach',
    bones: ['axis1', 'axis2', 'axis3', 'axis4'],
    target: [0, 1.0, 1.4],
    iterations: 32,
    tolerance: 0.004,
    poleTarget: [0, 1.5, 0.5],
    poleTargetName: 'ikPole_reach',
    constraints: {
      axis1: { min: [-4, -150, -4], max: [4, 150, 4] },
      axis2: { min: [-120, -10, -8], max: [65, 10, 8] },
      axis3: { min: [-140, -10, -8], max: [140, 10, 8] },
      axis4: { min: [-180, -90, -90], max: [180, 90, 90] },
    },
  });

  studio.clips.push(
    anim.clip('Reach', 3.2, [
      anim.ikTargetTrack(chain.targetName, [
        [0, [0, 1.0, 1.4]],
        [0.8, [0.55, 1.35, 0.95]],
        [1.6, [0.2, 1.55, 0.8]],
        [2.4, [-0.5, 0.85, 1.2]],
        [3.2, [0, 1.0, 1.4]],
      ]),
    ]),
  );
}
