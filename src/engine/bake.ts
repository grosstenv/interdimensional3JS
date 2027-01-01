import * as THREE from 'three';

export interface BakeTexturesOptions {
  /** Output texture resolution in pixels (default 512, clamped to 16-4096). */
  size?: number;
  /** Alias for `size`. */
  resolution?: number;
}

export interface BakeMaterialContext {
  /** Geometry used to rasterize custom shader materials into UV space. */
  geometry?: THREE.BufferGeometry;
  /** World matrix passed to custom shaders so `modelMatrix` matches the mesh. */
  matrixWorld?: THREE.Matrix4;
}

export interface BakedMaterials {
  /** Number of mesh material slots replaced by baked standard materials. */
  bakedCount: number;
  /** Unique baked PBR materials created for the scene. */
  materials: THREE.MeshStandardMaterial[];
  /** Owning textures created for the baked materials. */
  textures: THREE.DataTexture[];
  /** Restores every mesh's original material. Safe to call repeatedly. */
  restore(): void;
  /** Restores materials and frees baked textures/materials. */
  dispose(): void;
}

const MIN_BAKE_SIZE = 16;
const MAX_BAKE_SIZE = 4096;
const DEFAULT_BAKE_SIZE = 512;

type RGBA = [number, number, number, number];

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function linearToSrgb(value: number): number {
  const c = clamp01(value);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function toByte(value: number): number {
  return Math.round(clamp01(value) * 255);
}

function resolveBakeSize(options: BakeTexturesOptions): number {
  const raw = options.size ?? options.resolution ?? DEFAULT_BAKE_SIZE;
  if (!Number.isFinite(raw)) return DEFAULT_BAKE_SIZE;
  return Math.max(MIN_BAKE_SIZE, Math.min(MAX_BAKE_SIZE, Math.round(raw)));
}

function wrapCoord(value: number, mode: THREE.Wrapping): number {
  if (mode === THREE.RepeatWrapping) return value - Math.floor(value);
  if (mode === THREE.MirroredRepeatWrapping) {
    const period = 2;
    const wrapped = ((value % period) + period) % period;
    return wrapped > 1 ? period - wrapped : wrapped;
  }
  return clamp01(value);
}

function textureTransform(tex: THREE.Texture, u: number, v: number): [number, number] {
  if (typeof tex.updateMatrix === 'function') tex.updateMatrix();
  const e = tex.matrix.elements;
  return [e[0] * u + e[3] * v + e[6], e[1] * u + e[4] * v + e[7]];
}

function sampleTexture(tex: THREE.Texture, u: number, v: number): RGBA | null {
  const image = tex.image as
    | { data?: ArrayLike<number>; width?: number; height?: number }
    | undefined;
  if (!image?.data || !image.width || !image.height) return null;
  const [tu, tv] = textureTransform(tex, u, v);
  const x = wrapCoord(tu, tex.wrapS) * image.width;
  const y = wrapCoord(tv, tex.wrapT) * image.height;
  const data = image.data;
  const width = image.width;
  const height = image.height;
  const channels = Math.max(1, Math.floor(data.length / (width * height)));
  const scale = data instanceof Float32Array ? 1 : 1 / 255;

  const wrapIndex = (value: number, max: number, mode: THREE.Wrapping): number => {
    if (mode === THREE.RepeatWrapping) return ((value % max) + max) % max;
    if (mode === THREE.MirroredRepeatWrapping) {
      const period = max * 2;
      const wrapped = ((value % period) + period) % period;
      return wrapped >= max ? period - 1 - wrapped : wrapped;
    }
    return Math.max(0, Math.min(max - 1, value));
  };
  const at = (px: number, py: number, channel: number): number => {
    const cx = wrapIndex(px, width, tex.wrapS);
    const cy = wrapIndex(py, height, tex.wrapT);
    const c = Math.min(channel, channels - 1);
    return (data[(cy * width + cx) * channels + c] ?? 0) * scale;
  };

  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sampleChannel = (channel: number): number => {
    const c00 = at(x0, y0, channel);
    const c10 = at(x0 + 1, y0, channel);
    const c01 = at(x0, y0 + 1, channel);
    const c11 = at(x0 + 1, y0 + 1, channel);
    const top = c00 + (c10 - c00) * tx;
    const bottom = c01 + (c11 - c01) * tx;
    return top + (bottom - top) * ty;
  };
  const alpha = channels > 3 ? sampleChannel(3) : 1;
  return [sampleChannel(0), sampleChannel(1), sampleChannel(2), alpha];
}

function makeDataTexture(
  data: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
  name: string,
): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.name = name;
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

function createBakedMaterial(
  source: THREE.Material,
  albedoData: Uint8Array,
  ormData: Uint8Array,
  normalData: Uint8Array,
  size: number,
): { material: THREE.MeshStandardMaterial; textures: THREE.DataTexture[] } {
  const label = source.name || source.type || 'Material';
  const albedo = makeDataTexture(albedoData, size, THREE.SRGBColorSpace, `${label}_albedo`);
  const orm = makeDataTexture(ormData, size, THREE.NoColorSpace, `${label}_roughness`);
  const normal = makeDataTexture(normalData, size, THREE.NoColorSpace, `${label}_normal`);

  const standard = source as THREE.MeshStandardMaterial;
  const sourceNormalScale =
    standard.normalScale instanceof THREE.Vector2 ? standard.normalScale : new THREE.Vector2(1, 1);
  const material = new THREE.MeshStandardMaterial({
    name: source.name || `${source.type}_baked`,
    map: albedo,
    roughnessMap: orm,
    metalnessMap: orm,
    normalMap: normal,
    roughness: 1,
    metalness: 1,
    color: 0xffffff,
    // Keep X scale but zero Y so GLTFExporter does not try to canvas-flip a DataTexture.
    normalScale: new THREE.Vector2(Math.abs(sourceNormalScale.x) || 1, 0),
    emissive: standard.emissive instanceof THREE.Color ? standard.emissive.clone() : new THREE.Color(0, 0, 0),
    emissiveIntensity: typeof standard.emissiveIntensity === 'number' ? standard.emissiveIntensity : 1,
    side: source.side,
    transparent: source.transparent,
    opacity: source.opacity,
    alphaTest: typeof standard.alphaTest === 'number' ? standard.alphaTest : 0,
    depthWrite: source.depthWrite,
    depthTest: source.depthTest,
    wireframe: Boolean(standard.wireframe),
  });
  material.userData.bakedFrom = source.uuid;
  material.userData.bakedFromType = source.type;
  return { material, textures: [albedo, orm, normal] };
}

/** Returns true for ShaderMaterial/RawShaderMaterial or materials carrying procedural DataTextures. */
export function needsTextureBake(material: THREE.Material): boolean {
  if (
    (material as THREE.ShaderMaterial).isShaderMaterial ||
    (material as { isRawShaderMaterial?: boolean }).isRawShaderMaterial
  ) {
    return true;
  }
  if (material.userData?.customShader || material.userData?.proceduralMaps) return true;
  const standard = material as THREE.MeshStandardMaterial;
  const maps: Array<THREE.Texture | null | undefined> = [
    standard.map,
    standard.normalMap,
    standard.roughnessMap,
    standard.metalnessMap,
    standard.emissiveMap,
    standard.aoMap,
    standard.bumpMap,
    standard.displacementMap,
  ];
  return maps.some((texture) => Boolean(texture && (texture as THREE.DataTexture).isDataTexture));
}

function bakeStandardMaterial(
  material: THREE.Material,
  size: number,
): { material: THREE.MeshStandardMaterial; textures: THREE.DataTexture[] } {
  const standard = material as THREE.MeshStandardMaterial;
  const albedoData = new Uint8Array(size * size * 4);
  const ormData = new Uint8Array(size * size * 4);
  const normalData = new Uint8Array(size * size * 4);
  const baseColor = standard.color instanceof THREE.Color ? standard.color : new THREE.Color(1, 1, 1);
  const roughnessBase = typeof standard.roughness === 'number' ? standard.roughness : 0.7;
  const metalnessBase = typeof standard.metalness === 'number' ? standard.metalness : 0;
  const mapIsSrgb = standard.map ? standard.map.colorSpace === THREE.SRGBColorSpace : true;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const offset = (y * size + x) * 4;

      let r = baseColor.r;
      let g = baseColor.g;
      let b = baseColor.b;
      const mapSample = standard.map ? sampleTexture(standard.map, u, v) : null;
      if (mapSample) {
        if (mapIsSrgb) {
          r *= srgbToLinear(mapSample[0]);
          g *= srgbToLinear(mapSample[1]);
          b *= srgbToLinear(mapSample[2]);
        } else {
          r *= mapSample[0];
          g *= mapSample[1];
          b *= mapSample[2];
        }
      }
      albedoData[offset] = toByte(linearToSrgb(r));
      albedoData[offset + 1] = toByte(linearToSrgb(g));
      albedoData[offset + 2] = toByte(linearToSrgb(b));
      albedoData[offset + 3] =
        standard.transparent && mapSample ? toByte(mapSample[3] * standard.opacity) : 255;

      let roughness = roughnessBase;
      if (standard.roughnessMap) {
        const sample = sampleTexture(standard.roughnessMap, u, v);
        if (sample) roughness *= sample[1];
      }
      let metalness = metalnessBase;
      if (standard.metalnessMap) {
        const sample = sampleTexture(standard.metalnessMap, u, v);
        if (sample) metalness *= sample[2];
      }
      ormData[offset] = 255;
      ormData[offset + 1] = toByte(roughness);
      ormData[offset + 2] = toByte(metalness);
      ormData[offset + 3] = 255;

      if (standard.normalMap) {
        const sample = sampleTexture(standard.normalMap, u, v);
        if (sample) {
          normalData[offset] = toByte(sample[0]);
          normalData[offset + 1] = toByte(sample[1]);
          normalData[offset + 2] = toByte(sample[2]);
          normalData[offset + 3] = 255;
          continue;
        }
      }
      normalData[offset] = 128;
      normalData[offset + 1] = 128;
      normalData[offset + 2] = 255;
      normalData[offset + 3] = 255;
    }
  }

  return createBakedMaterial(material, albedoData, ormData, normalData, size);
}

