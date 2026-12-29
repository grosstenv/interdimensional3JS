import * as THREE from 'three';

const ARRAY_NAMES = ['Float32Array', 'Uint16Array', 'Uint8Array', 'Uint32Array', 'Int16Array', 'Int8Array'] as const;
type ArrayName = (typeof ARRAY_NAMES)[number];

interface AttrData {
  name: string;
  kind: ArrayName;
  itemSize: number;
  normalized: boolean;
  data: string;
}

interface GeometryData {
  id: number;
  attributes: AttrData[];
  index: { kind: ArrayName; data: string } | null;
  groups: Array<[number, number, number]>;
}

interface MaterialData {
  id: number;
  name: string;
  color: string;
  roughness: number;
  metalness: number;
  emissive: string;
  emissiveIntensity: number;
  transparent: boolean;
  opacity: number;
  side: number;
  flatShading: boolean;
}

interface SkeletonData {
  id: number;
  boneIds: number[];
  inverses: number[][];
}

type LightData =
  | { kind: 'PointLight'; color: string; intensity: number; distance: number; decay: number }
  | { kind: 'DirectionalLight'; color: string; intensity: number }
  | { kind: 'AmbientLight'; color: string; intensity: number }
  | { kind: 'HemisphereLight'; sky: string; ground: string; intensity: number }
  | { kind: 'SpotLight'; color: string; intensity: number; distance: number; angle: number; penumbra: number; decay: number };

interface NodeData {
  id: number;
  object: THREE.Object3D;
  type: 'Group' | 'Bone' | 'Mesh' | 'SkinnedMesh' | 'Light';
  name: string;
  position: number[];
  quaternion: number[];
  scale: number[];
  children: number[];
  geometryId?: number;
  materialIds?: number[];
  skeletonId?: number;
  bindMatrix?: number[];
  bindMode?: string;
  light?: LightData;
}

function arrayName(array: ArrayBufferView): ArrayName {
  if (array instanceof Float32Array) return 'Float32Array';
  if (array instanceof Uint16Array) return 'Uint16Array';
  if (array instanceof Uint8Array) return 'Uint8Array';
  if (array instanceof Uint32Array) return 'Uint32Array';
  if (array instanceof Int16Array) return 'Int16Array';
  if (array instanceof Int8Array) return 'Int8Array';
  throw new Error(`Unsupported typed array for standalone code export: ${array.constructor.name}`);
}

