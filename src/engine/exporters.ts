import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { bakeSceneMaterials } from './bake';
import { generateModelCode } from './codegen';
import { bakeClips } from './physics';
import { bakeIKClips } from './rig';

export type ExportFormat = 'glb' | 'obj' | 'ts';
export type ExportEncoding = 'base64' | 'utf8';

export interface SceneExportOptions {
  /** Include only this named clip. Omit to export every clip. */
  clip?: string;
  /** Defaults to `model.<ext>`. */
  filename?: string;
  /** Bake procedural DataTexture and customShader materials into PBR maps before GLB export. */
  bakeTextures?: boolean;
  /** Baked texture resolution in pixels (default 512). */
  bakeSize?: number;
  /** Bake secondary physics simulation into keyframes (default true when physics bodies exist). */
  bakePhysics?: boolean;
}

export interface SceneExport {
  format: ExportFormat;
  encoding: ExportEncoding;
  data: string;
  bytes: number;
  filename: string;
  clipNames: string[];
}

export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = { glb: 'glb', obj: 'obj', ts: 'ts' };

export function isExportFormat(value: string): value is ExportFormat {
  return value === 'glb' || value === 'obj' || value === 'ts';
}

/** Picks the requested clip or every clip, with actionable errors for unknown names. */
export function selectClips(clips: THREE.AnimationClip[], clipName?: string): THREE.AnimationClip[] {
  if (!clipName) return clips;
  const selected = clips.find((clip) => clip.name === clipName);
  if (!selected) {
    const available = clips.map((clip) => clip.name).join(', ') || '(none)';
    throw new Error(`Unknown clip "${clipName}". Available clips: ${available}.`);
  }
  return [selected];
}

export function encodeBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Computes MikkTSpace tangent attributes for indexed normal-mapped meshes that
 * have position/normal/uv data. glTF materials with normal maps need explicit
 * tangents to avoid validator MESH_PRIMITIVE_GENERATED_TANGENT_SPACE warnings.
 */
function ensureExportTangents(root: THREE.Object3D): void {
  const seen = new Set<THREE.BufferGeometry>();
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const usesNormalMap = materials.some((material) =>
      Boolean((material as THREE.MeshStandardMaterial | undefined)?.normalMap),
    );
    if (!usesNormalMap) return;
    const geometry = mesh.geometry;
    if (seen.has(geometry) || geometry.getAttribute('tangent')) return;
    if (!geometry.index) return;
    if (
      !geometry.getAttribute('position') ||
      !geometry.getAttribute('normal') ||
      !geometry.getAttribute('uv')
    ) {
      return;
    }
    geometry.computeTangents();
    sanitizeTangents(geometry);
    seen.add(geometry);
  });
}

/**
 * Repairs zero-length and invalid-sign tangents that computeTangents() leaves
 * on degenerate or pole triangles, which glTF-Validator rejects.
 */
function sanitizeTangents(geometry: THREE.BufferGeometry): void {
  const tangent = geometry.getAttribute('tangent');
  if (!tangent) return;
  for (let i = 0; i < tangent.count; i++) {
    let tx = tangent.getX(i);
    let ty = tangent.getY(i);
    let tz = tangent.getZ(i);
    const tw = tangent.getW(i);
    const lengthSq = tx * tx + ty * ty + tz * tz;
    if (lengthSq >= 1e-6 && Math.abs(tw) === 1) continue;
    const length = Math.sqrt(lengthSq);
    if (length > 0) {
      tx /= length;
      ty /= length;
      tz /= length;
    } else {
      tx = 1;
      ty = 0;
      tz = 0;
    }
    tangent.setXYZW(i, tx, ty, tz, tw < 0 ? -1 : 1);
  }
  tangent.needsUpdate = true;
}

/** Binary glTF containing the visible asset hierarchy, skin, and selected clips. */
export async function buildGLB(
  root: THREE.Object3D,
  clips: THREE.AnimationClip[],
  options: Pick<SceneExportOptions, 'bakeTextures' | 'bakeSize' | 'bakePhysics'> = {},
): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  const ikClips = bakeIKClips(root, clips);
  const bakedClips = options.bakePhysics === false ? ikClips : bakeClips(root, ikClips);
  const baked = options.bakeTextures
    ? bakeSceneMaterials(root, {
        ...(options.bakeSize !== undefined ? { size: options.bakeSize } : {}),
      })
    : null;
  try {
    ensureExportTangents(root);
    const result = await exporter.parseAsync(root, {
      binary: true,
      animations: bakedClips,
      onlyVisible: true,
      trs: true,
    });
    if (!(result instanceof ArrayBuffer)) throw new Error('GLTFExporter did not return binary glTF data.');
    return result;
  } finally {
    baked?.restore();
    baked?.dispose();
  }
}

/** Wavefront OBJ text at the current (static) pose. OBJ carries no skeleton or animation. */
export function buildOBJ(root: THREE.Object3D): string {
  return new OBJExporter().parse(root);
}

/**
 * Exports the asset root in one of the supported formats. Binary GLB is
 * base64-encoded for JSON transport; OBJ and standalone TypeScript are UTF-8.
 */
export async function exportScene(
  root: THREE.Object3D,
  clips: THREE.AnimationClip[],
  format: ExportFormat,
  options: SceneExportOptions = {},
): Promise<SceneExport> {
  const filename = options.filename ?? `model.${EXPORT_EXTENSIONS[format]}`;
  const selected = selectClips(clips, options.clip);

  if (format === 'glb') {
    const binary = await buildGLB(root, selected, {
      ...(options.bakeTextures !== undefined ? { bakeTextures: options.bakeTextures } : {}),
      ...(options.bakeSize !== undefined ? { bakeSize: options.bakeSize } : {}),
      ...(options.bakePhysics !== undefined ? { bakePhysics: options.bakePhysics } : {}),
    });
    return {
      format,
      encoding: 'base64',
      data: encodeBase64(binary),
      bytes: binary.byteLength,
      filename,
      clipNames: selected.map((clip) => clip.name),
    };
  }

  if (format === 'obj') {
    const text = buildOBJ(root);
    return {
      format,
      encoding: 'utf8',
      data: text,
      bytes: new TextEncoder().encode(text).byteLength,
      filename,
      clipNames: [],
    };
  }

  const code = generateModelCode(root, selected);
  return {
    format: 'ts',
    encoding: 'utf8',
    data: code,
    bytes: new TextEncoder().encode(code).byteLength,
    filename,
    clipNames: selected.map((clip) => clip.name),
  };
}
