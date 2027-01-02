import * as THREE from 'three';
import { isExportFormat } from '../engine';
import type { StudioApp } from '../ui/app';
import type { CameraView } from '../ui/viewport';
import {
  AGENT_ENDPOINTS,
  type AgentClientKind,
  type AgentCommand,
  type AgentPollDelivery,
  type AgentResultRequest,
  type ExecResult,
  type InspectMaterial,
  type InspectObject,
  type InspectResult,
  type PongResult,
  type ShotCapture,
  type ShotResult,
  type Vec3Tuple,
} from './protocol';

const CAMERA_VIEWS: readonly CameraView[] = ['perspective', 'front', 'side', 'top'];
const DEFAULT_SHOT_WIDTH = 1024;
const DEFAULT_SHOT_HEIGHT = 768;

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function tuple(vector: { x: number; y: number; z: number }): Vec3Tuple {
  return [round(vector.x), round(vector.y), round(vector.z)];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message || String(error) : String(error);
}

function clampSize(value: number | undefined, fallback: number): number {
  const raw = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(64, Math.min(4096, Math.round(raw)));
}

function inspectMaterial(material: THREE.Material): InspectMaterial {
  const standard = material as THREE.MeshStandardMaterial;
  const info: InspectMaterial = {
    name: material.name || material.type,
    type: material.type,
    opacity: round(material.opacity),
    transparent: material.transparent,
  };
  if (standard.color) info.color = `#${standard.color.getHexString()}`;
  if (typeof standard.metalness === 'number') info.metalness = round(standard.metalness);
  if (typeof standard.roughness === 'number') info.roughness = round(standard.roughness);
  if (standard.emissive) info.emissive = `#${standard.emissive.getHexString()}`;
  if (typeof standard.emissiveIntensity === 'number') info.emissiveIntensity = round(standard.emissiveIntensity);
  if ('wireframe' in standard) info.wireframe = Boolean(standard.wireframe);
  if ('vertexColors' in standard) info.vertexColors = Boolean(standard.vertexColors);
  return info;
}

function inspectObject(object: THREE.Object3D): InspectObject {
  object.updateWorldMatrix(true, false);
  const world = new THREE.Vector3();
  object.getWorldPosition(world);
  const mesh = object as THREE.Mesh;
  let material: InspectObject['material'] = null;
  if (mesh.isMesh && mesh.material) {
    material = Array.isArray(mesh.material)
      ? mesh.material.map(inspectMaterial)
      : inspectMaterial(mesh.material);
  }
  return {
    name: object.name,
    type: object.type,
    isMesh: Boolean(mesh.isMesh),
    isSkinnedMesh: Boolean((object as THREE.SkinnedMesh).isSkinnedMesh),
    isBone: Boolean((object as THREE.Bone).isBone),
    isLight: Boolean((object as THREE.Light).isLight),
    visible: object.visible,
    position: tuple(object.position),
    rotation: tuple(object.rotation),
    rotationDegrees: [
      round(THREE.MathUtils.radToDeg(object.rotation.x)),
      round(THREE.MathUtils.radToDeg(object.rotation.y)),
      round(THREE.MathUtils.radToDeg(object.rotation.z)),
    ],
    scale: tuple(object.scale),
    worldPosition: tuple(world),
    material,
  };
}

function execResult(app: StudioApp, result: Awaited<ReturnType<StudioApp['runScript']>>): ExecResult {
  return {
    ok: result.ok,
    outcome: result.outcome,
    durationMs: result.durationMs,
    ...(result.error ? { error: result.error } : {}),
    scene: app.studio.describe(),
  };
}

