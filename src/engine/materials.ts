import * as THREE from 'three';

export type PbrOptions = Omit<THREE.MeshStandardMaterialParameters, 'color'> & {
  color?: THREE.ColorRepresentation;
};

/** Creates a PBR material. Defaults to a soft dielectric with medium roughness. */
export function pbr(
  color: THREE.ColorRepresentation = 0x9aa3ad,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    roughness: 0.55,
    metalness: 0.15,
    ...options,
    color: options.color ?? color,
  });
}

/** Brushed or polished metal. */
export function metal(
  color: THREE.ColorRepresentation = 0xc4ccd6,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return pbr(color, { roughness: 0.28, metalness: 0.95, ...options });
}

/** Painted plastic or rubber. */
export function plastic(
  color: THREE.ColorRepresentation = 0xe6e9ee,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return pbr(color, { roughness: 0.42, metalness: 0.02, ...options });
}

/** Self-lit emissive material for visors, screens, energy cores, and lamps. */
export function glow(
  color: THREE.ColorRepresentation = 0x4fe3ff,
  intensity = 2.2,
  options: PbrOptions = {},
): THREE.MeshStandardMaterial {
  return pbr(color, {
    roughness: 0.3,
    metalness: 0,
    emissive: color,
    emissiveIntensity: intensity,
    ...options,
  });
}

// ---------------------------------------------------------------------------
// Deterministic 2D noise helpers
// ---------------------------------------------------------------------------

function hash2(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix | 0, 374761393) +
    Math.imul(iy | 0, 668265263) +
    Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Classic 2D Perlin gradient noise in roughly [-1, 1]. Deterministic for a seed. */
export function perlin2D(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fade(fx);
  const v = fade(fy);

  const grad = (gx: number, gy: number, dx: number, dy: number): number => {
    const angle = hash2(gx, gy, seed) * Math.PI * 2;
    return Math.cos(angle) * dx + Math.sin(angle) * dy;
  };

  const n00 = grad(ix, iy, fx, fy);
  const n10 = grad(ix + 1, iy, fx - 1, fy);
  const n01 = grad(ix, iy + 1, fx, fy - 1);
  const n11 = grad(ix + 1, iy + 1, fx - 1, fy - 1);
  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD2: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** 2D simplex noise in roughly [-1, 1]. Deterministic for a seed. */
export function simplex2D(x: number, y: number, seed = 0): number {
  const s = (x + y) * F2;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - (i - t);
  const y0 = y - (j - t);
  const i1 = x0 > y0 ? 1 : 0;
  const j1 = x0 > y0 ? 0 : 1;
  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2;
  const y2 = y0 - 1 + 2 * G2;

  const corner = (cx: number, cy: number, dx: number, dy: number): number => {
    const t0 = 0.5 - dx * dx - dy * dy;
    if (t0 <= 0) return 0;
    const gi = Math.floor(hash2(cx, cy, seed) * GRAD2.length) % GRAD2.length;
    const g = GRAD2[gi];
    return t0 * t0 * t0 * t0 * (g[0] * dx + g[1] * dy);
  };

  return 70 * (corner(i, j, x0, y0) + corner(i + i1, j + j1, x1, y1) + corner(i + 1, j + 1, x2, y2));
}

function fbm2(x: number, y: number, seed: number, octaves: number): number {
  let total = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;
  const count = Math.max(1, Math.floor(octaves));
  for (let octave = 0; octave < count; octave++) {
    total += perlin2D(x * frequency, y * frequency, seed + octave * 97) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return norm > 0 ? total / norm : 0;
}

// ---------------------------------------------------------------------------
// Procedural texture maps (DataTexture based, DOM-free)
// ---------------------------------------------------------------------------

export interface ProceduralTextureOptions {
  /** Texture resolution in pixels (default 256). */
  size?: number;
  /** Deterministic seed (default 0). */
  seed?: number;
  /** UV repeats as a number or [u, v] pair (default 1). */
  repeat?: number | [number, number];
  anisotropy?: number;
}

export interface ProceduralMaps {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  dispose(): void;
}

export interface ProceduralMaterialOptions extends ProceduralTextureOptions {
  color?: THREE.ColorRepresentation;
  metalness?: number;
  roughness?: number;
  normalScale?: number;
  /** Additional PBR parameters passed through to MeshStandardMaterial. */
  material?: PbrOptions;
}

type Vec2 = [number, number];
type ColorStop = [number, number, number];

interface PixelField {
  color: ColorStop;
  height: number;
  roughness: number;
}

interface MapInput {
  options: ProceduralTextureOptions;
  sample: (u: number, v: number) => PixelField;
}

function applyRepeat(texture: THREE.Texture, repeat: number | [number, number], anisotropy: number): void {
  const pair: Vec2 = typeof repeat === 'number' ? [repeat, repeat] : repeat;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(pair[0], pair[1]);
  texture.anisotropy = Math.max(1, Math.round(anisotropy));
}

function toByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value * 255)));
}

