import type { BufferGeometry } from 'three';
import type { StudioContext } from '../engine';

/**
 * Architecture template: a modular clock tower built with CC0 stone and wood
 * PBR sets. The footprint is centered so the center of mass stays over the base.
 */
export default async function ({ studio, geo, mat, anim }: StudioContext) {
  const stone = mat.pbrFromCC0('stone', { repeat: 2, roughness: 1 });
  stone.name = 'CC0 Stone (Rock035)';
  const stoneDark = mat.pbrFromCC0('stone', { repeat: 3, color: 0x9fa4ad, roughness: 1 });
  stoneDark.name = 'CC0 Dark Stone';
  const wood = mat.pbrFromCC0('wood', { repeat: 2 });
  wood.name = 'CC0 Wood (Wood066)';
  const woodDark = mat.pbrFromCC0('wood', { repeat: 2, color: 0x8a6a4a });
  woodDark.name = 'CC0 Dark Oak';
  const brass = mat.metal(0xd8b25e, { roughness: 0.34, metalness: 0.88 });
  brass.name = 'Clock Brass';
  const glass = mat.pbr(0x1c2b3a, { roughness: 0.18, metalness: 0.45, emissive: 0x0c1a26, emissiveIntensity: 0.4 });
  glass.name = 'Dark Glass';

  // Stone plinth (ground support).
  const plinth = studio.mesh(
    geo.roundedBox(3.1, 0.7, 3.1, 0.12, { position: [0, 0.35, 0], segments: 2 }),
    stoneDark,
    'Plinth',
  );
  plinth.castShadow = true;

  // Stepped stone shaft.
  const shaft = studio.mesh(
    geo.cylinder(0.98, 1.12, 5.0, { position: [0, 3.2, 0], segments: 14 }),
    stone,
    'TowerShaft',
  );
  shaft.castShadow = true;

  // Stone belt courses / cornices.
  studio.mesh(
    geo.cylinder(1.28, 1.2, 0.28, { position: [0, 5.84, 0], segments: 14 }),
    stoneDark,
    'LowerCornice',
  );
  studio.mesh(
    geo.cylinder(1.12, 1.08, 1.5, { position: [0, 6.73, 0], segments: 14 }),
    stone,
    'ClockChamber',
  );
  studio.mesh(
    geo.cylinder(1.34, 1.24, 0.26, { position: [0, 7.61, 0], segments: 14 }),
    stoneDark,
    'UpperCornice',
  );

  // Wooden roof and finial.
  studio.mesh(
    geo.cone(1.38, 1.55, { position: [0, 8.515, 0], segments: 12 }),
    wood,
    'ClockRoof',
  );
  studio.mesh(
    geo.merge([
      geo.cylinder(0.045, 0.06, 0.32, { position: [0, 9.4, 0], segments: 10 }),
      geo.sphere(0.1, { position: [0, 9.6, 0], widthSegments: 12, heightSegments: 8 }),
    ]),
    brass,
    'Finial',
  );

  // Clock face assembly on the front (+Z) of the chamber.
  const faceZ = 1.095;
  studio.mesh(
    geo.torus(0.6, 0.085, { position: [0, 6.73, faceZ + 0.02], segments: 12, widthSegments: 36 }),
    woodDark,
    'ClockBezel',
  );
  studio.mesh(
    geo.cylinder(0.53, 0.53, 0.05, {
      position: [0, 6.73, faceZ + 0.02],
      rotation: [Math.PI / 2, 0, 0],
      segments: 28,
    }),
    mat.pbr(0xe9e2d0, { roughness: 0.6, metalness: 0.05 }),
    'ClockFace',
  );

  // Hour and minute hands (separate meshes so the minute hand can animate).
  const hourHand = studio.mesh(
    geo.box(0.075, 0.3, 0.035, { position: [0.04, 6.82, faceZ + 0.075], rotation: [0, 0, -0.95] }),
    brass,
    'HourHand',
  );
  hourHand.castShadow = false;
  const minutePivot = studio.group('MinuteHand');
  minutePivot.position.set(0, 6.73, faceZ + 0.08);
  const minuteBlade = studio.mesh(
    geo.box(0.06, 0.42, 0.03, { position: [0, 0.2, 0] }),
    brass,
    'MinuteHandBlade',
  );
  minuteBlade.castShadow = false;
  studio.add(minuteBlade, minutePivot);
  studio.mesh(
    geo.sphere(0.06, { position: [0, 6.73, faceZ + 0.1], widthSegments: 12, heightSegments: 8 }),
    brass,
    'ClockPin',
  );

  // Arched timber windows on the shaft (front and back).
  const windowFrames = geo.merge([
    geo.box(0.42, 0.86, 0.1, { position: [0, 2.35, 1.07] }),
    geo.box(0.42, 0.86, 0.1, { position: [0, 4.25, 1.07] }),
    geo.box(0.42, 0.86, 0.1, { position: [0, 2.35, -1.07] }),
    geo.box(0.42, 0.86, 0.1, { position: [0, 4.25, -1.07] }),
  ]);
  studio.mesh(windowFrames, woodDark, 'WindowFrames');
  const windowGlass = geo.merge([
    geo.box(0.3, 0.72, 0.04, { position: [0, 2.35, 1.13] }),
    geo.box(0.3, 0.72, 0.04, { position: [0, 4.25, 1.13] }),
    geo.box(0.3, 0.72, 0.04, { position: [0, 2.35, -1.13] }),
    geo.box(0.3, 0.72, 0.04, { position: [0, 4.25, -1.13] }),
  ]);
  studio.mesh(windowGlass, glass, 'WindowGlass');

  // Corner buttresses at the base.
  const buttressParts: BufferGeometry[] = [];
  for (const [x, z] of [[1.28, 1.28], [-1.28, 1.28], [1.28, -1.28], [-1.28, -1.28]] as const) {
    buttressParts.push(
      geo.roundedBox(0.36, 1.5, 0.36, 0.05, { position: [x, 0.75, z], segments: 2 }),
    );
  }
  studio.mesh(geo.merge(buttressParts), stoneDark, 'Buttresses');

  // Subtle clock hand tick animation.
  studio.clips.push(
    anim.clip('ClockTick', 4, [
      anim.rotationTrack('MinuteHand', [
        [0, [0, 0, 24]],
        [1, [0, 0, 30]],
        [2, [0, 0, 36]],
        [3, [0, 0, 42]],
        [4, [0, 0, 24]],
      ]),
    ]),
  );
}
