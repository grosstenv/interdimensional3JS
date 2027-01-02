import type { ExportFormat, SceneDescription, SceneExport, SelfCheckReport } from '../engine';
import type { CameraView, TransformMode } from '../ui/viewport';

/** Shared types between the Vite dev-server bridge, browser client, and CLI. */

export const AGENT_ENDPOINTS = {
  health: '/__agent/health',
  poll: '/__agent/poll',
  result: '/__agent/result',
  command: '/__agent/command',
} as const;

export type AgentClientKind = 'interactive' | 'headless';
export type AgentTarget = 'auto' | 'interactive' | 'headless';
export type Vec3Tuple = [number, number, number];

export interface AgentCommandMap {
  ping: { type: 'ping' };
  exec: { type: 'exec'; code: string; source?: string };
  inspect: { type: 'inspect'; name?: string; selfCheck?: boolean };
  reset: { type: 'reset' };
  shot: {
    type: 'shot';
    views?: CameraView[];
    width?: number;
    height?: number;
    clean?: boolean;
    /** Switch to this clip before capturing. */
    clip?: string;
    /** Seek the active clip to this time in seconds before capturing. */
    time?: number;
    /** Pause the timeline before capturing (implied by clip/time). */
    pause?: boolean;
    /** Mesh, group, or bone name to frame tightly instead of the whole scene. */
    focus?: string;
    /** Framing multiplier (default 1; 2 frames 2x closer, 0.5 frames wider). */
    zoom?: number;
  };
  export: {
    type: 'export';
    format: ExportFormat;
    clip?: string;
    filename?: string;
    /** Bake procedural and customShader materials into PBR textures (GLB only). */
    bakeTextures?: boolean;
    /** Baked texture resolution in pixels (default 512). */
    bakeSize?: number;
    /** Bake secondary physics simulation into keyframe tracks (GLB only). */
    bakePhysics?: boolean;
  };
}

export type AgentCommandType = keyof AgentCommandMap;
export type AgentCommand = AgentCommandMap[AgentCommandType];
export type AgentCommandOf<T extends AgentCommandType> = AgentCommandMap[T];

export interface PongResult {
  pong: true;
  clientId: string;
  kind: AgentClientKind;
  href: string;
  title: string;
}

export interface ExecResult {
  ok: boolean;
  outcome: 'built' | 'rolled-back' | 'scene-kept' | 'cleared';
  durationMs: number;
  error?: string;
  scene: SceneDescription;
}

export interface ShotCapture {
  view: CameraView;
  width: number;
  height: number;
  mime: 'image/png';
  base64: string;
}

export interface ShotResult {
  captures: ShotCapture[];
}

export interface InspectMaterial {
  name: string;
  type: string;
  color?: string;
  metalness?: number;
  roughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  opacity?: number;
  transparent?: boolean;
  wireframe?: boolean;
  vertexColors?: boolean;
}

export interface InspectObject {
  name: string;
  type: string;
  isMesh: boolean;
  isSkinnedMesh: boolean;
  isBone: boolean;
  isLight: boolean;
  visible: boolean;
  position: Vec3Tuple;
  rotation: Vec3Tuple;
  rotationDegrees: Vec3Tuple;
  scale: Vec3Tuple;
  worldPosition: Vec3Tuple;
  material: InspectMaterial | InspectMaterial[] | null;
}

export interface InspectUi {
  selected: string | null;
  mode: TransformMode;
  view: CameraView;
  wireframe: boolean;
  skeletonVisible: boolean;
  physicsEnabled?: boolean;
  timeline: {
    clip: string | null;
    time: number;
    duration: number;
    playing: boolean;
    loop: boolean;
    speed: number;
  };
}

export interface InspectResult {
  /** Scene description including world-space `sockets` (name, position, rotation in radians). */
  scene: SceneDescription;
  ui: InspectUi;
  object: InspectObject | null;
  selfCheck?: SelfCheckReport;
}

export interface AgentClientSummary {
  id: string;
  kind: AgentClientKind;
  connected: boolean;
  waiting: boolean;
  lastSeen: number;
}

export interface AgentHealth {
  ok: true;
  name: string;
  clients: AgentClientSummary[];
  interactive: number;
  headless: number;
}

/** Delivered to a polling browser client. */
export interface AgentPollDelivery {
  id: string;
  command: AgentCommand;
}

export interface AgentResultRequest {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface AgentCommandRequest {
  target?: AgentTarget;
  timeoutMs?: number;
  command: AgentCommand;
}

export interface AgentCommandResponse {
  id: string;
  ok: boolean;
  clientId?: string;
  clientKind?: AgentClientKind;
  result?: unknown;
  error?: string;
}

export type AgentResultOf<T extends AgentCommandType> = T extends 'ping'
  ? PongResult
  : T extends 'exec' | 'reset'
    ? ExecResult
    : T extends 'inspect'
      ? InspectResult
      : T extends 'shot'
        ? ShotResult
        : T extends 'export'
          ? SceneExport
          : never;