function injectUvClipPosition(source: string): string {
  const match = /void\s+main\s*\(\s*(?:void\s*)?\)\s*\{/.exec(source);
  if (!match) return source;
  const open = match.index + match[0].length - 1;
  let depth = 0;
  let close = -1;
  let lineComment = false;
  let blockComment = false;
  let quote = '';
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') {
        blockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') {
      lineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      blockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0) return source;
  const injection = '\n  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);\n';
  return `${source.slice(0, close)}${injection}${source.slice(close)}`;
}

class GpuBakeContext {
  private renderer: THREE.WebGLRenderer | null | undefined;

  private getRenderer(): THREE.WebGLRenderer | null {
    if (this.renderer !== undefined) return this.renderer;
    try {
      if (typeof document === 'undefined') {
        this.renderer = null;
        return null;
      }
      const canvas = document.createElement('canvas');
      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: true,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(1);
      renderer.setSize(64, 64, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer = renderer;
    } catch {
      this.renderer = null;
    }
    return this.renderer;
  }

  bakeShader(
    material: THREE.ShaderMaterial,
    geometry: THREE.BufferGeometry,
    matrixWorld: THREE.Matrix4 | undefined,
    size: number,
  ): Uint8Array | null {
    const renderer = this.getRenderer();
    const uv = geometry.getAttribute('uv');
    if (!renderer || !uv) return null;
    const clone = material.clone() as THREE.ShaderMaterial;
    clone.vertexShader = injectUvClipPosition(material.vertexShader);
    clone.side = THREE.DoubleSide;
    clone.transparent = false;
    clone.depthTest = false;
    clone.depthWrite = false;
    clone.blending = THREE.NoBlending;
    clone.wireframe = false;
    clone.toneMapped = false;
    clone.needsUpdate = true;

    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geometry, clone);
    mesh.matrixAutoUpdate = false;
    if (matrixWorld) mesh.matrix.copy(matrixWorld);
    mesh.matrixWorld.copy(mesh.matrix);
    // The injected UV-space clip position ignores the mesh's world-space bounds,
    // so disable frustum culling or world-offset meshes (e.g. tree canopies) get culled.
    mesh.frustumCulled = false;
    scene.add(mesh);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const renderTarget = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    renderTarget.texture.colorSpace = THREE.NoColorSpace;

    const pixels = new Uint8Array(size * size * 4);
    try {
      renderer.setRenderTarget(renderTarget);
      renderer.setViewport(0, 0, size, size);
      renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(renderTarget, 0, 0, size, size, pixels);
      return pixels;
    } catch {
      return null;
    } finally {
      renderer.setRenderTarget(null);
      renderTarget.dispose();
      clone.dispose();
      scene.remove(mesh);
    }
  }