/** Runs one bridge command against the live application instance. */
export async function executeAgentCommand(app: StudioApp, command: AgentCommand): Promise<unknown> {
  switch (command.type) {
    case 'ping': {
      const response: PongResult = {
        pong: true,
        clientId: clientIdFor(app),
        kind: clientKind(),
        href: window.location.href,
        title: document.title,
      };
      return response;
    }
    case 'exec': {
      if (typeof command.code !== 'string' || command.code.trim() === '') {
        throw new Error('exec requires non-empty code.');
      }
      const source = command.source?.trim() || 'agent.ts';
      return execResult(app, await app.runScript(command.code, source));
    }
    case 'reset': {
      return execResult(app, await app.resetDemo());
    }
    case 'inspect': {
      const selfCheck = command.selfCheck ? app.studio.selfCheck() : undefined;
      if (command.name !== undefined) {
        if (!command.name) throw new Error('inspect name must not be empty.');
        const found = app.studio.root.getObjectByName(command.name);
        if (!found) throw new Error(`No object named "${command.name}" in the scene.`);
        return {
          scene: app.studio.describe(),
          ui: uiState(app),
          object: inspectObject(found),
          ...(selfCheck ? { selfCheck } : {}),
        } satisfies InspectResult;
      }
      const selected = app.getSelected();
      return {
        scene: app.studio.describe(),
        ui: uiState(app),
        object: selected ? inspectObject(selected) : null,
        ...(selfCheck ? { selfCheck } : {}),
      } satisfies InspectResult;
    }
    case 'shot': {
      const requested: CameraView[] =
        command.views && command.views.length > 0 ? command.views : ['perspective'];
      for (const view of requested) {
        if (!CAMERA_VIEWS.includes(view)) {
          throw new Error(`Unknown view "${String(view)}". Use: ${CAMERA_VIEWS.join(', ')}.`);
        }
      }
      if (command.focus !== undefined) {
        if (typeof command.focus !== 'string' || command.focus.trim() === '') {
          throw new Error('shot focus must be a non-empty object or bone name.');
        }
        if (!app.studio.root.getObjectByName(command.focus)) {
          throw new Error(`No object named "${command.focus}" in the scene.`);
        }
      }
      if (
        command.zoom !== undefined &&
        (typeof command.zoom !== 'number' || !Number.isFinite(command.zoom) || command.zoom <= 0)
      ) {
        throw new Error('shot zoom must be a positive number.');
      }
      if (command.clip !== undefined) {
        if (!app.timeline.playClip(command.clip)) {
          const names = app.studio.clips.map((clip) => clip.name);
          throw new Error(
            `Unknown clip "${command.clip}". ${names.length > 0 ? `Available: ${names.join(', ')}.` : 'The scene has no clips.'}`,
          );
        }
        app.timeline.pause();
        app.timeline.seek(command.time ?? 0);
      } else if (command.time !== undefined) {
        app.timeline.pause();
        app.timeline.seek(command.time);
      } else if (command.pause) {
        app.timeline.pause();
      }

      const width = clampSize(command.width, DEFAULT_SHOT_WIDTH);
      const height = clampSize(command.height, DEFAULT_SHOT_HEIGHT);
      const clean = command.clean ?? true;
      const images = app.viewport.capture(requested, width, height, clean, {
        ...(command.focus !== undefined ? { focus: command.focus } : {}),
        ...(command.zoom !== undefined ? { zoom: command.zoom } : {}),
      });
      const captures: ShotCapture[] = requested.map((view) => {
        const dataUrl = images[view];
        const prefix = 'data:image/png;base64,';
        if (!dataUrl?.startsWith(prefix)) throw new Error(`Capture failed for view "${view}".`);
        return { view, width, height, mime: 'image/png', base64: dataUrl.slice(prefix.length) };
      });
      return { captures } satisfies ShotResult;
    }
    case 'export': {
      if (!isExportFormat(command.format)) {
        throw new Error(`Unknown export format "${String(command.format)}". Use: glb, obj, ts.`);
      }
      if (
        command.bakeSize !== undefined &&
        (typeof command.bakeSize !== 'number' || !Number.isFinite(command.bakeSize) || command.bakeSize <= 0)
      ) {
        throw new Error('export bakeSize must be a positive number.');
      }
      if ((command.bakeTextures || command.bakeSize !== undefined) && command.format !== 'glb') {
        throw new Error('Texture baking is only supported for glb exports.');
      }
      if (command.bakePhysics !== undefined && typeof command.bakePhysics !== 'boolean') {
        throw new Error('export bakePhysics must be a boolean.');
      }
      if (command.bakePhysics && command.format !== 'glb') {
        throw new Error('Physics baking is only supported for glb exports.');
      }
      return app.exportCurrent(command.format, {
        ...(command.clip !== undefined ? { clip: command.clip } : {}),
        ...(command.filename !== undefined ? { filename: command.filename } : {}),
        ...(command.bakeTextures !== undefined ? { bakeTextures: command.bakeTextures } : {}),
        ...(command.bakeSize !== undefined ? { bakeSize: command.bakeSize } : {}),
        ...(command.bakePhysics !== undefined ? { bakePhysics: command.bakePhysics } : {}),
      });
    }
    default: {
      const unknown = command as { type?: unknown };
      throw new Error(`Unknown agent command "${String(unknown.type)}".`);
    }
  }
}

