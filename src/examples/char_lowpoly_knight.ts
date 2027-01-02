import type { BufferGeometry, Material } from 'three';
import type { StudioContext } from '../engine';

/**
 * Character template: a faceted low-poly knight with rigid armor plates and
 * two-leg CCD IK targets driving a looping walk cycle.
 */
export default async function ({ studio, geo, mat, rig, anim }: StudioContext) {
  const steel = mat.pbr(0x919cab, { roughness: 0.42, metalness: 0.72, flatShading: true });
  steel.name = 'Knight Steel';
  const darkSteel = mat.pbr(0x3b4450, { roughness: 0.46, metalness: 0.78, flatShading: true });
  darkSteel.name = 'Dark Steel';
  const tunic = mat.plastic(0x2f4f87, { roughness: 0.65, metalness: 0.02, flatShading: true });
  tunic.name = 'Royal Blue Tunic';
  const crimson = mat.plastic(0xa62b38, { roughness: 0.62, metalness: 0.02, flatShading: true });
  crimson.name = 'Crimson Cloth';
  const visorMat = mat.pbr(0x0b1118, { roughness: 0.2, metalness: 0.55, flatShading: true });
  visorMat.name = 'Visor Slit';
  const eyes = mat.glow(0x7fe7ff, 2.2);
  eyes.name = 'Eye Glow';

  // ---- Skeleton (faces +Z, feet on y = 0) ----
  const skeleton = rig.buildSkeleton([
    { name: 'hips', position: [0, 0.95, 0] },
    { name: 'spine', parent: 'hips', position: [0, 0.35, 0] },
    { name: 'chest', parent: 'spine', position: [0, 0.35, 0] },
    { name: 'neck', parent: 'chest', position: [0, 0.13, 0] },
    { name: 'head', parent: 'chest', position: [0, 0.32, 0], tail: [0, 0.42, 0] },
    { name: 'upperArmL', parent: 'chest', position: [0.4, -0.03, 0], tail: [0, -0.3, 0] },
    { name: 'lowerArmL', parent: 'upperArmL', position: [0, -0.3, 0], tail: [0, -0.28, 0] },
    { name: 'handL', parent: 'lowerArmL', position: [0, -0.28, 0], tail: [0, -0.14, 0] },
    { name: 'upperArmR', parent: 'chest', position: [-0.4, -0.03, 0], tail: [0, -0.3, 0] },
    { name: 'lowerArmR', parent: 'upperArmR', position: [0, -0.3, 0], tail: [0, -0.28, 0] },
    { name: 'handR', parent: 'lowerArmR', position: [0, -0.28, 0], tail: [0, -0.14, 0] },
    { name: 'upperLegL', parent: 'hips', position: [0.2, -0.05, 0], tail: [0, -0.42, 0] },
    { name: 'lowerLegL', parent: 'upperLegL', position: [0, -0.42, 0], tail: [0, -0.4, 0] },
    { name: 'footL', parent: 'lowerLegL', position: [0, -0.4, 0], tail: [0, -0.06, 0.24] },
    { name: 'upperLegR', parent: 'hips', position: [-0.2, -0.05, 0], tail: [0, -0.42, 0] },
    { name: 'lowerLegR', parent: 'upperLegR', position: [0, -0.42, 0], tail: [0, -0.4, 0] },
    { name: 'footR', parent: 'lowerLegR', position: [0, -0.4, 0], tail: [0, -0.06, 0.24] },
  ]);
  studio.add(skeleton.root);

  const add = (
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

  // ---- Torso, pelvis, cloth ----
  add('Pelvis', geo.roundedBox(0.48, 0.24, 0.3, 0.05, { position: [0, 0.98, 0], segments: 1 }), darkSteel, 'hips');
  add(
    'Cuirass',
    geo.roundedBox(0.58, 0.52, 0.34, 0.07, { position: [0, 1.36, 0], segments: 1 }),
    steel,
    'spine',
  );
  add('Tabard', geo.box(0.3, 0.5, 0.04, { position: [0, 1.3, 0.19] }), tunic, 'spine');
  add('Cape', geo.box(0.5, 0.72, 0.04, { position: [0, 1.31, -0.19], rotation: [0.06, 0, 0] }), crimson, 'chest');
  add(
    'Neck',
    geo.cylinder(0.11, 0.13, 0.16, { position: [0, 1.7, 0], segments: 8 }),
    darkSteel,
    'neck',
  );

  // ---- Head and helmet ----
  add(
    'Helmet',
    geo.roundedBox(0.38, 0.36, 0.36, 0.09, { position: [0, 1.95, 0], segments: 1 }),
    steel,
    'head',
  );
  add('Visor', geo.box(0.28, 0.09, 0.04, { position: [0, 1.96, 0.19] }), visorMat, 'head');
  add('Eyes', geo.box(0.2, 0.025, 0.025, { position: [0, 1.96, 0.215] }), eyes, 'head');
  add('Crest', geo.box(0.09, 0.28, 0.34, { position: [0, 2.17, -0.02], rotation: [0.08, 0, 0] }), crimson, 'head');

  // ---- Shoulders, arms, hands ----
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    add(
      `Pauldron${side}`,
      geo.roundedBox(0.24, 0.16, 0.3, 0.05, { position: [sx * 0.37, 1.65, 0], segments: 1 }),
      steel,
      'chest',
    );
    add(
      `UpperArm${side}`,
      geo.roundedBox(0.15, 0.3, 0.17, 0.035, { position: [sx * 0.4, 1.47, 0], segments: 1 }),
      tunic,
      `upperArm${side}`,
    );
    add(
      `LowerArm${side}`,
      geo.roundedBox(0.14, 0.28, 0.16, 0.035, { position: [sx * 0.4, 1.18, 0], segments: 1 }),
      darkSteel,
      `lowerArm${side}`,
    );
    add(
      `Hand${side}`,
      geo.box(0.15, 0.14, 0.18, { position: [sx * 0.4, 0.98, 0] }),
      steel,
      `hand${side}`,
    );
  }

  // Sword held in the right hand.
  add(
    'Sword',
    geo.merge([
      geo.box(0.055, 0.66, 0.12, { position: [-0.4, 0.56, 0.09] }),
      geo.box(0.22, 0.05, 0.16, { position: [-0.4, 0.9, 0.09] }),
      geo.box(0.06, 0.18, 0.06, { position: [-0.4, 0.99, 0.09] }),
    ]),
    steel,
    'handR',
  );

  // ---- Legs and boots ----
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    add(
      `UpperLeg${side}`,
      geo.roundedBox(0.18, 0.42, 0.2, 0.04, { position: [sx * 0.2, 0.69, 0], segments: 1 }),
      darkSteel,
      `upperLeg${side}`,
    );
    add(
      `LowerLeg${side}`,
      geo.merge([
        geo.roundedBox(0.17, 0.32, 0.19, 0.035, { position: [sx * 0.2, 0.32, 0], segments: 1 }),
        geo.sphere(0.085, { position: [sx * 0.2, 0.48, 0.07], widthSegments: 6, heightSegments: 4 }),
      ]),
      steel,
      `lowerLeg${side}`,
    );
    add(
      `Foot${side}`,
      geo.roundedBox(0.2, 0.16, 0.34, 0.04, { position: [sx * 0.2, 0.08, 0.06], segments: 1 }),
      darkSteel,
      `foot${side}`,
    );
  }

  // ---- IK leg chains (targets at each ankle / lower-leg tail) ----
  const legL = rig.addIKChain(skeleton, {
    name: 'legL',
    bones: ['upperLegL', 'lowerLegL'],
    target: [0.2, 0.08, 0],
    poleTarget: [0.22, 0.45, 0.6],
    poleTargetName: 'ikPole_legL',
    constraints: {
      upperLegL: { min: [-120, -25, -18], max: [25, 25, 18] },
      lowerLegL: { min: [0, -8, -6], max: [145, 8, 6] },
    },
  });
  const legR = rig.addIKChain(skeleton, {
    name: 'legR',
    bones: ['upperLegR', 'lowerLegR'],
    target: [-0.2, 0.08, 0],
    poleTarget: [-0.22, 0.45, 0.6],
    poleTargetName: 'ikPole_legR',
    constraints: {
      upperLegR: { min: [-120, -25, -18], max: [25, 25, 18] },
      lowerLegR: { min: [0, -8, -6], max: [145, 8, 6] },
    },
  });

  // ---- IK walk cycle ----
  studio.clips.push(
    anim.clip('Walk', 1.6, [
      anim.positionTrack('hips', [
        [0, [0, 0.92, 0]],
        [0.4, [0, 0.94, 0]],
        [0.8, [0, 0.92, 0]],
        [1.2, [0, 0.94, 0]],
        [1.6, [0, 0.92, 0]],
      ]),
      anim.ikTargetTrack(legL.targetName, [
        [0, [0.2, 0.08, -0.14]],
        [0.4, [0.2, 0.2, 0.12]],
        [0.8, [0.2, 0.08, 0.16]],
        [1.2, [0.2, 0.08, 0.0]],
        [1.6, [0.2, 0.08, -0.14]],
      ]),
      anim.ikTargetTrack(legR.targetName, [
        [0, [-0.2, 0.08, 0.16]],
        [0.4, [-0.2, 0.08, 0.0]],
        [0.8, [-0.2, 0.08, -0.14]],
        [1.2, [-0.2, 0.2, 0.12]],
        [1.6, [-0.2, 0.08, 0.16]],
      ]),
      anim.rotationTrack('upperArmL', [
        [0, [-18, 0, 0]],
        [0.8, [22, 0, 0]],
        [1.6, [-18, 0, 0]],
      ]),
      anim.rotationTrack('upperArmR', [
        [0, [22, 0, 0]],
        [0.8, [-18, 0, 0]],
        [1.6, [22, 0, 0]],
      ]),
      anim.rotationTrack('lowerArmL', [
        [0, [-30, 0, 0]],
        [0.8, [-18, 0, 0]],
        [1.6, [-30, 0, 0]],
      ]),
      anim.rotationTrack('lowerArmR', [
        [0, [-18, 0, 0]],
        [0.8, [-30, 0, 0]],
        [1.6, [-18, 0, 0]],
      ]),
      anim.rotationTrack('head', [
        [0, [0, 0, 0]],
        [0.8, [0, 0, 0]],
        [1.6, [0, 0, 0]],
      ]),
    ]),
  );
}