  dispose(): void {
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.renderer = null;
  }
}

function colorFromUniformValue(value: unknown): THREE.Color | null {
  if (value instanceof THREE.Color) return value.clone();
  if (typeof value === 'number' || typeof value === 'string') {
    try {
      return new THREE.Color(value as THREE.ColorRepresentation);
    } catch {
      return null;
    }
  }
  if (
    Array.isArray(value) &&
    value.length >= 3 &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item))
  ) {
    return new THREE.Color().setRGB(value[0], value[1], value[2]);
  }
  return null;
}

function isAuxiliaryColorName(name: string): boolean {
  return /(rim|emissive|glow|spec|highlight|shadow|outline|fog|light)/i.test(name);
}

/** Extracts a representative base color from common shader color uniforms. */
function uniformColor(uniforms: Record<string, THREE.IUniform> | undefined): THREE.Color | null {
  if (!uniforms) return null;

  // Prefer explicit primary color uniform names when present.
  const primaryKeys = [
    'color',
    'uColor',
    'baseColor',
    'uBaseColor',
    'albedo',
    'uAlbedo',
    'tint',
    'uTint',
  ];
  for (const key of primaryKeys) {
    const color = colorFromUniformValue(uniforms[key]?.value);
    if (color) return color;
  }

  // Otherwise average named color/albedo/tint uniforms such as uColorA/uColorB,
  // skipping lighting accents like rim or emissive colors.
  const named: THREE.Color[] = [];
  const nonAuxiliary: THREE.Color[] = [];
  const allColors: THREE.Color[] = [];
  for (const [key, uniform] of Object.entries(uniforms)) {
    const color = colorFromUniformValue(uniform?.value);
    if (!color) continue;
    allColors.push(color);
    if (isAuxiliaryColorName(key)) continue;
    nonAuxiliary.push(color);
    if (/(color|colour|albedo|tint)/i.test(key)) named.push(color);
  }
  const candidates = named.length > 0 ? named : nonAuxiliary.length > 0 ? nonAuxiliary : allColors;
  if (candidates.length === 0) return null;
  const mixed = new THREE.Color(0, 0, 0);
  for (const color of candidates) {
    mixed.r += color.r;
    mixed.g += color.g;
    mixed.b += color.b;
  }
  mixed.r /= candidates.length;
  mixed.g /= candidates.length;
  mixed.b /= candidates.length;
  return mixed;
}

