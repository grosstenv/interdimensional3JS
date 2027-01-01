import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  bakeMaterial,
  bakeSceneMaterials,
  needsTextureBake,
} from '../src/engine/bake';
import { customShader } from '../src/engine/materials';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeDataTexture(
  width: number,
  height: number,
  data: Uint8Array,
  colorSpace: THREE.ColorSpace = THREE.NoColorSpace,
): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function asData(texture: THREE.Texture | null | undefined): Uint8Array {
  assert.ok(texture, 'expected a texture');
  const image = texture.image as { data?: Uint8Array; width?: number; height?: number };
  assert.ok(image?.data, 'expected DataTexture pixel data');
  return image.data;
}

test('needsTextureBake detects procedural DataTexture and custom shader materials only', () => {
  const plain = new THREE.MeshStandardMaterial({ color: 0xffffff });
  assert.equal(needsTextureBake(plain), false);

  const procedural = new THREE.MeshStandardMaterial({
    map: makeDataTexture(2, 2, new Uint8Array(16).fill(255), THREE.SRGBColorSpace),
  });
  assert.equal(needsTextureBake(procedural), true);

  const shader = customShader({
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main(){ gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }',
  });
  assert.equal(needsTextureBake(shader), true);
});

test('bakeMaterial samples procedural DataTextures into standard PBR maps', () => {
  const map = makeDataTexture(
    2,
    2,
    new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 255,
      0, 0, 255, 255, 255, 255, 255, 255,
    ]),
    THREE.SRGBColorSpace,
  );
  const roughnessMap = makeDataTexture(2, 2, new Uint8Array(16).fill(128));
  const normalMap = makeDataTexture(
    2,
    2,
    new Uint8Array([
      128, 128, 255, 255, 128, 128, 255, 255,
      128, 128, 255, 255, 128, 128, 255, 255,
    ]),
  );
  const source = new THREE.MeshStandardMaterial({
    name: 'ProceduralTest',
    map,
    roughnessMap,
    normalMap,
    roughness: 0.8,
    metalness: 0.4,
  });

  const baked = bakeMaterial(source, { size: 16 });
  assert.ok(baked.isMeshStandardMaterial);
  assert.equal(baked.name, 'ProceduralTest');
  assert.ok(baked.map instanceof THREE.DataTexture);
  assert.ok(baked.roughnessMap instanceof THREE.DataTexture);
  assert.ok(baked.metalnessMap instanceof THREE.DataTexture);
  assert.ok(baked.normalMap instanceof THREE.DataTexture);
  assert.equal(baked.roughnessMap, baked.metalnessMap);

  for (const texture of [baked.map, baked.roughnessMap, baked.normalMap]) {
    const image = texture.image as { width: number; height: number };
    assert.equal(image.width, 16);
    assert.equal(image.height, 16);
    const data = asData(texture);
    assert.equal(data.length, 16 * 16 * 4);
    for (const value of data) {
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 255);
    }
  }

  const albedo = asData(baked.map);
  // Top-left is dominated by the red source texel, top-right by green.
  assert.ok(albedo[0] > albedo[1], `expected red texel, got rgb ${albedo[0]},${albedo[1]},${albedo[2]}`);
  const rightOffset = 15 * 4;
  assert.ok(albedo[rightOffset + 1] > albedo[rightOffset], 'expected green texel on the right');
  const orm = asData(baked.roughnessMap);
  assert.ok(orm[1] > 90 && orm[1] < 115, `expected baked roughness near 102, got ${orm[1]}`);
  assert.ok(orm[2] > 90 && orm[2] < 115, `expected baked metalness near 102, got ${orm[2]}`);
  const normal = asData(baked.normalMap);
  assert.deepEqual(Array.from(normal.subarray(0, 4)), [128, 128, 255, 255]);
});

test('headless shader baking falls back to named color uniforms', () => {
  const canopy = customShader({
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }',
    uniforms: {
      uColorA: new THREE.Color(0x1f5b3a),
      uColorB: new THREE.Color(0x8fcf5f),
      uRim: new THREE.Color(0xd8f09a),
    },
  });
  const baked = bakeMaterial(canopy, { size: 8 });
  const albedo = asData(baked.map);
  assert.ok(albedo[1] > albedo[0] && albedo[1] > albedo[2], 'expected green foliage albedo');
  assert.ok(albedo[1] > 60, `expected non-grey green, got rgb ${albedo[0]},${albedo[1]},${albedo[2]}`);
});

