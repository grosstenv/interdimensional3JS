import type { BufferGeometry, Material } from 'three';
import type { StudioContext } from '../engine';

/**
 * Flagship showcase: an Arcane Orrery temple built from all nine new CC0 1K
 * PBR sets (fabric, brick, ground, concrete, marble, leather, tiles,
 * painted metal, roofing tiles) plus CC0 wood, CSG-boolean arcade
 * architecture, sculpted marble reliefs, a custom GLSL energy core, rotating
 * planetary gears, and a CCD-IK mechanical arm. The `Showcase` clip is a 3.0s
 * seamless loop.
 */
export default async function ({ studio, geo, mat, csg, rig, anim, THREE }: StudioContext) {
  // ---- CC0 1K PBR material library (all 9 new sets + wood) ----
  const ground = mat.pbrFromCC0('ground', { repeat: 4 });
  ground.name = 'CC0 Ground (Ground037)';
  const brick = mat.pbrFromCC0('brick', { repeat: 6 });
  brick.name = 'CC0 Brick (Bricks059)';
  const concrete = mat.pbrFromCC0('concrete', { repeat: 3 });
  concrete.name = 'CC0 Concrete (Concrete034)';
  const marble = mat.pbrFromCC0('marble', { repeat: 2 });
  marble.name = 'CC0 Marble (Marble012)';
  const tiles = mat.pbrFromCC0('tiles', { repeat: 4 });
  tiles.name = 'CC0 Tiles (Tiles074)';
  const wood = mat.pbrFromCC0('wood', { repeat: 2 });
  wood.name = 'CC0 Wood (Wood066)';
  const paintedMetal = mat.pbrFromCC0('painted_metal', { repeat: 2 });
  paintedMetal.name = 'CC0 Painted Metal (PaintedMetal004)';
  const roof = mat.pbrFromCC0('roof', { repeat: 5 });
  roof.name = 'CC0 Roofing Tiles (RoofingTiles010)';
  const leather = mat.pbrFromCC0('leather', { repeat: 3 });
  leather.name = 'CC0 Leather (Leather037)';
  const fabric = mat.pbrFromCC0('fabric', { repeat: 2, side: THREE.DoubleSide });
  fabric.name = 'CC0 Fabric (Fabric026)';

  const brass = mat.metal(0xc9a34f, { roughness: 0.32, metalness: 0.9 });
  brass.name = 'Orrery Brass';
  const darkMetal = mat.pbr(0x252b35, { roughness: 0.42, metalness: 0.72 });
  darkMetal.name = 'Dark Mechanism Steel';
  const coreGlow = mat.glow(0xffb347, 2.6);
  coreGlow.name = 'Core Bead Glow';

  const addCylindricalUV = (
    geometry: BufferGeometry,
    uRepeat: number,
    vRepeat: number,
  ): BufferGeometry => {
    const position = geometry.getAttribute('position');
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      uv[i * 2] = (Math.atan2(x, z) / (Math.PI * 2) + 0.5) * uRepeat;
      uv[i * 2 + 1] = y * vRepeat;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geometry;
  };

  // ---- Grounded stepped foundation ----
  studio.mesh(
    geo.cylinder(5.05, 5.15, 0.18, { position: [0, 0.09, 0], segments: 64 }),
    ground,
    'GroundApron',
  );

  // CSG-boolean brick arcade drum with four arched openings.
  const cutterTools: BufferGeometry[] = [];
  for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const rad = 4.12;
    const px = Math.sin(angle) * rad;
    const pz = Math.cos(angle) * rad;
    cutterTools.push(
      geo.box(0.68, 0.58, 1.15, { position: [px, 0.5, pz], rotation: [0, angle, 0] }),
    );
    const arch = geo.cylinder(0.34, 0.34, 1.15, {
      rotation: [Math.PI / 2, 0, 0],
      segments: 18,
    });
    cutterTools.push(geo.apply(arch, { position: [px, 0.75, pz], rotation: [0, angle, 0] }));
  }
  const drumRaw = geo.cylinder(4.25, 4.25, 0.9, { position: [0, 0.64, 0], segments: 48 });
  const arcadeDrum = addCylindricalUV(csg.subtract(drumRaw, ...cutterTools), 3, 1);
  studio.mesh(arcadeDrum, brick, 'BrickArcadeDrum');

  studio.mesh(
    geo.cylinder(4.36, 4.36, 0.18, { position: [0, 1.15, 0], segments: 48 }),
    concrete,
    'ConcreteCornice',
  );
  studio.mesh(
    geo.cylinder(3.9, 3.96, 0.26, { position: [0, 1.34, 0], segments: 56 }),
    marble,
    'MarbleDeck',
  );
  studio.mesh(
    geo.cylinder(2.45, 2.45, 0.05, { position: [0, 1.485, 0], segments: 48 }),
    tiles,
    'TileMosaic',
  );

  // ---- Sculpted marble relief medallions on the arcade diagonals ----
  const reliefAngles = [Math.PI / 4, (Math.PI * 3) / 4, (Math.PI * 5) / 4, (Math.PI * 7) / 4];
  const reliefNames = ['NE', 'NW', 'SW', 'SE'];
  reliefAngles.forEach((angle, index) => {
    const reliefGeometry = geo.sculpt(geo.sphere(0.32, { widthSegments: 24, heightSegments: 16 }), [
      { brush: 'inflate', center: [0, 0.05, 0.22], delta: [0, 0, 0.16], strength: 0.95, radius: 0.28 },
      { brush: 'clay', center: [0, -0.1, 0.24], delta: [0, -0.06, 0.08], strength: 0.8, radius: 0.22 },
      { brush: 'crease', center: [0, 0.02, 0.32], delta: [0, 0, -0.09], strength: 0.9, radius: 0.13, falloff: 'sharp' },
      { brush: 'smooth', center: [0, 0.02, 0.3], strength: 0.35, radius: 0.26 },
    ]);
    const relief = studio.mesh(reliefGeometry, marble, `SculptedRelief_${reliefNames[index]}`);
    relief.position.set(Math.sin(angle) * 4.3, 0.72, Math.cos(angle) * 4.3);
    relief.rotation.y = angle;
    relief.scale.set(1.0, 1.32, 0.42);
  });

  // ---- Central marble pedestal, leather belt, tile/gear collar ----
  studio.mesh(
    geo.cylinder(1.35, 1.42, 0.48, { position: [0, 1.71, 0], segments: 36 }),
    concrete,
    'PedestalFoot',
  );
  studio.mesh(
    geo.torus(1.26, 0.09, { position: [0, 2.0, 0], rotation: [Math.PI / 2, 0, 0], segments: 36, widthSegments: 12 }),
    leather,
    'PedestalLeatherBelt',
  );
  studio.mesh(
    geo.lathe(
      [
        [1.22, 0],
        [1.16, 0.12],
        [0.96, 0.3],
        [0.8, 0.56],
        [0.72, 0.68],
      ],
      { position: [0, 2.04, 0], segments: 36 },
    ),
    marble,
    'PedestalColumn',
  );
  studio.mesh(
    geo.cylinder(0.86, 0.78, 0.14, { position: [0, 2.78, 0], segments: 32 }),
    marble,
    'PedestalCapital',
  );

  // ---- Planetary gear assembly (wood gears, painted-metal hubs) ----
  const gearY = 3.02;
  const gearPoint = (angle: number, radius: number): [number, number] => [
    Math.cos(angle) * radius,
    Math.sin(angle) * radius,
  ];
  const gearShape = (teeth: number, outer: number, root: number): Array<[number, number]> => {
    const points: Array<[number, number]> = [];
    const step = (Math.PI * 2) / teeth;
    for (let i = 0; i < teeth; i++) {
      const a = i * step;
      points.push(gearPoint(a, root));
      points.push(gearPoint(a + step * 0.14, outer));
      points.push(gearPoint(a + step * 0.36, outer));
      points.push(gearPoint(a + step * 0.5, root));
    }
    return points;
  };
  const circleHole = (radius: number, segments = 32): Array<[number, number]> => {
    const points: Array<[number, number]> = [];
    for (let i = 0; i < segments; i++) points.push(gearPoint((i / segments) * Math.PI * 2, radius));
    return points;
  };
  const gearGeometry = (
    teeth: number,
    outer: number,
    root: number,
    hole: number,
    bevel = 0.012,
  ): BufferGeometry =>
    geo.extrude(gearShape(teeth, outer, root), {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
      holes: [circleHole(hole)],
      rotation: [-Math.PI / 2, 0, 0],
      position: [0, -0.07, 0],
    });

  // Gear hub / carrier mounted on the pedestal capital.
  studio.mesh(
    geo.cylinder(0.5, 0.56, 0.18, { position: [0, 2.87, 0], segments: 28 }),
    paintedMetal,
    'GearboxHub',
  );
  // Radial wooden spokes brace the outer ring gear to the hub.
  const spokeAngles = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
  studio.mesh(
    geo.merge(
      spokeAngles.map((angle) =>
        geo.box(0.15, 0.16, 1.08, {
          position: [Math.sin(angle) * 0.86, 2.89, Math.cos(angle) * 0.86],
          rotation: [0, angle, 0],
        }),
      ),
    ),
    wood,
    'GearSpokes',
  );
  studio.mesh(
    gearGeometry(44, 1.42, 1.3, 1.1, 0.01),
    wood,
    'RingGear',
  ).position.y = gearY;

  const sunGear = studio.group('SunGear');
  sunGear.position.set(0, gearY, 0);
  sunGear.add(studio.mesh(gearGeometry(20, 0.46, 0.37, 0.14), wood, 'SunGearDisc'));
  sunGear.add(
    studio.mesh(geo.cylinder(0.12, 0.14, 0.18, { segments: 18 }), paintedMetal, 'SunGearHub'),
  );

  const planetCarrier = studio.group('PlanetCarrier');
  planetCarrier.position.set(0, gearY, 0);
  const planetOrbit = 0.82;
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const pivot = studio.group(`PlanetSpin${i + 1}`);
    pivot.position.set(Math.cos(angle) * planetOrbit, 0, Math.sin(angle) * planetOrbit);
    planetCarrier.add(pivot);
    const planet = studio.mesh(gearGeometry(14, 0.38, 0.3, 0.1), wood, `PlanetGearDisc${i + 1}`);
    pivot.add(planet);
    const hub = studio.mesh(
      geo.cylinder(0.085, 0.1, 0.2, { segments: 16 }),
      paintedMetal,
      `PlanetGearHub${i + 1}`,
    );
    pivot.add(hub);
  }

  // ---- Custom GLSL glowing energy core ----
  const energyCoreMat = mat.customShader({
    name: 'Arcane Energy Core GLSL',
    uniforms: {
      uTime: 1.35,
      uCoreA: new THREE.Color(0x39d7ff),
      uCoreB: new THREE.Color(0xffe08a),
      uRim: new THREE.Color(0xff6a2a),
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreA;
      uniform vec3 uCoreB;
      uniform vec3 uRim;
      varying vec3 vNormalView;
      varying vec3 vLocalPos;
      void main() {
        vec3 n = normalize(vNormalView);
        float fresnel = pow(1.0 - max(n.z, 0.0), 2.4);
        float bands = 0.5 + 0.5 * sin(vLocalPos.y * 11.0 + vLocalPos.x * 6.0 + uTime * 2.6);
        float veins = 0.5 + 0.5 * sin(vLocalPos.z * 17.0 - vLocalPos.y * 5.0 + uTime * 1.9);
        float plasma = smoothstep(0.25, 0.85, bands * 0.6 + veins * 0.4);
        vec3 col = mix(uCoreA * 0.55, uCoreB, plasma);
        col += uCoreB * pow(plasma, 3.0) * 0.9;
        col += uRim * fresnel * 1.6;
        float alpha = clamp(0.82 + fresnel * 0.28, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
  });
  const core = studio.mesh(
    geo.sphere(0.58, { position: [0, 4.02, 0], widthSegments: 48, heightSegments: 32 }),
    energyCoreMat,
    'EnergyCore',
  );
  core.castShadow = false;

  // Core support stem and leather collar.
  studio.mesh(
    geo.cylinder(0.17, 0.23, 0.68, { position: [0, 3.22, 0], segments: 20 }),
    darkMetal,
    'CoreStem',
  );
  studio.mesh(
    geo.torus(0.28, 0.075, { position: [0, 3.42, 0], rotation: [Math.PI / 2, 0, 0], segments: 24, widthSegments: 10 }),
    leather,
    'CoreLeatherCollar',
  );

  // Armillary orbit rings around the core.
  const ringA = studio.group('OrbitRingA');
  ringA.position.set(0, 4.02, 0);
  ringA.add(
    studio.mesh(
      geo.torus(0.86, 0.032, { rotation: [Math.PI / 2, 0, 0], segments: 48, widthSegments: 10 }),
      paintedMetal,
      'OrbitRingAHalo',
    ),
  );
  ringA.add(
    studio.mesh(
      geo.torus(1.02, 0.024, { segments: 48, widthSegments: 10 }),
      paintedMetal,
      'OrbitRingBHalo',
    ),
  );
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const bead = studio.mesh(
      geo.sphere(0.07, { widthSegments: 12, heightSegments: 8 }),
      coreGlow,
      `OrbitBead${i + 1}`,
    );
    bead.position.set(Math.cos(angle) * 0.86, 0, Math.sin(angle) * 0.86);
    ringA.add(bead);
  }
  const ringB = studio.group('OrbitRingB');
  ringB.position.set(0, 4.02, 0);
  ringB.add(
    studio.mesh(
      geo.torus(0.97, 0.03, {
        rotation: [0, Math.PI / 2, 0],
        segments: 48,
        widthSegments: 10,
      }),
      brass,
      'OrbitRingBTilt',
    ),
  );

  // ---- Marble pavilion columns, wooden ring beam, tiled roof ----
  const columnGeometry = geo.lathe(
    [
      [0.3, 0],
      [0.32, 0.12],
      [0.22, 0.26],
      [0.19, 0.65],
      [0.17, 3.2],
      [0.2, 3.48],
      [0.33, 3.7],
      [0.35, 3.88],
      [0.3, 3.95],
    ],
    { segments: 20 },
  );
  const columnPositions: Array<[string, number, number]> = [
    ['NE', 2.51, 2.51],
    ['NW', -2.51, 2.51],
    ['SW', -2.51, -2.51],
    ['SE', 2.51, -2.51],
  ];
  for (const [label, x, z] of columnPositions) {
    const column = studio.mesh(columnGeometry.clone(), marble, `MarbleColumn_${label}`);
    column.position.set(x, 1.47, z);
  }
  studio.mesh(
    geo.torus(3.55, 0.14, { position: [0, 5.45, 0], rotation: [Math.PI / 2, 0, 0], segments: 56, widthSegments: 12 }),
    wood,
    'WoodRingBeam',
  );
  // CSG-cut conical roof with an open oculus so the core and gears stay visible.
  const roofRaw = geo.cone(4.15, 1.5, { position: [0, 6.34, 0], segments: 36 });
  const roofOculus = geo.cylinder(1.6, 1.6, 4.0, { position: [0, 6.6, 0], segments: 36 });
  studio.mesh(
    addCylindricalUV(csg.subtract(roofRaw, roofOculus), 4, 1.2),
    roof,
    'RoofingTilesCanopy',
  );
  studio.mesh(
    geo.torus(1.6, 0.075, {
      position: [0, 6.01, 0],
      rotation: [Math.PI / 2, 0, 0],
      segments: 48,
      widthSegments: 10,
    }),
    brass,
    'OculusBrassRing',
  );

  // ---- Fabric drapery skirt around the pedestal foot ----
  studio.mesh(
    geo.cylinder(1.5, 1.58, 0.62, {
      position: [0, 1.81, 0],
      segments: 48,
      heightSegments: 4,
      openEnded: true,
    }),
    fabric,
    'FabricPedestalDrape',
  );

  // ---- Mechanical CCD-IK arm mounted on the deck ----
  studio.mesh(
    geo.cylinder(0.42, 0.48, 0.78, { position: [2.35, 1.86, 0], segments: 22 }),
    concrete,
    'ArmPedestal',
  );
  studio.mesh(
    geo.cylinder(0.5, 0.5, 0.14, { position: [2.35, 1.56, 0], segments: 22 }),
    paintedMetal,
    'ArmPedestalCollar',
  );

  const armRig = rig.buildSkeleton([
    { name: 'armBase', position: [2.35, 2.35, 0], tail: [0, 0.5, 0] },
    { name: 'armUpper', parent: 'armBase', position: [0, 0.5, 0], tail: [-1.0, 0, 0] },
    { name: 'armFore', parent: 'armUpper', position: [-1.0, 0, 0], tail: [-0.85, 0, 0] },
    { name: 'armWrist', parent: 'armFore', position: [-0.85, 0, 0], tail: [-0.25, 0, 0] },
  ]);
  studio.add(armRig.root);

  const armPart = (name: string, geometry: BufferGeometry, material: Material, bone: string) => {
    const mesh = rig.skinned(geometry, material, armRig, { rigid: bone });
    mesh.name = name;
    studio.add(mesh);
    return mesh;
  };

  armPart(
    'ArmTurret',
    geo.merge([
      geo.cylinder(0.33, 0.38, 0.64, { position: [2.35, 2.56, 0], segments: 22 }),
      geo.cylinder(0.22, 0.22, 0.5, {
        position: [2.35, 2.85, 0],
        rotation: [Math.PI / 2, 0, 0],
        segments: 20,
      }),
    ]),
    paintedMetal,
    'armBase',
  );
  armPart(
    'ArmUpper',
    geo.merge([
      geo.roundedBox(1.0, 0.26, 0.26, 0.06, { position: [1.85, 2.85, 0], segments: 2 }),
      geo.box(0.5, 0.08, 0.3, { position: [1.9, 2.85, 0] }),
    ]),
    paintedMetal,
    'armUpper',
  );
  armPart(
    'ArmUpperCuff',
    geo.cylinder(0.175, 0.175, 0.14, {
      position: [1.5, 2.85, 0],
      rotation: [0, 0, Math.PI / 2],
      segments: 18,
    }),
    leather,
    'armUpper',
  );
  armPart(
    'ArmPiston',
    geo.cylinder(0.045, 0.045, 0.46, {
      position: [1.82, 2.7, 0.15],
      rotation: [0, 0, Math.PI / 2],
      segments: 12,
    }),
    brass,
    'armUpper',
  );
  armPart(
    'ArmFore',
    geo.merge([
      geo.roundedBox(0.85, 0.2, 0.22, 0.05, { position: [0.925, 2.85, 0], segments: 2 }),
      geo.cylinder(0.14, 0.14, 0.26, {
        position: [1.35, 2.85, 0],
        rotation: [Math.PI / 2, 0, 0],
        segments: 18,
      }),
    ]),
    darkMetal,
    'armFore',
  );
  armPart(
    'ArmForeCuff',
    geo.cylinder(0.14, 0.14, 0.12, {
      position: [0.72, 2.85, 0],
      rotation: [0, 0, Math.PI / 2],
      segments: 16,
    }),
    leather,
    'armFore',
  );
  armPart(
    'ArmWrist',
    geo.merge([
      geo.cylinder(0.14, 0.14, 0.22, {
        position: [0.42, 2.85, 0],
        rotation: [0, 0, Math.PI / 2],
        segments: 16,
      }),
      geo.box(0.28, 0.055, 0.075, { position: [0.2, 2.85, 0.085], rotation: [0, 0.18, 0] }),
      geo.box(0.28, 0.055, 0.075, { position: [0.2, 2.85, -0.085], rotation: [0, -0.18, 0] }),
    ]),
    paintedMetal,
    'armWrist',
  );

  const reachChain = rig.addIKChain(armRig, {
    name: 'coreReach',
    bones: ['armUpper', 'armFore', 'armWrist'],
    target: [0.86, 4.0, 0.2],
    iterations: 32,
    tolerance: 0.004,
  });

  // ---- 3.0s looping Showcase clip ----
  const spinTracks = [
    anim.rotationTrack('SunGear', [
      [0, [0, 0, 0]],
      [0.75, [0, 90, 0]],
      [1.5, [0, 180, 0]],
      [2.25, [0, 270, 0]],
      [3.0, [0, 360, 0]],
    ]),
    anim.rotationTrack('PlanetCarrier', [
      [0, [0, 0, 0]],
      [0.75, [0, -90, 0]],
      [1.5, [0, -180, 0]],
      [2.25, [0, -270, 0]],
      [3.0, [0, -360, 0]],
    ]),
    anim.rotationTrack('OrbitRingA', [
      [0, [0, 0, 0]],
      [0.75, [0, 90, 0]],
      [1.5, [0, 180, 0]],
      [2.25, [0, 270, 0]],
      [3.0, [0, 360, 0]],
    ]),
    anim.rotationTrack('OrbitRingB', [
      [0, [0, 0, 0]],
      [0.75, [0, -90, 0]],
      [1.5, [0, -180, 0]],
      [2.25, [0, -270, 0]],
      [3.0, [0, -360, 0]],
    ]),
  ];
  for (let i = 1; i <= 3; i++) {
    const direction = i % 2 === 1 ? 1 : -1;
    spinTracks.push(
      anim.rotationTrack(`PlanetSpin${i}`, [
        [0, [0, 0, 0]],
        [0.75, [0, direction * 120, 0]],
        [1.5, [0, direction * 240, 0]],
        [2.25, [0, direction * 360, 0]],
        [3.0, [0, direction * 480, 0]],
      ]),
    );
  }

  studio.clips.push(
    anim.clip('Showcase', 3.0, [
      ...spinTracks,
      anim.ikTargetTrack(reachChain.targetName, [
        [0, [0.86, 4.0, 0.2]],
        [0.75, [0.72, 4.28, -0.28]],
        [1.5, [0.68, 4.12, -0.42]],
        [2.25, [0.8, 3.86, 0.36]],
        [3.0, [0.86, 4.0, 0.2]],
      ]),
      anim.scaleTrack('EnergyCore', [
        [0, [1, 1, 1]],
        [0.75, [1.07, 1.07, 1.07]],
        [1.5, [1, 1, 1]],
        [2.25, [1.05, 1.05, 1.05]],
        [3.0, [1, 1, 1]],
      ]),
    ]),
  );
}