function uniformNumber(
  uniforms: Record<string, THREE.IUniform> | undefined,
  names: string[],
): number | undefined {
  if (!uniforms) return undefined;
  for (const name of names) {
    const value = uniforms[name]?.value as unknown;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return undefined;
}

function shaderPbrScalars(
  material: THREE.ShaderMaterial,
): { roughness: number; metalness: number; color: THREE.Color; normalMap: THREE.Texture | null } {
  const uniforms = material.uniforms as Record<string, THREE.IUniform> | undefined;
  const userData = material.userData as Record<string, unknown>;
  const roughness =
    uniformNumber(uniforms, ['roughness', 'uRoughness']) ??
    (typeof userData.roughness === 'number' ? userData.roughness : 0.5);
  const metalness =
    uniformNumber(uniforms, ['metalness', 'uMetalness']) ??
    (typeof userData.metalness === 'number' ? userData.metalness : 0);
  const color =
    uniformColor(uniforms) ??
    (userData.color !== undefined
      ? userData.color instanceof THREE.Color
        ? userData.color.clone()
        : new THREE.Color(userData.color as THREE.ColorRepresentation)
      : new THREE.Color(0.75, 0.75, 0.75));
  const uniformNormal = uniforms?.normalMap?.value ?? uniforms?.uNormalMap?.value;
  const normalMap =
    uniformNormal instanceof THREE.Texture
      ? uniformNormal
      : userData.normalMap instanceof THREE.Texture
        ? userData.normalMap
        : null;
  return {
    roughness: clamp01(roughness),
    metalness: clamp01(metalness),
    color,
    normalMap,
  };
}

function bakeShaderMaterial(
  material: THREE.ShaderMaterial,
  size: number,
  gpu: GpuBakeContext,
  context: BakeMaterialContext,
): { material: THREE.MeshStandardMaterial; textures: THREE.DataTexture[] } {
  const scalars = shaderPbrScalars(material);
  const albedoData = new Uint8Array(size * size * 4);
  const rendered =
    context.geometry && context.matrixWorld !== undefined
      ? gpu.bakeShader(material, context.geometry, context.matrixWorld, size)
      : context.geometry
        ? gpu.bakeShader(material, context.geometry, undefined, size)
        : null;

  const r = toByte(linearToSrgb(scalars.color.r));
  const g = toByte(linearToSrgb(scalars.color.g));
  const b = toByte(linearToSrgb(scalars.color.b));
  const renderedSomething = rendered ? rendered.some((value) => value !== 0) : false;
  if (rendered && renderedSomething) {
    // ShaderMaterial fragment output is linear; albedo DataTextures are sRGB encoded.
    for (let i = 0; i < rendered.length; i += 4) {
      const alpha = rendered[i + 3];
      if (alpha === 0) {
        // UV background/gaps: fill with the shader's base color so mipmaps do not bleed black.
        albedoData[i] = r;
        albedoData[i + 1] = g;
        albedoData[i + 2] = b;
        albedoData[i + 3] = material.transparent ? 0 : 255;
        continue;
      }
      albedoData[i] = toByte(linearToSrgb(rendered[i] / 255));
      albedoData[i + 1] = toByte(linearToSrgb(rendered[i + 1] / 255));
      albedoData[i + 2] = toByte(linearToSrgb(rendered[i + 2] / 255));
      albedoData[i + 3] = material.transparent ? alpha : 255;
    }
  } else {
    for (let i = 0; i < albedoData.length; i += 4) {
      albedoData[i] = r;
      albedoData[i + 1] = g;
      albedoData[i + 2] = b;
      albedoData[i + 3] = 255;
    }
  }

  const ormData = new Uint8Array(size * size * 4);
  const roughByte = toByte(scalars.roughness);
  const metalByte = toByte(scalars.metalness);
  for (let i = 0; i < ormData.length; i += 4) {
    ormData[i] = 255;
    ormData[i + 1] = roughByte;
    ormData[i + 2] = metalByte;
    ormData[i + 3] = 255;
  }

  const normalData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4;
      const sample = scalars.normalMap
        ? sampleTexture(scalars.normalMap, (x + 0.5) / size, (y + 0.5) / size)
        : null;
      normalData[offset] = sample ? toByte(sample[0]) : 128;
      normalData[offset + 1] = sample ? toByte(sample[1]) : 128;
      normalData[offset + 2] = sample ? toByte(sample[2]) : 255;
      normalData[offset + 3] = 255;
    }
  }

  return createBakedMaterial(material, albedoData, ormData, normalData, size);
}

