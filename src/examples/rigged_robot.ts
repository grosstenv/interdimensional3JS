import type { BufferGeometry, Material } from 'three';
import type { StudioContext } from '../engine';

/**
 * "Spark" — a procedural, CSG-sculpted, skinned robot.
 * Fully self-contained builder script: geometry, PBR materials, 17-bone rig,
 * proximity skin weights, and two keyframed clips (Idle, Wave).
 */
export default async function ({ studio, geo, mat, csg, rig, anim }: StudioContext) {
  // ---------- PBR materials ----------
  const armor = mat.plastic(0xe6edf4, { roughness: 0.36, metalness: 0.08 });
  armor.name = 'Ceramic Armor';
  const accent = mat.plastic(0xff7a2e, { roughness: 0.4, metalness: 0.05 });
  accent.name = 'Signal Orange';
  const joint = mat.metal(0x3a4658, { roughness: 0.34, metalness: 0.82 });
  joint.name = 'Gunmetal';
  const visor = mat.pbr(0x070d16, { roughness: 0.12, metalness: 0.65 });
  visor.name = 'Visor Glass';
  const glow = mat.glow(0x59e4ff, 2.8);
  glow.name = 'Cyan Emitter';

  // ---------- Skeleton ----------
  // Robot faces +Z, stands on Y = 0, and rests in a T-pose.
  const skeleton = rig.buildSkeleton([
    { name: 'hips', position: [0, 1.36, 0] },
    { name: 'spine', parent: 'hips', position: [0, 0.42, 0] },
    { name: 'chest', parent: 'spine', position: [0, 0.46, 0] },
    { name: 'neck', parent: 'chest', position: [0, 0.38, 0] },
    { name: 'head', parent: 'neck', position: [0, 0.25, 0], tail: [0, 0.5, 0] },
    { name: 'upperArmL', parent: 'chest', position: [0.8, 0.16, 0] },
    { name: 'lowerArmL', parent: 'upperArmL', position: [0.52, 0, 0] },
    { name: 'handL', parent: 'lowerArmL', position: [0.48, 0, 0], tail: [0.26, 0, 0] },
    { name: 'upperArmR', parent: 'chest', position: [-0.8, 0.16, 0] },
    { name: 'lowerArmR', parent: 'upperArmR', position: [-0.52, 0, 0] },
    { name: 'handR', parent: 'lowerArmR', position: [-0.48, 0, 0], tail: [-0.26, 0, 0] },
    { name: 'upperLegL', parent: 'hips', position: [0.33, -0.08, 0] },
    { name: 'lowerLegL', parent: 'upperLegL', position: [0, -0.58, 0] },
    { name: 'footL', parent: 'lowerLegL', position: [0, -0.58, 0], tail: [0, -0.03, 0.34] },
    { name: 'upperLegR', parent: 'hips', position: [-0.33, -0.08, 0] },
    { name: 'lowerLegR', parent: 'upperLegR', position: [0, -0.58, 0] },
    { name: 'footR', parent: 'lowerLegR', position: [0, -0.58, 0], tail: [0, -0.03, 0.34] },
  ]);
  studio.add(skeleton.root);

  const addSkinned = (
    name: string,
    geometry: BufferGeometry,
    material: Material,
    options: { rigid?: string; filter?: (bone: string) => boolean; power?: number },
  ) => {
    const mesh = rig.skinned(geometry, material, skeleton, options);
    mesh.name = name;
    studio.add(mesh);
  };

  // ---------- Torso ----------
  // Chest shell with a real CSG pocket for the reactor lens.
  const chest = geo.smooth(
    csg.subtract(
      geo.roundedBox(1.56, 1.32, 0.9, 0.24, { position: [0, 2.12, 0], segments: 4 }),
      geo.cylinder(0.25, 0.25, 0.4, {
        position: [0, 2.16, 0.42],
        rotation: [Math.PI / 2, 0, 0],
        segments: 40,
      }),
    ),
    38,
  );
  const torsoBones = ['hips', 'spine', 'chest'];
  addSkinned('Torso', chest, armor, { filter: (b) => torsoBones.includes(b), power: 5 });

  // Flexible abdomen and pelvis share one gunmetal skinned mesh.
  const torsoTrim = geo.merge([
    geo.roundedBox(1.0, 0.36, 0.72, 0.14, { position: [0, 1.62, 0], segments: 3 }),
    geo.roundedBox(1.06, 0.5, 0.74, 0.2, { position: [0, 1.27, 0], segments: 4 }),
  ]);
  addSkinned('TorsoTrim', torsoTrim, joint, { filter: (b) => torsoBones.includes(b), power: 5 });
  addSkinned(
    'Belt',
    geo.roundedBox(0.46, 0.16, 0.14, 0.06, { position: [0, 1.44, 0.34], segments: 2 }),
    accent,
    { rigid: 'hips' },
  );

  // Glowing reactor lens, collar ring, and twin chest indicators.
  const core = geo.merge([
    geo.sphere(0.16, { position: [0, 2.16, 0.35], widthSegments: 28, heightSegments: 18 }),
    geo.sphere(0.055, { position: [0.46, 2.56, 0.435], widthSegments: 16, heightSegments: 10 }),
    geo.sphere(0.055, { position: [-0.46, 2.56, 0.435], widthSegments: 16, heightSegments: 10 }),
  ]);
  addSkinned('Core', core, glow, { rigid: 'chest' });
  addSkinned(
    'CoreRing',
    geo.torus(0.205, 0.038, { position: [0, 2.16, 0.452], segments: 16, widthSegments: 40 }),
    accent,
    { rigid: 'chest' },
  );
  addSkinned(
    'Neck',
    geo.cylinder(0.16, 0.2, 0.36, { position: [0, 2.71, 0], segments: 24 }),
    joint,
    { rigid: 'neck' },
  );

  // ---------- Head ----------
  // CSG visor recess cut into a rounded helmet, then smoothed with crisp rims.
  const headShell = geo.smooth(
    csg.subtract(
      geo.roundedBox(1.16, 0.88, 0.92, 0.28, { position: [0, 3.22, 0], segments: 4 }),
      geo.roundedBox(0.88, 0.4, 0.34, 0.12, { position: [0, 3.24, 0.44], segments: 3 }),
    ),
    38,
  );
  addSkinned('HeadShell', headShell, armor, { rigid: 'head' });
  addSkinned(
    'Visor',
    geo.roundedBox(0.84, 0.36, 0.14, 0.08, { position: [0, 3.24, 0.345], segments: 3 }),
    visor,
    { rigid: 'head' },
  );
  const eyes = geo.merge([
    geo.roundedBox(0.19, 0.085, 0.06, 0.035, { position: [0.21, 3.255, 0.42], segments: 2 }),
    geo.roundedBox(0.19, 0.085, 0.06, 0.035, { position: [-0.21, 3.255, 0.42], segments: 2 }),
    geo.sphere(0.07, { position: [0, 4.0, 0], widthSegments: 20, heightSegments: 12 }),
  ]);
  addSkinned('Eyes', eyes, glow, { rigid: 'head' });
  const headTrim = geo.merge([
    geo.cylinder(0.19, 0.19, 0.12, {
      position: [0.58, 3.22, 0],
      rotation: [0, 0, Math.PI / 2],
      segments: 28,
    }),
    geo.cylinder(0.19, 0.19, 0.12, {
      position: [-0.58, 3.22, 0],
      rotation: [0, 0, Math.PI / 2],
      segments: 28,
    }),
    geo.cylinder(0.08, 0.09, 0.1, { position: [0, 3.69, 0], segments: 20 }),
    geo.cylinder(0.022, 0.028, 0.26, { position: [0, 3.84, 0], segments: 12 }),
  ]);
  addSkinned('HeadTrim', headTrim, accent, { rigid: 'head' });

  // ---------- Arms ----------
  for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
    const upper = `upperArm${side}`;
    const lower = `lowerArm${side}`;
    const hand = `hand${side}`;
    const chain = [upper, lower, hand];

    const armorParts = geo.merge([
      geo.roundedBox(0.46, 0.36, 0.42, 0.14, { position: [sign * 1.075, 2.4, 0], segments: 3 }),
      geo.roundedBox(0.5, 0.36, 0.42, 0.14, { position: [sign * 1.575, 2.4, 0], segments: 3 }),
    ]);
    addSkinned(`Arm${side}`, armorParts, armor, { filter: (b) => chain.includes(b), power: 5 });

    const jointParts = geo.merge([
      geo.sphere(0.22, { position: [sign * 0.81, 2.4, 0], widthSegments: 24, heightSegments: 16 }),
      geo.sphere(0.17, { position: [sign * 1.33, 2.4, 0], widthSegments: 22, heightSegments: 14 }),
      geo.roundedBox(0.25, 0.28, 0.34, 0.1, { position: [sign * 1.95, 2.4, 0.02], segments: 3 }),
    ]);
    addSkinned(`Arm${side}Joints`, jointParts, joint, { filter: (b) => chain.includes(b), power: 5 });

    const accentParts = geo.merge([
      geo.roundedBox(0.1, 0.39, 0.45, 0.05, { position: [sign * 0.93, 2.4, 0], segments: 2 }),
      geo.roundedBox(0.13, 0.42, 0.46, 0.06, { position: [sign * 1.77, 2.4, 0], segments: 2 }),
    ]);
    addSkinned(`Arm${side}Accent`, accentParts, accent, {
      filter: (b) => b === upper || b === lower,
      power: 5,
    });
  }

  // ---------- Legs ----------
  for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
    const upper = `upperLeg${side}`;
    const lower = `lowerLeg${side}`;
    const foot = `foot${side}`;
    const chain = [upper, lower, foot];
    const x = sign * 0.33;

    const armorParts = geo.merge([
      geo.roundedBox(0.46, 0.48, 0.46, 0.15, { position: [x, 0.99, 0], segments: 3 }),
      geo.roundedBox(0.42, 0.48, 0.42, 0.14, { position: [x, 0.42, 0], segments: 3 }),
    ]);
    addSkinned(`Leg${side}`, armorParts, armor, { filter: (b) => chain.includes(b), power: 5 });

    const jointParts = geo.merge([
      geo.sphere(0.21, { position: [x, 1.28, 0], widthSegments: 24, heightSegments: 16 }),
      geo.sphere(0.17, { position: [x, 0.7, 0.01], widthSegments: 22, heightSegments: 14 }),
      geo.roundedBox(0.5, 0.24, 0.82, 0.11, { position: [x, 0.12, 0.14], segments: 3 }),
    ]);
    addSkinned(`Leg${side}Joints`, jointParts, joint, { filter: (b) => chain.includes(b), power: 6 });

    const accentParts = geo.merge([
      geo.roundedBox(0.32, 0.22, 0.16, 0.07, { position: [x, 0.7, 0.22], segments: 2 }),
      geo.roundedBox(0.46, 0.16, 0.2, 0.07, { position: [x, 0.135, 0.5], segments: 2 }),
    ]);
    addSkinned(`Leg${side}Accent`, accentParts, accent, { filter: (b) => chain.includes(b), power: 5 });
  }

  // ---------- Procedural keyframe clips ----------
  // Rotation keys use XYZ Euler degrees. Angles in the rest T-pose put the arms
  // out; the idle/wave poses lower both arms before moving them.
  studio.clips.push(
    anim.clip('Idle', 2.4, [
      anim.positionTrack('hips', [
        [0, [0, 1.36, 0]],
        [1.2, [0, 1.385, 0]],
        [2.4, [0, 1.36, 0]],
      ]),
      anim.rotationTrack('chest', [
        [0, [0, 0, 0]],
        [0.6, [0, 4, 0.8]],
        [1.2, [0, 0, 0]],
        [1.8, [0, -4, -0.8]],
        [2.4, [0, 0, 0]],
      ]),
      anim.rotationTrack('head', [
        [0, [0, 0, 0]],
        [0.6, [1.5, -7, 0]],
        [1.2, [0, 0, 0]],
        [1.8, [1.5, 7, 0]],
        [2.4, [0, 0, 0]],
      ]),
      anim.rotationTrack('upperArmL', [
        [0, [0, 0, -68]],
        [0.6, [0, 0, -71]],
        [1.2, [0, 0, -68]],
        [1.8, [0, 0, -65]],
        [2.4, [0, 0, -68]],
      ]),
      anim.rotationTrack('lowerArmL', [
        [0, [0, -18, 0]],
        [1.2, [0, -25, 0]],
        [2.4, [0, -18, 0]],
      ]),
      anim.rotationTrack('upperArmR', [
        [0, [0, 0, 68]],
        [0.6, [0, 0, 65]],
        [1.2, [0, 0, 68]],
        [1.8, [0, 0, 71]],
        [2.4, [0, 0, 68]],
      ]),
      anim.rotationTrack('lowerArmR', [
        [0, [0, 18, 0]],
        [1.2, [0, 25, 0]],
        [2.4, [0, 18, 0]],
      ]),
    ]),
  );

  studio.clips.push(
    anim.clip('Wave', 2.6, [
      anim.positionTrack('hips', [
        [0, [0, 1.36, 0]],
        [0.4, [0, 1.375, 0]],
        [2.2, [0, 1.375, 0]],
        [2.6, [0, 1.36, 0]],
      ]),
      anim.rotationTrack('chest', [
        [0, [0, 0, 0]],
        [0.5, [0, 6, -3]],
        [1.8, [0, 6, -3]],
        [2.6, [0, 0, 0]],
      ]),
      anim.rotationTrack('head', [
        [0, [0, 0, 0]],
        [0.5, [2, 12, -4]],
        [1.6, [-2, 10, -3]],
        [2.6, [0, 0, 0]],
      ]),
      anim.rotationTrack('upperArmL', [
        [0, [0, 0, -68]],
        [0.4, [0, 0, 48]],
        [0.8, [0, 0, 60]],
        [1.2, [0, 0, 46]],
        [1.6, [0, 0, 60]],
        [2.0, [0, 0, 50]],
        [2.6, [0, 0, -68]],
      ]),
      anim.rotationTrack('lowerArmL', [
        [0, [0, 0, -18]],
        [0.4, [0, 0, -42]],
        [0.8, [0, 0, -16]],
        [1.2, [0, 0, -46]],
        [1.6, [0, 0, -16]],
        [2.0, [0, 0, -40]],
        [2.6, [0, 0, -18]],
      ]),
      anim.rotationTrack('upperArmR', [
        [0, [0, 0, 68]],
        [0.8, [0, 0, 71]],
        [1.6, [0, 0, 65]],
        [2.6, [0, 0, 68]],
      ]),
      anim.rotationTrack('lowerArmR', [
        [0, [0, 18, 0]],
        [1.2, [0, 22, 0]],
        [2.6, [0, 18, 0]],
      ]),
    ]),
  );
}