test('bakeSceneMaterials converts shader materials, preserves slots, and restores on dispose', () => {
  const root = new THREE.Group();
  const shader = customShader({
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main(){ gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }',
    uniforms: { color: '#ff0000', roughness: 0.25, metalness: 0.5 },
    name: 'RedShader',
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shader);
  root.add(mesh);

  const baked = bakeSceneMaterials(root, { size: 16 });
  assert.equal(baked.bakedCount, 1);
  assert.notEqual(mesh.material, shader);
  const material = mesh.material as THREE.MeshStandardMaterial;
  assert.ok(material.isMeshStandardMaterial);
  assert.equal(material.name, 'RedShader');
  const albedo = asData(material.map);
  assert.equal(albedo[0], 255);
  assert.equal(albedo[1], 0);
  assert.equal(albedo[2], 0);
  const orm = asData(material.roughnessMap);
  assert.ok(orm[1] > 50 && orm[1] < 80, `expected roughness ~64, got ${orm[1]}`);
  assert.ok(orm[2] > 110 && orm[2] < 145, `expected metalness ~128, got ${orm[2]}`);

  baked.restore();
  assert.equal(mesh.material, shader);
  baked.dispose();
  assert.equal(mesh.material, shader);
});

interface GlbJson {
  materials?: Array<{
    name?: string;
    extras?: { bakedFromType?: string };
    pbrMetallicRoughness?: {
      baseColorTexture?: { index: number };
      metallicRoughnessTexture?: { index: number };
    };
    normalTexture?: { index: number };
  }>;
  images?: Array<{ bufferView?: number; mimeType?: string }>;
  bufferViews?: Array<{ byteOffset?: number; byteLength: number }>;
  meshes?: Array<{ primitives?: Array<{ attributes?: Record<string, number> }> }>;
}

function parseGlb(buffer: Buffer): { json: GlbJson; binaryOffset: number } {
  assert.equal(buffer.readUInt32LE(0), 0x46546c67, 'expected GLB magic');
  assert.equal(buffer.readUInt32LE(4), 2, 'expected glTF 2.0');
  const jsonLength = buffer.readUInt32LE(12);
  assert.equal(buffer.readUInt32LE(16), 0x4e4f534a, 'expected JSON chunk');
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8')) as GlbJson;
  const binaryOffset = 20 + jsonLength + 8;
  return { json, binaryOffset };
}

test('CLI exports GLB with --bake-textures and --bake-size', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'interdimensional-bake-'));
  try {
    const scriptPath = path.join(dir, 'baked-model.ts');
    const outPath = path.join(dir, 'baked-model.glb');
    writeFileSync(
      scriptPath,
      `export default async function ({ studio, geo, mat }) {
  const shader = mat.customShader({
    vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vPos; void main(){ gl_FragColor = vec4(0.5 + 0.5 * sin(vPos.y * 6.0), 0.4, 0.9, 1.0); }',
    uniforms: { roughness: 0.3, metalness: 0.15 },
    name: 'BakedEnergy',
  });
  studio.mesh(geo.box(1, 1, 1, { position: [-1, 0.5, 0] }), mat.proceduralWood({ repeat: 2, size: 64 }), 'WoodBox');
  studio.mesh(geo.torus(0.4, 0.14, { position: [1, 0.6, 0] }), shader, 'ShaderRing');
}
`,
    );

    const tsxCli = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const agentScript = path.join(REPO_ROOT, 'scripts', 'agent.ts');
    assert.ok(existsSync(tsxCli), 'tsx CLI must be installed');
    const result = spawnSync(
      process.execPath,
      [
        tsxCli,
        agentScript,
        'export',
        'glb',
        '--script',
        scriptPath,
        '--bake-textures',
        '--bake-size',
        '64',
        '--out',
        outPath,
      ],
      { cwd: REPO_ROOT, encoding: 'utf8', timeout: 180_000 },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Wrote .*baked-model\.glb/);
    assert.ok(existsSync(outPath));

    const buffer = readFileSync(outPath);
    const { json, binaryOffset } = parseGlb(buffer);
    const materials = json.materials ?? [];
    assert.equal(materials.length, 2);
    const shaderMaterial = materials.find((material) => material.extras?.bakedFromType === 'ShaderMaterial');
    assert.ok(shaderMaterial, 'custom shader should be baked into a standard material');
    assert.equal(shaderMaterial.name, 'BakedEnergy');
    for (const material of materials) {
      assert.ok(material.pbrMetallicRoughness?.baseColorTexture, 'missing baked albedo map');
      assert.ok(material.pbrMetallicRoughness?.metallicRoughnessTexture, 'missing baked roughness map');
      assert.ok(material.normalTexture, 'missing baked normal map');
    }

    const primitives = (json.meshes ?? []).flatMap((mesh) => mesh.primitives ?? []);
    assert.ok(primitives.length >= 2);
    for (const primitive of primitives) {
      assert.ok(primitive.attributes?.TANGENT !== undefined, 'normal-mapped mesh should export explicit tangents');
    }

    const images = json.images ?? [];
    assert.ok(images.length >= 6, `expected at least 6 baked images, got ${images.length}`);
    for (const image of images) {
      assert.equal(image.mimeType, 'image/png');
      assert.ok(image.bufferView !== undefined);
      const view = json.bufferViews?.[image.bufferView];
      assert.ok(view);
      const start = binaryOffset + (view.byteOffset ?? 0);
      const png = buffer.subarray(start, start + view.byteLength);
      assert.equal(png.toString('ascii', 1, 4), 'PNG');
      assert.equal(png.readUInt32BE(16), 64, 'baked albedo/normal/ORM width should match --bake-size');
      assert.equal(png.readUInt32BE(20), 64, 'baked albedo/normal/ORM height should match --bake-size');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