function buildMaps(input: MapInput): ProceduralMaps {
  const size = Math.max(8, Math.min(1024, Math.round(input.options.size ?? 256)));
  const repeat = input.options.repeat ?? 1;
  const anisotropy = input.options.anisotropy ?? 8;
  const colorData = new Uint8Array(size * size * 4);
  const normalData = new Uint8Array(size * size * 4);
  const roughnessData = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const index = y * size + x;
      const field = input.sample(u, v);
      height[index] = field.height;
      const o = index * 4;
      colorData[o] = toByte(field.color[0]);
      colorData[o + 1] = toByte(field.color[1]);
      colorData[o + 2] = toByte(field.color[2]);
      colorData[o + 3] = 255;
      const rough = toByte(field.roughness);
      roughnessData[o] = rough;
      roughnessData[o + 1] = rough;
      roughnessData[o + 2] = rough;
      roughnessData[o + 3] = 255;
    }
  }

  // Derive tangent-space normals from the height field (wrapping Sobel filter).
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (px: number, py: number): number =>
        height[((py + size) % size) * size + ((px + size) % size)];
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const o = (y * size + x) * 4;
      normalData[o] = toByte((nx / len) * 0.5 + 0.5);
      normalData[o + 1] = toByte((ny / len) * 0.5 + 0.5);
      normalData[o + 2] = toByte((nz / len) * 0.5 + 0.5);
      normalData[o + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  applyRepeat(map, repeat, anisotropy);

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.generateMipmaps = true;
  normalMap.needsUpdate = true;
  applyRepeat(normalMap, repeat, anisotropy);

  const roughnessMap = new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;
  applyRepeat(roughnessMap, repeat, anisotropy);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose(): void {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

function mixColor(a: ColorStop, b: ColorStop, t: number): ColorStop {
  const k = THREE.MathUtils.clamp(t, 0, 1);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

export interface WoodGrainOptions extends ProceduralTextureOptions {
  light?: THREE.ColorRepresentation;
  dark?: THREE.ColorRepresentation;
  rings?: number;
}

/** Procedural wood grain color, normal, and roughness maps. */
export function woodGrain(options: WoodGrainOptions = {}): ProceduralMaps {
  const seed = options.seed ?? 1;
  const light = new THREE.Color(options.light ?? 0xc9985d);
  const dark = new THREE.Color(options.dark ?? 0x6d4426);
  const lightRgb: ColorStop = [light.r, light.g, light.b];
  const darkRgb: ColorStop = [dark.r, dark.g, dark.b];
  const rings = options.rings ?? 14;

  return buildMaps({
    options,
    sample: (u, v) => {
      const warp = fbm2(u * 3.5, v * 2.2, seed, 3) * 0.35;
      const streak = simplex2D(u * 32, v * 2.5, seed + 11) * 0.06;
      const ringValue = Math.sin((u * rings + warp * 4 + streak) * Math.PI * 2) * 0.5 + 0.5;
      const fine = fbm2(u * 65, v * 9, seed + 23, 2) * 0.12;
      const tone = THREE.MathUtils.clamp(Math.pow(ringValue, 0.72) + fine, 0, 1);
      const color = mixColor(darkRgb, lightRgb, tone);
      return {
        color,
        height: tone * 0.55 + (1 - ringValue) * 0.2,
        roughness: 0.52 + (1 - tone) * 0.28 + fine * 0.2,
      };
    },
  });
}

export interface MetalTextureOptions extends ProceduralTextureOptions {
  color?: THREE.ColorRepresentation;
  brushed?: boolean;
  weather?: number;
}

/** Procedural brushed or weathered metal color, normal, and roughness maps. */
export function metalTexture(options: MetalTextureOptions = {}): ProceduralMaps {
  const seed = options.seed ?? 2;
  const base = new THREE.Color(options.color ?? 0xb8c1cc);
  const dark = base.clone().multiplyScalar(0.55);
  const rust = new THREE.Color(0x6b4a32);
  const baseRgb: ColorStop = [base.r, base.g, base.b];
  const darkRgb: ColorStop = [dark.r, dark.g, dark.b];
  const rustRgb: ColorStop = [rust.r, rust.g, rust.b];
  const weather = THREE.MathUtils.clamp(options.weather ?? 0, 0, 1);
  const brushed = options.brushed ?? true;

  return buildMaps({
    options,
    sample: (u, v) => {
      const brush = brushed
        ? simplex2D(u * 5, v * 180, seed) * 0.5 + perlin2D(u * 3, v * 240, seed + 5) * 0.22
        : fbm2(u * 12, v * 12, seed, 3);
      const patch = fbm2(u * 5, v * 5, seed + 31, 4) * 0.5 + 0.5;
      const scratch = Math.max(0, simdash(u, v, seed)) * 0.35;
      const tone = THREE.MathUtils.clamp(0.5 + brush * 0.22 + scratch, 0, 1);
      let color = mixColor(darkRgb, baseRgb, tone);
      let rough = 0.28 + (1 - tone) * 0.24 + scratch * 0.3;
      let height = tone * 0.3 + patch * 0.25;
      if (weather > 0) {
        const rustMask = THREE.MathUtils.clamp((patch - (1 - weather * 0.9)) * 3.2, 0, 1);
        color = mixColor(color, rustRgb, rustMask * 0.8);
        rough = lerp(rough, 0.84, rustMask);
        height += rustMask * 0.45;
      }
      return { color, height, roughness: rough };
    },
  });
}

function simdash(u: number, v: number, seed: number): number {
  return Math.max(0, simplex2D(u * 46 + seed, v * 120, seed + 3) - 0.55) * 1.6;
}

export interface BrushedMetalOptions extends ProceduralTextureOptions {
  color?: THREE.ColorRepresentation;
}

/** Fine directional brushed-metal maps. */
export function brushedMetal(options: BrushedMetalOptions = {}): ProceduralMaps {
  return metalTexture({ ...options, brushed: true, weather: 0 });
}

export interface WeatheredMetalOptions extends ProceduralTextureOptions {
  color?: THREE.ColorRepresentation;
  weather?: number;
}

/** Oxidized, pitted, weathered-metal maps. */
export function weatheredMetal(options: WeatheredMetalOptions = {}): ProceduralMaps {
  return metalTexture({ ...options, brushed: false, weather: options.weather ?? 0.65 });
}

export interface NoiseTextureOptions extends ProceduralTextureOptions {
  /** 'perlin' (default) or 'simplex'. */
  algorithm?: 'perlin' | 'simplex';
  octaves?: number;
  frequency?: number;
  /** Base tint colors for the generated albedo. */
  low?: THREE.ColorRepresentation;
  high?: THREE.ColorRepresentation;
  roughnessRange?: [number, number];
}

/** Extracts one channel (r = Perlin/fractal, g = simplex, b = roughness/height) as a texture. */
export function noiseTexture(options: NoiseTextureOptions = {}): THREE.DataTexture {
  const maps = noiseMaps(options);
  const texture = maps.map;
  maps.normalMap.dispose();
  maps.roughnessMap.dispose();
  return texture;
}

/** Fractal Perlin/simplex noise color, normal, and roughness maps. */
export function noiseMaps(options: NoiseTextureOptions = {}): ProceduralMaps {
  const seed = options.seed ?? 7;
  const algorithm = options.algorithm ?? 'perlin';
  const octaves = options.octaves ?? 4;
  const frequency = options.frequency ?? 4;
  const low = new THREE.Color(options.low ?? 0x3a3f48);
  const high = new THREE.Color(options.high ?? 0xb9c3d0);
  const lowRgb: ColorStop = [low.r, low.g, low.b];
  const highRgb: ColorStop = [high.r, high.g, high.b];
  const [roughMin, roughMax] = options.roughnessRange ?? [0.35, 0.8];

  return buildMaps({
    options,
    sample: (u, v) => {
      const value =
        algorithm === 'simplex'
          ? (simplex2D(u * frequency, v * frequency, seed) * 0.5 + 0.5) * 0.6 +
            (fbm2(u * frequency * 2, v * frequency * 2, seed + 13, octaves) * 0.5 + 0.5) * 0.4
          : fbm2(u * frequency, v * frequency, seed, octaves) * 0.5 + 0.5;
      const t = THREE.MathUtils.clamp(value, 0, 1);
      return {
        color: mixColor(lowRgb, highRgb, t),
        height: t,
        roughness: lerp(roughMin, roughMax, 1 - t),
      };
    },
  });
}

export interface GridTextureOptions extends ProceduralTextureOptions {
  /** Number of cells along each axis (default 8). */
  cells?: number;
  lineWidth?: number;
  base?: THREE.ColorRepresentation;
  line?: THREE.ColorRepresentation;
  /** 'grid' draws lines; 'checker' fills alternating cells. */
  pattern?: 'grid' | 'checker';
}

/** Procedural grid or checkerboard color, normal, and roughness maps. */
export function gridTexture(options: GridTextureOptions = {}): ProceduralMaps {
  const cells = Math.max(1, Math.round(options.cells ?? 8));
  const lineWidth = THREE.MathUtils.clamp(options.lineWidth ?? 0.08, 0.01, 0.5);
  const base = new THREE.Color(options.base ?? 0xd7dde6);
  const line = new THREE.Color(options.line ?? 0x252b35);
  const baseRgb: ColorStop = [base.r, base.g, base.b];
  const lineRgb: ColorStop = [line.r, line.g, line.b];
  const pattern = options.pattern ?? 'grid';

  return buildMaps({
    options,
    sample: (u, v) => {
      if (pattern === 'checker') {
        const cx = Math.floor(u * cells);
        const cy = Math.floor(v * cells);
        const odd = (cx + cy) % 2 === 1;
        const edge = Math.min(
          (u * cells) % 1,
          1 - ((u * cells) % 1),
          (v * cells) % 1,
          1 - ((v * cells) % 1),
        );
        const bevel = THREE.MathUtils.smoothstep(edge, 0, 0.035);
        return {
          color: odd ? lineRgb : baseRgb,
          height: (odd ? 0.35 : 0.55) + bevel * 0.1,
          roughness: odd ? 0.68 : 0.42,
        };
      }
      const fx = Math.abs(((u * cells) % 1) - 0.5) * 2;
      const fy = Math.abs(((v * cells) % 1) - 0.5) * 2;
      const distToLine = 1 - Math.max(fx, fy);
      const isLine = distToLine < lineWidth;
      const bevel = isLine ? 1 : THREE.MathUtils.smoothstep(lineWidth * 2 - distToLine, 0, lineWidth);
      return {
        color: isLine ? lineRgb : baseRgb,
        height: isLine ? 0.7 : 0.4 + bevel * 0.05,
        roughness: isLine ? 0.7 : 0.46,
      };
    },
  });
}

export function grid(options: GridTextureOptions = {}): ProceduralMaps {
  return gridTexture({ ...options, pattern: 'grid' });
}

export function checker(options: GridTextureOptions = {}): ProceduralMaps {
  return gridTexture({ ...options, pattern: 'checker' });
}

function materialFromMaps(
  maps: ProceduralMaps,
  options: ProceduralMaterialOptions,
  defaults: { metalness: number; roughness: number },
): THREE.MeshStandardMaterial {
  const { material, color, metalness, roughness, normalScale, ...textureOptions } = options;
  void textureOptions;
  const result = pbr(color ?? 0xffffff, {
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    metalness: metalness ?? defaults.metalness,
    roughness: roughness ?? defaults.roughness,
    normalScale: new THREE.Vector2(normalScale ?? 1, normalScale ?? 1),
    ...material,
  });
  result.userData.proceduralMaps = maps;
  return result;
}

/** Convenience builders returning ready-to-use PBR materials with generated maps. */
export function proceduralWood(options: ProceduralMaterialOptions = {}): THREE.MeshStandardMaterial {
  return materialFromMaps(woodGrain(options), options, { metalness: 0.02, roughness: 0.78 });
}

export function proceduralMetal(options: ProceduralMaterialOptions = {}): THREE.MeshStandardMaterial {
  return materialFromMaps(
    metalTexture({ ...options, brushed: true, weather: 0 }),
    options,
    { metalness: 0.92, roughness: 0.4 },
  );
}

export function proceduralWeatheredMetal(options: ProceduralMaterialOptions = {}): THREE.MeshStandardMaterial {
  return materialFromMaps(
    metalTexture({ ...options, brushed: false, weather: 0.65 }),
    options,
    { metalness: 0.78, roughness: 0.55 },
  );
}

export function proceduralNoise(options: ProceduralMaterialOptions = {}): THREE.MeshStandardMaterial {
  return materialFromMaps(noiseMaps(options), options, { metalness: 0.1, roughness: 0.65 });
}

export function proceduralGrid(options: ProceduralMaterialOptions & GridTextureOptions = {}): THREE.MeshStandardMaterial {
  return materialFromMaps(grid(options), options, { metalness: 0.1, roughness: 0.55 });
}

export function proceduralChecker(options: ProceduralMaterialOptions & GridTextureOptions = {}): THREE.MeshStandardMaterial {
  return materialFromMaps(checker(options), options, { metalness: 0.1, roughness: 0.55 });
}

// ---------------------------------------------------------------------------
// CC0 PBR texture loader
// ---------------------------------------------------------------------------

export type CC0PresetName =
  | 'metal'
  | 'wood'
  | 'stone'
  | 'fabric'
  | 'brick'
  | 'ground'
  | 'concrete'
  | 'marble'
  | 'leather'
  | 'tiles'
  | 'painted_metal'
  | 'roof';

export interface CC0PresetFile {
  folder: string;
  color: string;
  normal: string;
  roughness: string;
  defaultMetalness: number;
  defaultRoughness: number;
}

/** Committed ambientCG CC0 1K PBR sets under `public/textures/cc0/`. */
export const CC0_PRESETS: Record<CC0PresetName, CC0PresetFile> = {
  metal: {
    folder: 'metal',
    color: 'Metal032_1K-JPG_Color.jpg',
    normal: 'Metal032_1K-JPG_NormalGL.jpg',
    roughness: 'Metal032_1K-JPG_Roughness.jpg',
    defaultMetalness: 0.92,
    defaultRoughness: 1,
  },
  wood: {
    folder: 'wood',
    color: 'Wood066_1K-JPG_Color.jpg',
    normal: 'Wood066_1K-JPG_NormalGL.jpg',
    roughness: 'Wood066_1K-JPG_Roughness.jpg',
    defaultMetalness: 0.02,
    defaultRoughness: 1,
  },
  stone: {
    folder: 'stone',
    color: 'Rock035_1K-JPG_Color.jpg',
    normal: 'Rock035_1K-JPG_NormalGL.jpg',
    roughness: 'Rock035_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  fabric: {
    folder: 'fabric',
    color: 'Fabric026_1K-JPG_Color.jpg',
    normal: 'Fabric026_1K-JPG_NormalGL.jpg',
    roughness: 'Fabric026_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  brick: {
    folder: 'brick',
    color: 'Bricks059_1K-JPG_Color.jpg',
    normal: 'Bricks059_1K-JPG_NormalGL.jpg',
    roughness: 'Bricks059_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  ground: {
    folder: 'ground',
    color: 'Ground037_1K-JPG_Color.jpg',
    normal: 'Ground037_1K-JPG_NormalGL.jpg',
    roughness: 'Ground037_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  concrete: {
    folder: 'concrete',
    color: 'Concrete034_1K-JPG_Color.jpg',
    normal: 'Concrete034_1K-JPG_NormalGL.jpg',
    roughness: 'Concrete034_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  marble: {
    folder: 'marble',
    color: 'Marble012_1K-JPG_Color.jpg',
    normal: 'Marble012_1K-JPG_NormalGL.jpg',
    roughness: 'Marble012_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  leather: {
    folder: 'leather',
    color: 'Leather037_1K-JPG_Color.jpg',
    normal: 'Leather037_1K-JPG_NormalGL.jpg',
    roughness: 'Leather037_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  tiles: {
    folder: 'tiles',
    color: 'Tiles074_1K-JPG_Color.jpg',
    normal: 'Tiles074_1K-JPG_NormalGL.jpg',
    roughness: 'Tiles074_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
  painted_metal: {
    folder: 'painted_metal',
    color: 'PaintedMetal004_1K-JPG_Color.jpg',
    normal: 'PaintedMetal004_1K-JPG_NormalGL.jpg',
    roughness: 'PaintedMetal004_1K-JPG_Roughness.jpg',
    defaultMetalness: 0.25,
    defaultRoughness: 1,
  },
  roof: {
    folder: 'roof',
    color: 'RoofingTiles010_1K-JPG_Color.jpg',
    normal: 'RoofingTiles010_1K-JPG_NormalGL.jpg',
    roughness: 'RoofingTiles010_1K-JPG_Roughness.jpg',
    defaultMetalness: 0,
    defaultRoughness: 1,
  },
};

export interface CC0PbrOptions extends Omit<PbrOptions, 'map' | 'normalMap' | 'roughnessMap' | 'normalScale'> {
  repeat?: number | [number, number];
  normalScale?: number;
  anisotropy?: number;
}

function publicAssetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}${path.replace(/^\/+/, '')}`;
}

/**
 * Loads a committed CC0 PBR texture preset (one of the 12 `CC0PresetName`
 * entries) into a MeshStandardMaterial. Textures resolve from
 * `public/textures/cc0/` using Vite's base URL, so relative deployment
 * subpaths keep working.
 */
export function pbrFromCC0(
  presetName: CC0PresetName,
  options: CC0PbrOptions = {},
): THREE.MeshStandardMaterial {
  const preset = CC0_PRESETS[presetName];
  if (!preset) {
    throw new Error(`Unknown CC0 PBR preset "${String(presetName)}". Use: ${Object.keys(CC0_PRESETS).join(', ')}.`);
  }
  const {
    repeat = 1,
    normalScale = 1,
    anisotropy = 8,
    color,
    metalness,
    roughness,
    ...rest
  } = options;
  const root = `textures/cc0/${preset.folder}`;
  const loader = new THREE.TextureLoader();
  const configure = (texture: THREE.Texture, srgb: boolean): THREE.Texture => {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    const pair: Vec2 = typeof repeat === 'number' ? [repeat, repeat] : repeat;
    texture.repeat.set(pair[0], pair[1]);
    texture.anisotropy = Math.max(1, Math.round(anisotropy));
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  };
  const colorMap = configure(loader.load(publicAssetUrl(`${root}/${preset.color}`)), true);
  const normalMap = configure(loader.load(publicAssetUrl(`${root}/${preset.normal}`)), false);
  const roughnessMap = configure(loader.load(publicAssetUrl(`${root}/${preset.roughness}`)), false);
  const result = pbr(color ?? 0xffffff, {
    map: colorMap,
    normalMap,
    roughnessMap,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    metalness: metalness ?? preset.defaultMetalness,
    roughness: roughness ?? preset.defaultRoughness,
    ...rest,
  });
  result.userData.cc0Preset = presetName;
  result.userData.ownedTextures = [colorMap, normalMap, roughnessMap];
  return result;
}

// ---------------------------------------------------------------------------
// Custom shader material
// ---------------------------------------------------------------------------

export type ShaderUniformInput =
  | THREE.IUniform
  | number
  | boolean
  | THREE.ColorRepresentation
  | THREE.Vector2
  | THREE.Vector3
  | THREE.Vector4
  | THREE.Matrix3
  | THREE.Matrix4
  | THREE.Texture
  | readonly number[];

export interface CustomShaderOptions {
  vertexShader: string;
  fragmentShader: string;
  uniforms?: Record<string, ShaderUniformInput>;
  side?: THREE.Side;
  transparent?: boolean;
  depthWrite?: boolean;
  depthTest?: boolean;
  wireframe?: boolean;
  name?: string;
  blending?: THREE.Blending;
  defines?: Record<string, string | number | boolean>;
  extensions?: THREE.ShaderMaterialParameters['extensions'];
}

function isUniform(value: ShaderUniformInput): value is THREE.IUniform {
  return (
    typeof value === 'object' &&
    value !== null &&
    'value' in value &&
    !(value instanceof THREE.Color) &&
    !(value instanceof THREE.Vector2) &&
    !(value instanceof THREE.Vector3) &&
    !(value instanceof THREE.Vector4) &&
    !(value instanceof THREE.Matrix3) &&
    !(value instanceof THREE.Matrix4) &&
    !(value instanceof THREE.Texture)
  );
}

/** Converts ergonomic uniform inputs into THREE.IUniform entries. */
export function normalizeUniforms(
  uniforms: Record<string, ShaderUniformInput> = {},
): Record<string, THREE.IUniform> {
  const result: Record<string, THREE.IUniform> = {};
  for (const [key, raw] of Object.entries(uniforms)) {
    if (isUniform(raw)) {
      result[key] = raw;
    } else if (typeof raw === 'number' || typeof raw === 'boolean') {
      result[key] = { value: raw };
    } else if (typeof raw === 'string' || raw instanceof THREE.Color) {
      result[key] = { value: new THREE.Color(raw as THREE.ColorRepresentation) };
    } else if (Array.isArray(raw)) {
      if (raw.length === 2) result[key] = { value: new THREE.Vector2(raw[0], raw[1]) };
      else if (raw.length === 3) result[key] = { value: new THREE.Vector3(raw[0], raw[1], raw[2]) };
      else if (raw.length === 4) result[key] = { value: new THREE.Vector4(raw[0], raw[1], raw[2], raw[3]) };
      else result[key] = { value: [...raw] };
    } else {
      result[key] = { value: raw };
    }
  }
  return result;
}

/** Creates a ShaderMaterial from custom GLSL vertex/fragment sources and uniforms. */
export function customShader(options: CustomShaderOptions): THREE.ShaderMaterial {
  if (!options.vertexShader || !options.fragmentShader) {
    throw new Error('mat.customShader requires both vertexShader and fragmentShader.');
  }
  const material = new THREE.ShaderMaterial({
    name: options.name,
    vertexShader: options.vertexShader,
    fragmentShader: options.fragmentShader,
    uniforms: normalizeUniforms(options.uniforms),
    side: options.side ?? THREE.FrontSide,
    transparent: options.transparent ?? false,
    depthWrite: options.depthWrite ?? true,
    depthTest: options.depthTest ?? true,
    wireframe: options.wireframe ?? false,
    blending: options.blending,
    defines: options.defines,
    extensions: options.extensions,
  });
  if (options.name) material.name = options.name;
  material.userData.customShader = true;
  return material;
}
