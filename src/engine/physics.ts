import * as THREE from 'three';

export interface PhysicsBodyOptions {
  /** Multiplier for global gravity (0 = weightless secondary motion). Default 1. */
  gravityScale?: number;
  /** Spring stiffness pulling the body back to its rest pose. Default 110. */
  stiffness?: number;
  /** Velocity damping. Default 7. */
  damping?: number;
  /** Restitution when hitting the ground. Default 0.25. */
  bounce?: number;
  /** Multiplier for global wind. Default 1. */
  windScale?: number;
  /** Mass multiplier for gravity response. Default 1. */
  mass?: number;
}

export interface SecondaryPhysicsOptions extends PhysicsBodyOptions {
  /** Downward acceleration in m/s². Default 2. */
  gravity?: number;
  /** Ground plane height. Default 0. */
  groundY?: number;
  /** Ambient wind acceleration vector. Default [0, 0, 0]. */
  wind?: [number, number, number];
  /**
   * When no objects are tagged with `userData.physics`, automatically use
   * direct non-skinned mesh children of the root. Default true.
   */
  autoRegister?: boolean;
  /** Maximum integration step in seconds. Default 1/30. */
  maxStep?: number;
}

interface Body {
  object: THREE.Object3D;
  rest: THREE.Vector3;
  offset: THREE.Vector3;
  velocity: THREE.Vector3;
  options: Required<PhysicsBodyOptions>;
}

function defaults(options: PhysicsBodyOptions = {}): Required<PhysicsBodyOptions> {
  return {
    gravityScale: options.gravityScale ?? 1,
    stiffness: options.stiffness ?? 110,
    damping: options.damping ?? 7,
    bounce: options.bounce ?? 0.25,
    windScale: options.windScale ?? 1,
    mass: options.mass ?? 1,
  };
}

/** Tags an object as a dynamic secondary-motion body for physics preview. */
export function markBody<T extends THREE.Object3D>(object: T, options: PhysicsBodyOptions = {}): T {
  object.userData.physics = { ...options };
  return object;
}

/**
 * Lightweight secondary-motion preview: spring-damper inertia, gravity, wind,
 * and ground collision against y >= groundY. It is a preview-only simulation;
 * call reset()/dispose() to restore all transforms before exporting.
 */
export class SecondarySimulation {
  readonly bodies: Body[] = [];
  private readonly root: THREE.Object3D;
  private readonly options: Required<SecondaryPhysicsOptions>;
  private disposed = false;

  constructor(root: THREE.Object3D, options: SecondaryPhysicsOptions = {}) {
    this.root = root;
    this.options = {
      ...defaults(options),
      gravity: options.gravity ?? 2,
      groundY: options.groundY ?? 0,
      wind: options.wind ?? [0, 0, 0],
      autoRegister: options.autoRegister ?? true,
      maxStep: options.maxStep ?? 1 / 30,
    };
    this.collect();
  }

  private collect(): void {
    const tagged: THREE.Object3D[] = [];
    this.root.traverse((object) => {
      if (object === this.root) return;
      const marker = object.userData.physics;
      if (marker === true || (typeof marker === 'object' && marker !== null)) tagged.push(object);
    });
    if (tagged.length === 0 && this.options.autoRegister) {
      for (const child of this.root.children) {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || (child as THREE.SkinnedMesh).isSkinnedMesh) continue;
        if (!child.visible || child.userData.physics === false || child.userData.ikTarget) continue;
        tagged.push(child);
      }
    }
    for (const object of tagged) {
      const custom =
        object.userData.physics && typeof object.userData.physics === 'object'
          ? (object.userData.physics as PhysicsBodyOptions)
          : {};
      this.bodies.push({
        object,
        rest: object.position.clone(),
        offset: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        options: {
          ...defaults({ ...this.options, ...custom }),
        },
      });
    }
  }

  /** Advances the simulation and writes offsets back to the objects. */
  step(delta: number): void {
    if (this.disposed || this.bodies.length === 0) return;
    const dt = THREE.MathUtils.clamp(Number.isFinite(delta) ? delta : 0, 0, this.options.maxStep);
    if (dt <= 0) return;
    const wind = new THREE.Vector3().fromArray(this.options.wind);
    for (const body of this.bodies) {
      const cfg = body.options;
      const accel = new THREE.Vector3();
      // Spring toward rest + gravity + wind.
      accel.addScaledVector(body.offset, -cfg.stiffness);
      accel.y -= (this.options.gravity * cfg.gravityScale) / Math.max(cfg.mass, 0.01);
      accel.addScaledVector(wind, cfg.windScale);
      accel.addScaledVector(body.velocity, -cfg.damping);
      body.velocity.addScaledVector(accel, dt);
      body.offset.addScaledVector(body.velocity, dt);
      const object = body.object;
      const parent = object.parent;
      const nextLocal = body.rest.clone().add(body.offset);
      // Ground collision in world space (y >= groundY).
      if (parent) {
        parent.updateWorldMatrix(true, false);
        const world = parent.localToWorld(nextLocal.clone());
        if (world.y < this.options.groundY) {
          world.y = this.options.groundY;
          const clamped = parent.worldToLocal(world.clone());
          body.offset.copy(clamped.sub(body.rest));
          if (body.velocity.y < 0) body.velocity.y = -body.velocity.y * cfg.bounce;
          body.velocity.x *= 0.92;
          body.velocity.z *= 0.92;
        }
      } else if (nextLocal.y < this.options.groundY) {
        body.offset.y = this.options.groundY - body.rest.y;
        if (body.velocity.y < 0) body.velocity.y = -body.velocity.y * cfg.bounce;
      }
      object.position.copy(body.rest).add(body.offset);
    }
  }

  /** Restores every body to its rest transform and clears velocities. */
  reset(): void {
    for (const body of this.bodies) {
      body.object.position.copy(body.rest);
      body.offset.set(0, 0, 0);
      body.velocity.set(0, 0, 0);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.reset();
    this.disposed = true;
  }
}

export function createSecondarySimulation(
  root: THREE.Object3D,
  options: SecondaryPhysicsOptions = {},
): SecondarySimulation {
  return new SecondarySimulation(root, options);
}
