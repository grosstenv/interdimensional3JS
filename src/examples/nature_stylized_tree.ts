import type { StudioContext } from '../engine';

/**
 * Nature template: a procedural stylized tree with CC0 wood/stone PBR and a
 * custom GLSL wind-sway shader on the low-poly foliage canopy.
 */
export default async function ({ studio, geo, mat, THREE }: StudioContext) {
  const wood = mat.pbrFromCC0('wood', { repeat: 2, color: 0xd9c2a3 });
  wood.name = 'CC0 Bark Wood';
  const stone = mat.pbrFromCC0('stone', { repeat: 2 });
  stone.name = 'CC0 Mossy Stone';

  // Trunk + branches merged as one wood mesh (origin at ground y=0).
  const trunk = geo.merge([
    geo.cylinder(0.24, 0.38, 2.35, { position: [0, 1.175, 0], segments: 10 }),
    geo.cylinder(0.1, 0.15, 1.35, {
      position: [0.35, 2.42, 0.12],
      rotation: [0.12, 0, -0.62],
      segments: 8,
    }),
    geo.cylinder(0.09, 0.14, 1.25, {
      position: [-0.32, 2.4, -0.08],
      rotation: [-0.1, 0, 0.62],
      segments: 8,
    }),
    geo.cylinder(0.075, 0.11, 1.05, {
      position: [0.02, 2.45, 0.34],
      rotation: [0.62, 0, 0.04],
      segments: 8,
    }),
  ]);
  studio.mesh(trunk, wood, 'TreeTrunk');

  // Canopy: faceted merged spheres with custom wind-sway vertex shader.
  const canopyGeometry = geo.noise(
    geo.merge([
      geo.sphere(0.98, { position: [0, 3.35, 0], widthSegments: 9, heightSegments: 6 }),
      geo.sphere(0.72, { position: [0.8, 2.95, 0.08], widthSegments: 8, heightSegments: 5 }),
      geo.sphere(0.7, { position: [-0.78, 3.0, -0.08], widthSegments: 8, heightSegments: 5 }),
      geo.sphere(0.66, { position: [0.05, 2.92, 0.74], widthSegments: 8, heightSegments: 5 }),
      geo.sphere(0.68, { position: [0.02, 3.05, -0.74], widthSegments: 8, heightSegments: 5 }),
    ]),
    { amplitude: 0.09, frequency: 2.6, octaves: 2, seed: 17 },
  );
  const canopyMat = mat.customShader({
    name: 'Wind Sway Foliage',
    uniforms: {
      uTime: 1.15,
      uWind: 1.0,
      uColorA: new THREE.Color(0x1f5b3a),
      uColorB: new THREE.Color(0x8fcf5f),
      uRim: new THREE.Color(0xd8f09a),
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWind;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        vec3 p = position;
        float sway = sin(uTime * 1.7 + p.y * 2.4 + p.x * 1.3);
        float sway2 = cos(uTime * 1.1 + p.z * 2.1);
        float weight = smoothstep(2.1, 4.2, p.y) * uWind;
        p.x += sway * 0.085 * weight;
        p.z += sway2 * 0.06 * weight;
        vHeight = p.y;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uRim;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        vec3 n = normalize(vNormal);
        float light = max(dot(n, normalize(vec3(0.35, 0.85, 0.4))), 0.0);
        float gradient = clamp((vHeight - 2.1) / 2.0, 0.0, 1.0);
        vec3 base = mix(uColorA, uColorB, gradient * 0.85 + light * 0.25);
        vec3 col = base * (0.38 + light * 0.78);
        col += uRim * pow(1.0 - max(n.z, 0.0), 2.2) * 0.22;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
  studio.mesh(canopyGeometry, canopyMat, 'Canopy');

  // Grounded mossy rocks around the trunk base.
  const rock1 = geo.noise(
    geo.sphere(0.28, { position: [0.52, 0.24, 0.06], widthSegments: 7, heightSegments: 5 }),
    { amplitude: 0.06, frequency: 3.2, octaves: 2, seed: 4 },
  );
  studio.mesh(rock1, stone, 'RockA');
  const rock2 = geo.noise(
    geo.sphere(0.23, { position: [-0.48, 0.2, 0.16], widthSegments: 7, heightSegments: 5 }),
    { amplitude: 0.05, frequency: 3.6, octaves: 2, seed: 9 },
  );
  studio.mesh(rock2, stone, 'RockB');
  const rock3 = geo.noise(
    geo.sphere(0.21, { position: [0.04, 0.18, -0.5], widthSegments: 7, heightSegments: 5 }),
    { amplitude: 0.045, frequency: 4.1, octaves: 2, seed: 12 },
  );
  studio.mesh(rock3, stone, 'RockC');

  // Gentle canopy sway clip kept for timeline playback compatibility (bones none).
  void mat;
  void canopyMat;
}
