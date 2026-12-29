import * as THREE from 'three';
import { clone as cloneWithSkeleton } from 'three/addons/utils/SkeletonUtils.js';

export interface SceneSnapshot {
  root: THREE.Group;
  clips: THREE.AnimationClip[];
}

export interface HistoryEntry {
  code: string;
  sourceName: string;
  /** Studio source label at snapshot time (can differ after model imports). */
  sceneSource?: string;
  scene: SceneSnapshot;
}

function hasCompleteSkeleton(object: THREE.Object3D): boolean {
  const descendants = new Set<THREE.Object3D>();
  object.traverse((item) => descendants.add(item));
  let complete = true;
  object.traverse((item) => {
    const mesh = item as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton) return;
    if (mesh.skeleton.bones.some((bone) => !descendants.has(bone))) complete = false;
  });
  return complete;
}

function cloneMaterial(material: THREE.Material): THREE.Material {
  return material.clone();
}

/** Deep-clones an object subtree, cloning render resources when requested. */
export function cloneObjectSubtree(object: THREE.Object3D, cloneResources = true): THREE.Object3D {
  const cloned = hasCompleteSkeleton(object) ? cloneWithSkeleton(object) : object.clone(true);
  if (!cloneResources) return cloned;
  cloned.traverse((item) => {
    const mesh = item as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) mesh.geometry = mesh.geometry.clone();
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(cloneMaterial);
    else if (mesh.material) mesh.material = cloneMaterial(mesh.material);
  });
  return cloned;
}

function disposeScene(scene: SceneSnapshot): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  scene.root.traverse((item) => {
    const mesh = item as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) if (material) materials.add(material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}

/** Captures an immutable scene snapshot from the live asset root and clips. */
export function captureScene(root: THREE.Object3D, clips: THREE.AnimationClip[]): SceneSnapshot {
  const clonedRoot = cloneObjectSubtree(root, true) as THREE.Group;
  return {
    root: clonedRoot,
    clips: clips.map((clip) => clip.clone()),
  };
}

/** Clones a stored snapshot into a fresh scene suitable for restoring. */
export function cloneScene(scene: SceneSnapshot): SceneSnapshot {
  return captureScene(scene.root, scene.clips);
}

/** History stack of code + scene snapshots with undo/redo traversal. */
export class HistoryStack {
  private entries: HistoryEntry[] = [];
  private index = -1;
  private readonly limit: number;

  constructor(limit = 40) {
    this.limit = Math.max(2, limit);
  }

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index >= 0 && this.index < this.entries.length - 1;
  }

  get current(): HistoryEntry | null {
    return this.entries[this.index] ?? null;
  }

  reset(entry: HistoryEntry): void {
    this.clear();
    this.entries = [entry];
    this.index = 0;
  }

  push(entry: HistoryEntry): void {
    const removed = this.entries.splice(this.index + 1);
    for (const item of removed) disposeScene(item.scene);
    this.entries.push(entry);
    if (this.entries.length > this.limit) {
      const oldest = this.entries.shift();
      if (oldest) disposeScene(oldest.scene);
    }
    this.index = this.entries.length - 1;
  }

  undo(): HistoryEntry | null {
    if (!this.canUndo) return null;
    this.index--;
    return this.entries[this.index] ?? null;
  }

  redo(): HistoryEntry | null {
    if (!this.canRedo) return null;
    this.index++;
    return this.entries[this.index] ?? null;
  }

  clear(): void {
    for (const entry of this.entries) disposeScene(entry.scene);
    this.entries = [];
    this.index = -1;
  }
}