function bakeMaterialInternal(
  material: THREE.Material,
  size: number,
  gpu: GpuBakeContext,
  context: BakeMaterialContext,
): { material: THREE.MeshStandardMaterial; textures: THREE.DataTexture[] } {
  if ((material as THREE.ShaderMaterial).isShaderMaterial) {
    return bakeShaderMaterial(material as THREE.ShaderMaterial, size, gpu, context);
  }
  return bakeStandardMaterial(material, size);
}

/**
 * Bakes one procedural or custom-shader material into a standard PBR
 * `MeshStandardMaterial` with albedo, roughness/metalness, and normal maps.
 */
export function bakeMaterial(
  material: THREE.Material,
  options: BakeTexturesOptions & BakeMaterialContext = {},
): THREE.MeshStandardMaterial {
  const size = resolveBakeSize(options);
  const gpu = new GpuBakeContext();
  try {
    const result = bakeMaterialInternal(material, size, gpu, {
      geometry: options.geometry,
      matrixWorld: options.matrixWorld,
    });
    result.material.userData.bakedTextures = result.textures;
    return result.material;
  } finally {
    gpu.dispose();
  }
}

export const bakeMaterialToStandard = bakeMaterial;

/**
 * Temporarily replaces every procedural / custom-shader material in a scene
 * root with baked `MeshStandardMaterial` instances ready for GLTFExporter.
 * Call `restore()` and `dispose()` when the export finishes.
 */
