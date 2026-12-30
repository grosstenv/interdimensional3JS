import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type CameraView = 'perspective' | 'front' | 'side' | 'top';
export type TransformMode = 'translate' | 'rotate' | 'scale';

export interface CaptureOptions {
  /** Mesh, group, or bone name to frame instead of the whole asset. */
  focus?: string;
  /** Framing multiplier; values above 1 move closer, below 1 farther out. Default 1. */
  zoom?: number;
}

const VIEW_DIRECTIONS: Record<CameraView, THREE.Vector3> = {
  perspective: new THREE.Vector3(0.85, 0.55, 1.3).normalize(),
  front: new THREE.Vector3(0, 0, 1),
  side: new THREE.Vector3(1, 0, 0),
  top: new THREE.Vector3(0, 1, 0),
};

const BACKGROUND = 0x14171d;
const ACCENT = 0x5aa9ff;
const GRID_DIVISIONS = 24;
const SHADOW_SIZES: Record<'low' | 'medium' | 'high', number> = {
  low: 512,
  medium: 1024,
  high: 2048,
};

/** Blender-style WebGL viewport: preview lighting, orbit camera, pick, gizmos, helpers, captures. */
export class Viewport {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 500);
  readonly renderer: THREE.WebGLRenderer;
  readonly orbit: OrbitControls;
  readonly transform: TransformControls;
  onPick?: (object: THREE.Object3D | null) => void;
  onTransform?: (object: THREE.Object3D) => void;
  onTransformEnd?: (object: THREE.Object3D) => void;
  onFrame?: (delta: number) => void;

  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly gizmo: THREE.Object3D;
  private readonly helpers = new THREE.Group();
  private readonly grid: THREE.GridHelper;
  private readonly axes: THREE.AxesHelper;
  private readonly ground: THREE.Mesh;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly selectionBox: THREE.BoxHelper;
  private readonly resizeObserver: ResizeObserver;
  private lastFrameTime = performance.now();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly environment: THREE.Texture;
  private assetRoot: THREE.Object3D | null = null;
  private skeletonHelpers: THREE.SkeletonHelper[] = [];
  private ikMarkers: Array<{ target: THREE.Object3D; marker: THREE.Object3D }> = [];
  private selected: THREE.Object3D | null = null;
  private wireframe = false;
  private showSkeleton = true;
  private showGrid = true;
  private showAxes = false;
  private shadowQuality: 'low' | 'medium' | 'high' = 'high';
  private pointerDown: { x: number; y: number; button: number } | null = null;
  private transformStart: { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 } | null = null;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene.background = new THREE.Color(BACKGROUND);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.canvas = this.renderer.domElement;
    this.canvas.classList.add('viewport-canvas');
    container.appendChild(this.canvas);

    // Image-based lighting for believable PBR reflections.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = 0.72;

    // Preview-only studio rig (never part of the exportable asset root).
    const hemi = new THREE.HemisphereLight(0xd7e6ff, 0x1a1d24, 0.45);
    this.scene.add(hemi);
    this.keyLight = new THREE.DirectionalLight(0xfff3e2, 2.6);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.radius = 3;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.035;
    this.scene.add(this.keyLight, this.keyLight.target);
    this.fillLight = new THREE.DirectionalLight(0x9cc4ff, 0.9);
    this.rimLight = new THREE.DirectionalLight(0xffd6b0, 1.35);
    this.scene.add(this.fillLight, this.rimLight);

    this.helpers.name = 'ViewportHelpers';
    this.scene.add(this.helpers);

    this.grid = new THREE.GridHelper(24, GRID_DIVISIONS, 0x3d4758, 0x232a35);
    const gridMaterial = this.grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.6;
    gridMaterial.depthWrite = false;
    this.grid.position.y = 0.001;
    this.scene.add(this.grid);

    this.axes = new THREE.AxesHelper(1.6);
    this.axes.renderOrder = 10;
    this.axes.visible = this.showAxes;
    const axesMaterial = this.axes.material as THREE.LineBasicMaterial;
    axesMaterial.transparent = true;
    axesMaterial.opacity = 0.85;
    axesMaterial.depthTest = false;
    this.helpers.add(this.axes);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.32 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.002;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.selectionBox = new THREE.BoxHelper(new THREE.Object3D(), ACCENT);
    this.selectionBox.material.depthTest = false;
    this.selectionBox.material.transparent = true;
    this.selectionBox.material.opacity = 0.85;
    this.selectionBox.renderOrder = 20;
    this.selectionBox.visible = false;
    this.helpers.add(this.selectionBox);

    this.camera.position.set(5.2, 3.4, 7.2);
    this.orbit = new OrbitControls(this.camera, this.canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.09;
    this.orbit.screenSpacePanning = true;
    this.orbit.minDistance = 0.25;
    this.orbit.maxDistance = 80;
    this.orbit.target.set(0, 1.4, 0);
    this.orbit.update();

    this.transform = new TransformControls(this.camera, this.canvas);
    this.transform.setSize(0.82);
    this.gizmo = this.transform.getHelper();
    this.gizmo.visible = false;
    this.scene.add(this.gizmo);
    this.transform.addEventListener('dragging-changed', (event) => {
      const dragging = (event as unknown as { value: boolean }).value;
      this.orbit.enabled = !dragging;
      const target = this.transform.object;
      if (dragging) {
        this.transformStart = target
          ? {
              position: target.position.clone(),
              quaternion: target.quaternion.clone(),
              scale: target.scale.clone(),
            }
          : null;
      } else {
        const start = this.transformStart;
        this.transformStart = null;
        if (start && target && this.selected) {
          const changed =
            !start.position.equals(target.position) ||
            !start.quaternion.equals(target.quaternion) ||
            !start.scale.equals(target.scale);
          if (changed) this.onTransformEnd?.(this.selected);
        }
      }
    });
    this.transform.addEventListener('objectChange', () => {
      if (!this.selected) return;
      if (this.selectionBox.visible) this.selectionBox.update();
      this.onTransform?.(this.selected);
    });

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.frameAll();
    this.applyTheme();
    this.renderer.setAnimationLoop(this.tick);
  }

  setAsset(root: THREE.Object3D, frame = true): void {
    if (this.assetRoot && this.assetRoot !== root) this.scene.remove(this.assetRoot);
    this.assetRoot = root;
    if (root.parent !== this.scene) this.scene.add(root);
    if (this.selected && !this.isDescendant(this.selected)) this.setSelected(null);
    this.rebuildHelpers();
    this.applyWireframe();
    if (frame) this.frameAll();
  }

  refresh(): void {
    this.rebuildHelpers();
    this.applyWireframe();
    if (this.selected) this.setSelected(this.selected);
  }

  setSelected(object: THREE.Object3D | null): void {
    this.selected = object;
    this.transform.detach();
    this.selectionBox.visible = false;
    if (!object || !this.assetRoot || !this.isDescendant(object)) return;

    const skinned = Boolean((object as THREE.SkinnedMesh).isSkinnedMesh);
    const bone = Boolean((object as THREE.Bone).isBone);
    const target = this.resolveTransformTarget(object);
    if (target) {
      this.transform.attach(target);
      this.transform.setSpace(this.transform.mode === 'rotate' ? 'local' : 'world');
    }
    if (!skinned && !bone) {
      const bounds = new THREE.Box3().setFromObject(object);
      if (!bounds.isEmpty()) {
        this.selectionBox.setFromObject(object);
        this.selectionBox.visible = true;
      }
    }
  }

  /**
   * Picks the node TransformControls should drive. Skinned meshes pose through
   * their skeleton, so redirect them to their dominant driving bone (or the
   * owning group when no usable bone is found). Static objects attach directly.
   */
  private resolveTransformTarget(object: THREE.Object3D): THREE.Object3D | null {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return object;

    const drivingBone = this.findDrivingBone(mesh);
    if (drivingBone && this.isDescendant(drivingBone)) return drivingBone;
    if (mesh.parent && this.isDescendant(mesh.parent)) return mesh.parent;
    return this.assetRoot && this.isDescendant(this.assetRoot) ? this.assetRoot : null;
  }

  private findDrivingBone(mesh: THREE.SkinnedMesh): THREE.Bone | null {
    const bones = mesh.skeleton?.bones ?? [];
    if (bones.length === 0) return null;
    if (bones.length === 1) return bones[0] as THREE.Bone;

    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    if (!skinIndex || !skinWeight) return bones[0] as THREE.Bone;

    const totals = new Float64Array(bones.length);
    const count = Math.min(skinIndex.count, skinWeight.count);
    for (let i = 0; i < count; i++) {
      for (let slot = 0; slot < 4; slot++) {
        const index = skinIndex.getComponent(i, slot);
        const weight = skinWeight.getComponent(i, slot);
        if (index < totals.length && weight > 0) totals[index] += weight;
      }
    }
    let bestIndex = -1;
    let bestWeight = 0;
    for (let i = 0; i < totals.length; i++) {
      if (totals[i] > bestWeight) {
        bestWeight = totals[i];
        bestIndex = i;
      }
    }
    return (bestIndex >= 0 ? bones[bestIndex] : bones[0]) as THREE.Bone;
  }

  setMode(mode: TransformMode): void {
    this.transform.setMode(mode);
    this.transform.setSpace(mode === 'rotate' ? 'local' : 'world');
  }

  getMode(): TransformMode {
    return this.transform.mode as TransformMode;
  }

  setWireframe(enabled: boolean): void {
    this.wireframe = enabled;
    this.applyWireframe();
  }

  getWireframe(): boolean {
    return this.wireframe;
  }

  setShowSkeleton(enabled: boolean): void {
    this.showSkeleton = enabled;
    for (const helper of this.skeletonHelpers) helper.visible = enabled;
  }

  isSkeletonVisible(): boolean {
    return this.showSkeleton;
  }

  setGridVisible(enabled: boolean): void {
    this.showGrid = enabled;
    this.grid.visible = enabled;
  }

  isGridVisible(): boolean {
    return this.showGrid;
  }

  setAxesVisible(enabled: boolean): void {
    this.showAxes = enabled;
    this.axes.visible = enabled;
  }

  isAxesVisible(): boolean {
    return this.showAxes;
  }

  setFov(degrees: number): void {
    const value = THREE.MathUtils.clamp(Number.isFinite(degrees) ? degrees : 38, 20, 80);
    this.camera.fov = value;
    this.camera.updateProjectionMatrix();
  }

  getFov(): number {
    return this.camera.fov;
  }

  setShadowQuality(quality: 'low' | 'medium' | 'high'): void {
    const size = SHADOW_SIZES[quality];
    this.shadowQuality = quality;
    this.keyLight.shadow.mapSize.set(size, size);
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  getShadowQuality(): 'low' | 'medium' | 'high' {
    return this.shadowQuality;
  }

  /** Re-reads theme colors from CSS custom properties for canvas/grid contrast. */
  applyTheme(): void {
    const rootStyle = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string): string => rootStyle.getPropertyValue(name).trim() || fallback;
    this.scene.background = new THREE.Color(read('--viewport-bg', `#${BACKGROUND.toString(16)}`));
    const major = new THREE.Color(read('--viewport-grid-major', '#3d4758'));
    const minor = new THREE.Color(read('--viewport-grid-minor', '#232a35'));
    const color = this.grid.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (color) {
      const center = GRID_DIVISIONS / 2;
      for (let i = 0; i <= GRID_DIVISIONS; i++) {
        const shade = i === center ? major : minor;
        for (let vertex = 0; vertex < 4; vertex++) {
          color.setXYZ(i * 4 + vertex, shade.r, shade.g, shade.b);
        }
      }
      color.needsUpdate = true;
    }
    const gridMaterial = this.grid.material as THREE.Material;
    gridMaterial.opacity = Number(read('--viewport-grid-opacity', '0.6')) || 0.6;
    const groundMaterial = this.ground.material as THREE.ShadowMaterial;
    groundMaterial.opacity = Number(read('--viewport-shadow-opacity', '0.32')) || 0.32;
    const axesMaterial = this.axes.material as THREE.LineBasicMaterial;
    axesMaterial.opacity = Number(read('--viewport-axes-opacity', '0.85')) || 0.85;
    this.grid.visible = this.showGrid;
    this.axes.visible = this.showAxes;
  }

  /** Snaps to a named view and frames the asset. */
  setView(view: CameraView): void {
    this.camera.up.set(0, view === 'top' ? 0 : 1, view === 'top' ? -1 : 0);
    this.frameAll(VIEW_DIRECTIONS[view]);
  }

  /** Frames the whole asset from the current view direction (or an explicit one). */
  frameAll(direction?: THREE.Vector3, zoom = 1): void {
    const bounds = this.assetRoot ? new THREE.Box3().setFromObject(this.assetRoot) : new THREE.Box3();
    if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-1.2, 0, -0.8), new THREE.Vector3(1.2, 2.6, 0.8));
    this.updatePreviewLights(bounds);
    this.fitBounds(bounds, direction, zoom);
  }

  /** Frames one object or group without changing the studio lights. */
  frameObject(object: THREE.Object3D): void {
    const bounds = new THREE.Box3().setFromObject(object);
    if (bounds.isEmpty()) {
      this.frameAll();
      return;
    }
    this.fitBounds(bounds);
  }

  private fitBounds(bounds: THREE.Box3, direction?: THREE.Vector3, zoom = 1): void {
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(sphere.radius, 0.05);
    const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    const dir = (direction ?? this.camera.position.clone().sub(this.orbit.target)).clone();
    if (dir.lengthSq() < 1e-6) dir.copy(VIEW_DIRECTIONS.perspective);
    dir.normalize();

    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const distance = Math.max(
      ((radius / Math.sin(Math.min(vFov, hFov) / 2)) * 1.12) / safeZoom,
      0.05,
    );
    this.orbit.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, distance);
    this.camera.near = Math.max(0.005, distance / 100);
    this.camera.far = distance * 25 + 50;
    this.camera.updateProjectionMatrix();
    this.orbit.minDistance = Math.max(0.005, Math.min(radius * 0.25, distance * 0.1));
    this.orbit.maxDistance = Math.max(12, radius * 12, distance * 4);
    this.orbit.update();
  }

  /** Resolves a named mesh/group/bone to a world-space bounding box. */
  private resolveFocusBounds(name: string): THREE.Box3 {
    const target = this.assetRoot?.getObjectByName(name) ?? this.scene.getObjectByName(name);
    if (!target) throw new Error(`No object named "${name}" in the scene.`);
    this.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(target);
    if (!bounds.isEmpty()) return bounds;

    // Bones and empty groups have no geometry, so frame their world point.
    const center = new THREE.Vector3();
    target.getWorldPosition(center);
    const assetBounds = this.assetRoot ? new THREE.Box3().setFromObject(this.assetRoot) : new THREE.Box3();
    const assetRadius = assetBounds.isEmpty()
      ? 1
      : assetBounds.getBoundingSphere(new THREE.Sphere()).radius;
    const radius = Math.max(assetRadius * 0.08, 0.05);
    bounds.setFromCenterAndSize(
      center,
      new THREE.Vector3(radius * 2, radius * 2, radius * 2),
    );
    return bounds;
  }

  /**
   * Renders named views off-screen-sized (same WebGL context). Helpers are hidden
   * when `clean` so vision agents see only the asset on the studio backdrop.
   * Restores the interactive camera, helpers, and canvas size before returning.
   */
  capture(
    views: CameraView[],
    width: number,
    height: number,
    clean = true,
    options: CaptureOptions = {},
  ): Record<string, string> {
    const w = Math.max(64, Math.min(4096, Math.round(width)));
    const h = Math.max(64, Math.min(4096, Math.round(height)));
    const zoom = options.zoom ?? 1;
    if (!Number.isFinite(zoom) || zoom <= 0) {
      throw new Error('shot zoom must be a positive number.');
    }
    const focusBounds = options.focus !== undefined
      ? this.resolveFocusBounds(options.focus)
      : null;
    const saved = {
      position: this.camera.position.clone(),
      quaternion: this.camera.quaternion.clone(),
      up: this.camera.up.clone(),
      target: this.orbit.target.clone(),
      near: this.camera.near,
      far: this.camera.far,
      minDistance: this.orbit.minDistance,
      maxDistance: this.orbit.maxDistance,
      skeleton: this.showSkeleton,
      grid: this.grid.visible,
      ground: this.ground.visible,
      helpers: this.helpers.visible,
      gizmo: this.gizmo.visible,
    };

    if (clean) {
      this.grid.visible = false;
      this.ground.visible = false;
      this.helpers.visible = false;
      this.gizmo.visible = false;
    }

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const images: Record<string, string> = {};
    for (const view of views) {
      this.camera.up.set(0, view === 'top' ? 0 : 1, view === 'top' ? -1 : 0);
      if (focusBounds) {
        this.fitBounds(focusBounds, VIEW_DIRECTIONS[view], zoom);
      } else {
        this.frameAll(VIEW_DIRECTIONS[view], zoom);
      }
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      images[view] = this.canvas.toDataURL('image/png');
    }

    this.camera.position.copy(saved.position);
    this.camera.quaternion.copy(saved.quaternion);
    this.camera.up.copy(saved.up);
    this.orbit.target.copy(saved.target);
    this.camera.near = saved.near;
    this.camera.far = saved.far;
    this.orbit.minDistance = saved.minDistance;
    this.orbit.maxDistance = saved.maxDistance;
    this.grid.visible = saved.grid;
    this.ground.visible = saved.ground;
    this.helpers.visible = saved.helpers;
    this.gizmo.visible = saved.gizmo;
    this.showSkeleton = saved.skeleton;
    for (const helper of this.skeletonHelpers) helper.visible = saved.skeleton;
    this.resize();
    this.orbit.update();
    this.renderer.render(this.scene, this.camera);
    return images;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.renderer.setAnimationLoop(null);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.clearSkeletonHelpers();
    this.clearIKMarkers();
    if (this.assetRoot) this.scene.remove(this.assetRoot);
    this.assetRoot = null;
    this.orbit.dispose();
    this.transform.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  private isDescendant(object: THREE.Object3D): boolean {
    let current: THREE.Object3D | null = object;
    while (current) {
      if (current === this.assetRoot) return true;
      current = current.parent;
    }
    return false;
  }

  private clearSkeletonHelpers(): void {
    for (const helper of this.skeletonHelpers) {
      this.helpers.remove(helper);
      helper.geometry.dispose();
      (helper.material as THREE.Material).dispose();
    }
    this.skeletonHelpers = [];
  }

  private clearIKMarkers(): void {
    for (const { marker } of this.ikMarkers) {
      this.helpers.remove(marker);
      marker.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => material.dispose());
        }
        const line = child as THREE.Line;
        if (line.isLine) {
          line.geometry.dispose();
          (line.material as THREE.Material).dispose();
        }
      });
    }
    this.ikMarkers = [];
  }

  private rebuildHelpers(): void {
    this.clearSkeletonHelpers();
    this.clearIKMarkers();
    if (!this.assetRoot) return;
    const rootBones: THREE.Bone[] = [];
    this.assetRoot.traverse((object) => {
      const bone = object as THREE.Bone;
      if (bone.isBone && !(bone.parent as THREE.Bone | null)?.isBone) rootBones.push(bone);
      if (object.userData.ikTarget) this.addIKMarker(object);
    });
    for (const bone of rootBones) {
      const helper = new THREE.SkeletonHelper(bone);
      helper.setColors(new THREE.Color(0xffb45e), new THREE.Color(0x5aa9ff));
      helper.renderOrder = 15;
      helper.visible = this.showSkeleton;
      this.skeletonHelpers.push(helper);
      this.helpers.add(helper);
    }
    this.updateIKMarkers();
  }

  private addIKMarker(target: THREE.Object3D): void {
    const marker = new THREE.Group();
    marker.name = `IKMarker_${target.name}`;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.022, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x5aa9ff, depthTest: false, transparent: true, opacity: 0.95 }),
    );
    ring.renderOrder = 25;
    const axes = new THREE.AxesHelper(0.28);
    axes.renderOrder = 25;
    const axesMaterials = Array.isArray(axes.material) ? axes.material : [axes.material];
    axesMaterials.forEach((material) => {
      material.depthTest = false;
      material.transparent = true;
      material.opacity = 0.9;
    });
    marker.add(ring, axes);
    this.helpers.add(marker);
    this.ikMarkers.push({ target, marker });
  }

  private updateIKMarkers(): void {
    for (const { target, marker } of this.ikMarkers) {
      target.getWorldPosition(marker.position);
      target.getWorldQuaternion(marker.quaternion);
    }
  }

  private applyWireframe(): void {
    this.assetRoot?.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (material && 'wireframe' in material) {
          (material as THREE.MeshStandardMaterial).wireframe = this.wireframe;
        }
      }
    });
  }

  private updatePreviewLights(bounds: THREE.Box3): void {
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const center = sphere.center;
    const r = Math.max(sphere.radius, 1);
    this.keyLight.position.set(center.x + r * 2.8, center.y + r * 4.6, center.z + r * 3.8);
    this.keyLight.target.position.copy(center);
    this.keyLight.target.updateMatrixWorld();
    const shadow = this.keyLight.shadow.camera;
    shadow.left = -r * 1.8;
    shadow.right = r * 1.8;
    shadow.top = r * 1.9;
    shadow.bottom = -r * 1.9;
    shadow.near = Math.max(0.1, r * 0.5);
    shadow.far = r * 12;
    shadow.updateProjectionMatrix();
    this.fillLight.position.set(center.x - r * 4, center.y + r * 2, center.z + r * 2.5);
    this.rimLight.position.set(center.x - r * 2.5, center.y + r * 3.5, center.z - r * 5);
  }

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const delta = Math.min(Math.max((now - this.lastFrameTime) / 1000, 0), 0.1);
    this.lastFrameTime = now;
    this.onFrame?.(delta);
    this.updateIKMarkers();
    this.orbit.update();
    if (this.selected && this.selectionBox.visible) this.selectionBox.update();
    this.renderer.render(this.scene, this.camera);
  };

  private handlePointerDown = (event: PointerEvent): void => {
    this.pointerDown = { x: event.clientX, y: event.clientY, button: event.button };
  };

  private handlePointerUp = (event: PointerEvent): void => {
    const down = this.pointerDown;
    this.pointerDown = null;
    if (!down || down.button !== 0 || event.button !== 0 || this.transform.dragging) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
    if (!this.assetRoot) return;

    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.assetRoot, true);
    const hit = hits.find((item) => {
      const mesh = item.object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return false;
      let current: THREE.Object3D | null = mesh;
      while (current && current !== this.assetRoot) {
        if (!current.visible) return false;
        current = current.parent;
      }
      return true;
    });
    this.onPick?.(hit ? hit.object : null);
  };
}
