import type { StudioContext } from '../engine';

/**
 * Vehicle template: a four-wheel rover with suspension arms and a looping
 * rolling animation. Wheels are ground-contact cylinders rotated around X.
 */
export default async function ({ studio, geo, mat, anim }: StudioContext) {
  const hull = mat.plastic(0xe7ecf2, { roughness: 0.42, metalness: 0.1 });
  hull.name = 'Rover Hull';
  const panel = mat.pbr(0x2b3442, { roughness: 0.52, metalness: 0.35 });
  panel.name = 'Graphite Panel';
  const accent = mat.plastic(0xff7a2e, { roughness: 0.38, metalness: 0.08 });
  accent.name = 'Rover Orange';
  const tire = mat.pbr(0x1c2026, { roughness: 0.86, metalness: 0.02 });
  tire.name = 'Rubber Tire';
  const chrome = mat.metal(0xd0d6de, { roughness: 0.25, metalness: 0.95 });
  chrome.name = 'Suspension Steel';
  const glass = mat.pbr(0x0c1a26, { roughness: 0.12, metalness: 0.55, emissive: 0x0a2230, emissiveIntensity: 0.35 });
  glass.name = 'Windshield';
  const lamp = mat.glow(0xffd66b, 2.4);
  lamp.name = 'Headlamp';

  // Main chassis: top at y=0.955, sides at x=±0.70.
  studio.mesh(
    geo.roundedBox(1.4, 0.35, 2.6, 0.12, { position: [0, 0.78, 0], segments: 3 }),
    hull,
    'Chassis',
  );
  studio.mesh(
    geo.roundedBox(0.84, 0.05, 2.3, 0.02, { position: [0, 0.58, 0], segments: 2 }),
    panel,
    'SkidPlate',
  );

  // Cabin sits exactly on the chassis deck.
  studio.mesh(
    geo.roundedBox(1.15, 0.5, 1.0, 0.12, { position: [0, 1.205, -0.15], segments: 3 }),
    hull,
    'Cabin',
  );
  studio.mesh(
    geo.box(0.8, 0.28, 0.04, { position: [0, 1.23, 0.37] }),
    glass,
    'Windshield',
  );

  // Roof antenna and sensor mast.
  studio.mesh(
    geo.merge([
      geo.cylinder(0.022, 0.03, 0.4, { position: [0.42, 1.655, -0.45], segments: 10 }),
      geo.sphere(0.055, { position: [0.42, 1.86, -0.45], widthSegments: 10, heightSegments: 7 }),
    ]),
    chrome,
    'Antenna',
  );
  studio.mesh(
    geo.cylinder(0.11, 0.13, 0.16, { position: [0, 1.535, -0.3], segments: 16 }),
    panel,
    'RoofSensor',
  );

  // Headlamps touch the front face of the chassis.
  studio.mesh(
    geo.merge([
      geo.cylinder(0.095, 0.095, 0.05, { position: [0.44, 0.82, 1.325], rotation: [Math.PI / 2, 0, 0], segments: 18 }),
      geo.cylinder(0.095, 0.095, 0.05, { position: [-0.44, 0.82, 1.325], rotation: [Math.PI / 2, 0, 0], segments: 18 }),
    ]),
    lamp,
    'Headlamps',
  );
  studio.mesh(
    geo.box(0.72, 0.12, 0.05, { position: [0, 0.82, 1.325] }),
    panel,
    'FrontGrille',
  );

  // Four wheels at ground level (radius 0.5, center y=0.5) with suspension arms.
  const wheelGeometry = geo.cylinder(0.5, 0.5, 0.26, {
    rotation: [0, 0, Math.PI / 2],
    segments: 24,
  });
  const hubGeometry = geo.merge([
    geo.cylinder(0.19, 0.19, 0.04, { rotation: [0, 0, Math.PI / 2], segments: 18 }),
    geo.box(0.05, 0.32, 0.07),
    geo.box(0.05, 0.07, 0.32),
  ]);
  const wheels: string[] = [];
  const hubs: string[] = [];
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    for (const [end, sz] of [['F', 1], ['R', -1]] as const) {
      const wheelName = `Wheel_${end}${side}`;
      const hubName = `Hub_${end}${side}`;
      wheels.push(wheelName);
      hubs.push(hubName);
      studio.mesh(wheelGeometry.clone(), tire, wheelName).position.set(sx * 0.95, 0.5, sz * 1.05);
      studio.mesh(hubGeometry.clone(), accent, hubName).position.set(sx * 1.1, 0.5, sz * 1.05);
      studio.mesh(
        geo.box(0.12, 0.12, 0.16, { position: [sx * 0.76, 0.78, sz * 1.05] }),
        chrome,
        `Suspension_${end}${side}`,
      );
      studio.mesh(
        geo.cylinder(0.09, 0.09, 0.08, {
          position: [sx * 0.95, 0.78, sz * 1.05],
          rotation: [Math.PI / 2, 0, 0],
          segments: 14,
        }),
        chrome,
        `Shock_${end}${side}`,
      );
    }
  }

  // Rolling clip: each wheel spins one full turn about X over 1.6s.
  const tracks = [...wheels, ...hubs].map((name) =>
    anim.rotationTrack(name, [
      [0, [0, 0, 0]],
      [0.4, [90, 0, 0]],
      [0.8, [180, 0, 0]],
      [1.2, [270, 0, 0]],
      [1.6, [360, 0, 0]],
    ]),
  );
  studio.clips.push(anim.clip('Rolling', 1.6, tracks));
}