export function bakeSceneMaterials(
  root: THREE.Object3D,
  options: BakeTexturesOptions = {},
): BakedMaterials {
  const size = resolveBakeSize(options);
  const gpu = new GpuBakeContext();
  const cache = new Map<string, { material: THREE.MeshStandardMaterial; textures: THREE.DataTexture[] }>();
  const materials: THREE.MeshStandardMaterial[] = [];
  const textures: THREE.DataTexture[] = [];
  const mutations: Array<{ mesh: THREE.Mesh; original: THREE.Material | THREE.Material[] }> = [];
  let bakedCount = 0;

  root.updateMatrixWorld(true);
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const original = mesh.material;
    const bakeOne = (
      material: THREE.Material,
      slot: number,
    ): THREE.Material => {
      if (!needsTextureBake(material)) return material;
      const isShader = Boolean((material as THREE.ShaderMaterial).isShaderMaterial);
      const key = isShader ? `${mesh.uuid}:${slot}:${material.uuid}` : material.uuid;
      let baked = cache.get(key);
      if (!baked) {
        const result = bakeMaterialInternal(material, size, gpu, {
          geometry: mesh.geometry,
          matrixWorld: mesh.matrixWorld,
        });
        baked = result;
        cache.set(key, result);
        materials.push(result.material);
        textures.push(...result.textures);
      }
      bakedCount++;
      return baked.material;
    };

    if (Array.isArray(original)) {
      let changed = false;
      const next = original.map((material, index) => {
        const baked = bakeOne(material, index);
        if (baked !== material) changed = true;
        return baked;
      });
      if (changed) {
        mutations.push({ mesh, original });
        mesh.material = next;
      }
    } else {
      const baked = bakeOne(original, 0);
      if (baked !== original) {
        mutations.push({ mesh, original });
        mesh.material = baked;
      }
    }
  });

  const restore = (): void => {
    for (let i = mutations.length - 1; i >= 0; i--) {
      const { mesh, original } = mutations[i];
      mesh.material = original;
    }
    mutations.length = 0;
  };

  return {
    bakedCount,
    materials,
    textures,
    restore,
    dispose(): void {
      restore();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      materials.length = 0;
      textures.length = 0;
      gpu.dispose();
    },
  };
}

export const bakeTextures = bakeSceneMaterials;