function toBase64(view: ArrayBufferView): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function num(value: number): string {
  if (!Number.isFinite(value)) throw new Error('Cannot serialize a non-finite number.');
  const rounded = Number(value.toFixed(6));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function nums(values: ArrayLike<number>): string {
  return `[${Array.from(values, num).join(', ')}]`;
}

function str(value: string): string {
  return JSON.stringify(value);
}

/** Emits a long base64 literal as wrapped string concatenations. */
function dataLiteral(data: string, indent: string): string {
  const width = 240;
  if (data.length <= width) return str(data);
  const parts: string[] = [];
  for (let i = 0; i < data.length; i += width) parts.push(str(data.slice(i, i + width)));
  return parts.join(` +\n${indent}`);
}

function lightData(light: THREE.Light): LightData {
  if ((light as THREE.PointLight).isPointLight) {
    const item = light as THREE.PointLight;
    return { kind: 'PointLight', color: `0x${item.color.getHexString()}`, intensity: item.intensity, distance: item.distance, decay: item.decay };
  }
  if ((light as THREE.DirectionalLight).isDirectionalLight) {
    const item = light as THREE.DirectionalLight;
    return { kind: 'DirectionalLight', color: `0x${item.color.getHexString()}`, intensity: item.intensity };
  }
  if ((light as THREE.AmbientLight).isAmbientLight) {
    const item = light as THREE.AmbientLight;
    return { kind: 'AmbientLight', color: `0x${item.color.getHexString()}`, intensity: item.intensity };
  }
  if ((light as THREE.HemisphereLight).isHemisphereLight) {
    const item = light as THREE.HemisphereLight;
    return {
      kind: 'HemisphereLight',
      sky: `0x${item.color.getHexString()}`,
      ground: `0x${item.groundColor.getHexString()}`,
      intensity: item.intensity,
    };
  }
  const item = light as THREE.SpotLight;
  return {
    kind: 'SpotLight',
    color: `0x${item.color.getHexString()}`,
    intensity: item.intensity,
    distance: item.distance,
    angle: item.angle,
    penumbra: item.penumbra,
    decay: item.decay,
  };
}

/**
 * Serializes a scene graph and its clips into a self-contained TypeScript module
 * that rebuilds the exact hierarchy, baked geometry buffers, PBR materials,
 * skeletons, skin bindings, lights, and keyframe tracks using only `three`.
 */
export function generateModelCode(root: THREE.Object3D, clips: THREE.AnimationClip[]): string {
  const objects: THREE.Object3D[] = [];
  const collect = (object: THREE.Object3D): void => {
    objects.push(object);
    object.children.forEach(collect);
  };
  collect(root);

  const idByObject = new Map<THREE.Object3D, number>();
  objects.forEach((object, index) => idByObject.set(object, index));

  const geometryByObject = new Map<THREE.BufferGeometry, number>();
  const materialByObject = new Map<THREE.Material, number>();
  const skeletonByObject = new Map<THREE.Skeleton, number>();
  const geometries: GeometryData[] = [];
  const materials: MaterialData[] = [];
  const skeletons: SkeletonData[] = [];
  const nodes: NodeData[] = [];

  const registerGeometry = (source: THREE.BufferGeometry): number => {
    const existing = geometryByObject.get(source);
    if (existing !== undefined) return existing;
    const id = geometries.length;
    geometryByObject.set(source, id);
    const attributes: AttrData[] = [];
    for (const [name, raw] of Object.entries(source.attributes)) {
      if (!(raw as THREE.BufferAttribute).isBufferAttribute) {
        throw new Error(`Unsupported interleaved geometry attribute "${name}" in standalone code export.`);
      }
      const attribute = raw as THREE.BufferAttribute;
      const kind = arrayName(attribute.array);
      attributes.push({
        name,
        kind,
        itemSize: attribute.itemSize,
        normalized: attribute.normalized,
        data: toBase64(attribute.array),
      });
    }
    const index = source.index
      ? { kind: arrayName(source.index.array), data: toBase64(source.index.array) }
      : null;
    const groups = source.groups.map((group) => [group.start, group.count, group.materialIndex ?? 0] as [number, number, number]);
    geometries.push({ id, attributes, index, groups });
    return id;
  };

  const registerMaterial = (material: THREE.Material): number => {
    const existing = materialByObject.get(material);
    if (existing !== undefined) return existing;
    const standard = material as THREE.MeshStandardMaterial;
    if (!standard.isMeshStandardMaterial) {
      throw new Error(`Standalone code export supports MeshStandardMaterial; "${material.name || material.type}" is ${material.type}.`);
    }
    const id = materials.length;
    materialByObject.set(material, id);
    materials.push({
      id,
      name: material.name,
      color: `0x${standard.color.getHexString()}`,
      roughness: standard.roughness,
      metalness: standard.metalness,
      emissive: `0x${standard.emissive.getHexString()}`,
      emissiveIntensity: standard.emissiveIntensity,
      transparent: standard.transparent,
      opacity: standard.opacity,
      side: standard.side,
      flatShading: standard.flatShading,
    });
    return id;
  };

  for (const object of objects) {
    const id = idByObject.get(object)!;
    const skinned = object as THREE.SkinnedMesh;
    const mesh = object as THREE.Mesh;
    const light = object as THREE.Light;
    const bone = object as THREE.Bone;
    let type: NodeData['type'] = 'Group';
    if (skinned.isSkinnedMesh) type = 'SkinnedMesh';
    else if (mesh.isMesh) type = 'Mesh';
    else if (bone.isBone) type = 'Bone';
    else if (light.isLight) type = 'Light';

    const node: NodeData = {
      id,
      object,
      type,
      name: object.name,
      position: object.position.toArray(),
      quaternion: object.quaternion.toArray(),
      scale: object.scale.toArray(),
      children: object.children.map((child) => idByObject.get(child)!),
    };

    if (type === 'Mesh' || type === 'SkinnedMesh') {
      node.geometryId = registerGeometry(mesh.geometry);
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      node.materialIds = list.map(registerMaterial);
    }
    if (type === 'SkinnedMesh') {
      const skeleton = skinned.skeleton;
      let skeletonId = skeletonByObject.get(skeleton);
      if (skeletonId === undefined) {
        skeletonId = skeletons.length;
        skeletonByObject.set(skeleton, skeletonId);
        const boneIds = skeleton.bones.map((item) => {
          const boneId = idByObject.get(item);
          if (boneId === undefined) throw new Error(`Cannot export standalone code: bone "${item.name}" is outside the model root.`);
          return boneId;
        });
        skeletons.push({ id: skeletonId, boneIds, inverses: skeleton.boneInverses.map((matrix) => matrix.toArray()) });
      }
      node.skeletonId = skeletonId;
      node.bindMatrix = skinned.bindMatrix.toArray();
      node.bindMode = skinned.bindMode;
    }
    if (type === 'Light') node.light = lightData(light);
    nodes.push(node);
  }

  const lines: string[] = [];
  lines.push(`import * as THREE from 'three';`);
  lines.push('');
  lines.push('// Generated by interdimensional3JS Studio. Standalone Three.js model — no studio runtime required.');
  lines.push(`// ${nodes.length} nodes · ${geometries.length} geometries · ${materials.length} materials · ${skeletons.length} skeletons · ${clips.length} clips`);
  lines.push('// Usage: import { createModel } from "./model"; const { model, clips } = createModel(); scene.add(model);');
  lines.push('');
  lines.push('const ARRAYS: Record<string, any> = { Float32Array, Uint16Array, Uint8Array, Uint32Array, Int16Array, Int8Array };');
  lines.push('');
  lines.push('function attr(data: string, kind: string, itemSize: number, normalized = false): THREE.BufferAttribute {');
  lines.push('  const binary = atob(data);');
  lines.push('  const bytes = new Uint8Array(binary.length);');
  lines.push('  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);');
  lines.push('  return new THREE.BufferAttribute(new ARRAYS[kind](bytes.buffer), itemSize, normalized);');
  lines.push('}');
  lines.push('');
  lines.push('export interface GeneratedModel {');
  lines.push('  model: THREE.Object3D;');
  lines.push('  clips: THREE.AnimationClip[];');
  lines.push('}');
  lines.push('');
  lines.push('export function createModel(): GeneratedModel {');

  // Materials
  for (const material of materials) {
    lines.push(`  const m${material.id} = new THREE.MeshStandardMaterial({`);
    lines.push(`    name: ${str(material.name)}, color: ${material.color}, roughness: ${num(material.roughness)}, metalness: ${num(material.metalness)},`);
    lines.push(`    emissive: ${material.emissive}, emissiveIntensity: ${num(material.emissiveIntensity)}, transparent: ${material.transparent}, opacity: ${num(material.opacity)},`);
    lines.push(`    side: ${material.side}, flatShading: ${material.flatShading},`);
    lines.push('  });');
  }
  if (materials.length > 0) lines.push('');

  // Geometries
  for (const geometry of geometries) {
    lines.push(`  const g${geometry.id} = new THREE.BufferGeometry();`);
    for (const attribute of geometry.attributes) {
      const normalized = attribute.normalized ? ', true' : '';
      lines.push(`  g${geometry.id}.setAttribute(${str(attribute.name)}, attr(${dataLiteral(attribute.data, '    ')}, ${str(attribute.kind)}, ${attribute.itemSize}${normalized}));`);
    }
    if (geometry.index) {
      lines.push(`  g${geometry.id}.setIndex(attr(${dataLiteral(geometry.index.data, '    ')}, ${str(geometry.index.kind)}, 1));`);
    }
    for (const [start, count, materialIndex] of geometry.groups) {
      lines.push(`  g${geometry.id}.addGroup(${start}, ${count}, ${materialIndex});`);
    }
  }
  if (geometries.length > 0) lines.push('');

  // Nodes
  const nodeId = (id: number): string => `n${id}`;
  for (const node of nodes) {
    if (node.type === 'Bone') {
      lines.push(`  const ${nodeId(node.id)} = new THREE.Bone();`);
    } else if (node.type === 'Group') {
      lines.push(`  const ${nodeId(node.id)} = new THREE.Group();`);
    } else if (node.type === 'Mesh') {
      lines.push(`  const ${nodeId(node.id)} = new THREE.Mesh(g${node.geometryId}, ${node.materialIds!.length > 1 ? `[${node.materialIds!.map((id) => `m${id}`).join(', ')}]` : `m${node.materialIds![0]}`});`);
    } else if (node.type === 'SkinnedMesh') {
      lines.push(`  const ${nodeId(node.id)} = new THREE.SkinnedMesh(g${node.geometryId}, ${node.materialIds!.length > 1 ? `[${node.materialIds!.map((id) => `m${id}`).join(', ')}]` : `m${node.materialIds![0]}`});`);
    } else if (node.type === 'Light' && node.light) {
      const light = node.light;
      if (light.kind === 'PointLight') lines.push(`  const ${nodeId(node.id)} = new THREE.PointLight(${light.color}, ${num(light.intensity)}, ${num(light.distance)}, ${num(light.decay)});`);
      else if (light.kind === 'DirectionalLight') lines.push(`  const ${nodeId(node.id)} = new THREE.DirectionalLight(${light.color}, ${num(light.intensity)});`);
      else if (light.kind === 'AmbientLight') lines.push(`  const ${nodeId(node.id)} = new THREE.AmbientLight(${light.color}, ${num(light.intensity)});`);
      else if (light.kind === 'HemisphereLight') lines.push(`  const ${nodeId(node.id)} = new THREE.HemisphereLight(${light.sky}, ${light.ground}, ${num(light.intensity)});`);
      else lines.push(`  const ${nodeId(node.id)} = new THREE.SpotLight(${light.color}, ${num(light.intensity)}, ${num(light.distance)}, ${num(light.angle)}, ${num(light.penumbra)}, ${num(light.decay)});`);
      if (light.kind === 'DirectionalLight' || light.kind === 'SpotLight') {
        lines.push(`  ${nodeId(node.id)}.target.position.set(0, 0, 0);`);
      }
    }
    lines.push(`  ${nodeId(node.id)}.name = ${str(node.name)};`);
    lines.push(`  ${nodeId(node.id)}.position.fromArray(${nums(node.position)});`);
    lines.push(`  ${nodeId(node.id)}.quaternion.fromArray(${nums(node.quaternion)});`);
    lines.push(`  ${nodeId(node.id)}.scale.fromArray(${nums(node.scale)});`);
    if (node.type === 'Mesh' || node.type === 'SkinnedMesh') {
      const mesh = node.object as THREE.Mesh;
      lines.push(`  ${nodeId(node.id)}.castShadow = ${mesh.castShadow};`);
      lines.push(`  ${nodeId(node.id)}.receiveShadow = ${mesh.receiveShadow};`);
      if (node.type === 'SkinnedMesh') lines.push(`  ${nodeId(node.id)}.frustumCulled = ${(mesh as THREE.SkinnedMesh).frustumCulled};`);
    }
    if (!node.object.visible) lines.push(`  ${nodeId(node.id)}.visible = false;`);
  }
  if (nodes.length > 0) lines.push('');

  // Hierarchy
  for (const node of nodes) {
    for (const childId of node.children) lines.push(`  ${nodeId(node.id)}.add(${nodeId(childId)});`);
  }
  if (nodes.some((node) => node.children.length > 0)) lines.push('');

  // Skeletons and bindings
  for (const skeleton of skeletons) {
    lines.push(`  const s${skeleton.id} = new THREE.Skeleton([${skeleton.boneIds.map(nodeId).join(', ')}], [`);
    skeleton.inverses.forEach((matrix, index) => lines.push(`    new THREE.Matrix4().fromArray(${nums(matrix)})${index < skeleton.inverses.length - 1 ? ',' : ''}`));
    lines.push('  ]);');
  }
  for (const node of nodes) {
    if (node.type !== 'SkinnedMesh' || node.skeletonId === undefined || !node.bindMatrix) continue;
    const target = nodeId(node.id);
    lines.push(`  (${target} as THREE.SkinnedMesh).bindMode = ${str(node.bindMode ?? 'attached')};`);
    lines.push(`  (${target} as THREE.SkinnedMesh).bind(s${node.skeletonId}, new THREE.Matrix4().fromArray(${nums(node.bindMatrix)}));`);
  }
  if (skeletons.length > 0) lines.push('');

  // Animation clips
  lines.push('  const clips: THREE.AnimationClip[] = [];');
  for (const clip of clips) {
    lines.push(`  clips.push(new THREE.AnimationClip(${str(clip.name)}, ${num(clip.duration)}, [`);
    for (const track of clip.tracks) {
      let kind = 'THREE.KeyframeTrack';
      if (track instanceof THREE.QuaternionKeyframeTrack) kind = 'THREE.QuaternionKeyframeTrack';
      else if (track instanceof THREE.VectorKeyframeTrack) kind = 'THREE.VectorKeyframeTrack';
      else if (track instanceof THREE.NumberKeyframeTrack) kind = 'THREE.NumberKeyframeTrack';
      lines.push(`    new ${kind}(${str(track.name)}, ${nums(track.times)}, ${nums(track.values)}, ${track.getInterpolation()}),`);
    }
    lines.push('  ]));');
    if (Object.keys(clip.userData ?? {}).length > 0) {
      lines.push(`  clips[clips.length - 1].userData = ${JSON.stringify(clip.userData)};`);
    }
  }
  lines.push('');
  lines.push('  return { model: n0, clips };');
  lines.push('}');
  lines.push('');
  lines.push('export default createModel;');
  lines.push('');
  return lines.join('\n');
}
