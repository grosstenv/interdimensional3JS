import type { StudioContext } from '../engine';

/**
 * Prop template: a CC0 metal PBR sci-fi crate with a hinged hydraulic lid and
 * a looping open/close animation.
 */
export default async function ({ studio, geo, mat, anim }: StudioContext) {
  const metal = mat.pbrFromCC0('metal', { repeat: 2 });
  metal.name = 'CC0 Metal (Metal032)';
  const metalDark = mat.pbrFromCC0('metal', { repeat: 2, color: 0x8791a0 });
  metalDark.name = 'CC0 Dark Metal';
  const housing = mat.pbr(0x343c48, { roughness: 0.5, metalness: 0.72 });
  housing.name = 'Hydraulic Housing';
  const accent = mat.plastic(0xff8a2a, { roughness: 0.36, metalness: 0.1 });
  accent.name = 'Safety Orange';
  const glow = mat.glow(0x55e6ff, 2.1);
  glow.name = 'Status Cyan';

  // Main crate body: y 0..0.9, x ±0.7, z ±0.5.
  studio.mesh(
    geo.roundedBox(1.4, 0.9, 1.0, 0.07, { position: [0, 0.45, 0], segments: 3 }),
    metal,
    'CrateBody',
  );

  // Decorative side panels touching the body faces.
  studio.mesh(
    geo.box(0.06, 0.56, 0.62, { position: [0.73, 0.46, 0] }),
    metalDark,
    'SidePanelL',
  );
  studio.mesh(
    geo.box(0.06, 0.56, 0.62, { position: [-0.73, 0.46, 0] }),
    metalDark,
    'SidePanelR',
  );
  studio.mesh(
    geo.box(0.92, 0.44, 0.05, { position: [0, 0.45, 0.525] }),
    housing,
    'FrontPanel',
  );
  studio.mesh(
    geo.box(0.62, 0.075, 0.025, { position: [0, 0.5, 0.5625] }),
    glow,
    'FrontGlow',
  );
  studio.mesh(
    geo.box(0.3, 0.12, 0.05, { position: [0, 0.8, 0.525] }),
    accent,
    'FrontLatch',
  );

  // Hydraulic piston housings mounted on the back corners of the body.
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    studio.mesh(
      geo.merge([
        geo.cylinder(0.075, 0.09, 0.34, { position: [sx * 0.58, 0.82, -0.46], segments: 14 }),
        geo.cylinder(0.04, 0.04, 0.2, { position: [sx * 0.58, 1.05, -0.46], segments: 12 }),
      ]),
      housing,
      `Hydraulic_${side}`,
    );
  }

  // Hinged lid group: pivot along the back top edge at y=0.9, z=-0.5.
  const hinge = studio.group('LidHinge');
  hinge.position.set(0, 0.9, -0.5);
  const lid = studio.mesh(
    geo.merge([
      geo.roundedBox(1.38, 0.16, 0.98, 0.05, { position: [0, 0.08, 0.49], segments: 2 }),
      geo.roundedBox(1.0, 0.06, 0.58, 0.02, { position: [0, 0.19, 0.49], segments: 2 }),
      geo.box(0.34, 0.1, 0.06, { position: [0, 0.08, 0.99] }),
    ]),
    metalDark,
    'HydraulicLid',
  );
  studio.add(lid, hinge);
  studio.mesh(
    geo.cylinder(0.06, 0.06, 1.18, {
      position: [0, 0.9, -0.46],
      rotation: [0, 0, Math.PI / 2],
      segments: 16,
    }),
    accent,
    'HingeBar',
  );
  studio.mesh(
    geo.box(0.52, 0.045, 0.2, { position: [0, 1.12, -0.02] }),
    accent,
    'LidHandle',
  );

  // Loop: closed -> open -> hold -> close.
  studio.clips.push(
    anim.clip('LidOpen', 2.4, [
      anim.rotationTrack('LidHinge', [
        [0, [0, 0, 0]],
        [0.8, [-62, 0, 0]],
        [1.6, [-62, 0, 0]],
        [2.4, [0, 0, 0]],
      ]),
    ]),
  );
}