function uiState(app: StudioApp): InspectResult['ui'] {
  const timeline = app.timeline.getState();
  return {
    selected: app.getSelected()?.name ?? null,
    mode: app.viewport.getMode(),
    view: app.getView(),
    wireframe: app.viewport.getWireframe(),
    skeletonVisible: app.viewport.isSkeletonVisible(),
    physicsEnabled: app.timeline.getPhysicsEnabled(),
    timeline: {
      clip: timeline.clip,
      time: round(timeline.time, 3),
      duration: round(timeline.duration, 3),
      playing: timeline.playing,
      loop: timeline.loop,
      speed: timeline.speed,
    },
  };
}

let sharedClientId: string | null = null;

function clientIdFor(_app: StudioApp): string {
  if (!sharedClientId) {
    sharedClientId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `client-${Math.random().toString(36).slice(2, 10)}`;
  }
  return sharedClientId;
}

function clientKind(): AgentClientKind {
  if (typeof window === 'undefined') return 'interactive';
  const query = new URLSearchParams(window.location.search);
  return query.get('agent') === 'headless' ? 'headless' : 'interactive';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export interface AgentClientOptions {
  /** Origin of the studio dev server. Defaults to the page origin. */
  baseUrl?: string;
  kind?: AgentClientKind;
  /** Long-poll timeout in milliseconds. */
  pollWaitMs?: number;
}

/**
 * Browser-side half of the local agent bridge. Long-polls the Vite middleware
 * for commands, executes them against the live app, and posts results back.
 */
export class AgentClient {
  readonly id: string;
  readonly kind: AgentClientKind;
  private readonly app: StudioApp;
  private readonly baseUrl: string;
  private readonly pollWaitMs: number;
  private readonly abort = new AbortController();
  private stopped = false;

  constructor(app: StudioApp, options: AgentClientOptions = {}) {
    this.app = app;
    this.id = clientIdFor(app);
    this.kind = options.kind ?? clientKind();
    this.baseUrl = (options.baseUrl ?? window.location.origin).replace(/\/+$/, '');
    this.pollWaitMs = options.pollWaitMs ?? 20000;
  }

  start(): void {
    if (this.stopped) return;
    void this.loop();
  }

  stop(): void {
    this.stopped = true;
    this.abort.abort();
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      try {
        const query = new URLSearchParams({
          clientId: this.id,
          kind: this.kind,
          wait: String(this.pollWaitMs),
        });
        const response = await fetch(`${this.baseUrl}${AGENT_ENDPOINTS.poll}?${query}`, {
          signal: this.abort.signal,
          cache: 'no-store',
        });
        if (response.status === 204) continue;
        if (!response.ok) {
          await delay(1500);
          continue;
        }
        const delivery = (await response.json()) as AgentPollDelivery;
        if (!delivery?.command) continue;

        let payload: AgentResultRequest;
        try {
          const result = await executeAgentCommand(this.app, delivery.command);
          payload = { id: delivery.id, ok: true, result };
        } catch (error) {
          payload = { id: delivery.id, ok: false, error: errorMessage(error) };
        }
        await this.postResult(payload);
      } catch {
        if (this.stopped) break;
        await delay(1000);
      }
    }
  }

  private async postResult(payload: AgentResultRequest): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(`${this.baseUrl}${AGENT_ENDPOINTS.result}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: this.abort.signal,
        });
        if (response.ok || response.status === 404 || response.status === 410) return;
      } catch {
        if (this.stopped) return;
      }
      await delay(150);
    }
  }
}
