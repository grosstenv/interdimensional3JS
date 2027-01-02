import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import type {
  AgentCommand,
  AgentCommandRequest,
  AgentCommandResponse,
  AgentHealth,
  ExecResult,
  InspectMaterial,
  InspectObject,
  InspectResult,
  ShotResult,
} from '../src/bridge/protocol';
import type { ExportFormat, SceneDescription, SceneExport } from '../src/engine';
import type { CameraView } from '../src/ui/viewport';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_URL = 'http://127.0.0.1:5173';
const VITE_BIN = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const HEADLESS_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const USAGE = `interdimensional3JS agent CLI

Usage:
  npm run agent -- <command> [options]

Commands:
  status                                    Show dev-server and connected-client health
  exec <file.ts> | -e <code> | -           Build a model from a script (stdin with "-")
  shot [options]                            Capture clean PNG screenshots of the model
  export <glb|obj|ts> [options]             Export the current scene to a file
  inspect [options]                         Describe the scene, UI state, and an object
  reset                                     Restore the built-in Spark robot demo

Common options:
  --url <url>                               Studio dev server (default: STUDIO_URL or ${DEFAULT_URL})
  -h, --help                                Show this help

exec:     --source <name>, -e/--eval <code>
shot:     --out/-o <file.png>, --view <perspective|front|side|top>,
          --views <a,b,...>, --width <px>, --height <px>,
          --clip <name>, --time <seconds>, --pause, --no-clean,
          --focus <object-or-bone>, --zoom <multiplier>
export:   --out/-o <path>, --clip <name>, --filename <name>,
          --bake-textures, --bake-size <px>,
          --bake-physics, --no-bake-physics  (GLB only)
inspect:  --name <object-name>, --json, --self-check
shot/export/inspect: --script <file> (or "-") builds that script first in the same session

If no interactive browser is connected, the CLI starts the dev server when
needed and drives a temporary headless Chromium window. Each headless
invocation starts fresh from the demo unless --script is passed, so use
--script for build-then-capture/export/inspect flows, or keep the studio
open in an interactive browser to persist state between CLI calls.
Output paths are resolved from the current directory.`;

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set([
  'url',
  'source',
  'out',
  'view',
  'views',
  'width',
  'height',
  'clip',
  'time',
  'focus',
  'zoom',
  'name',
  'filename',
  'bake-size',
  'eval',
  'script',
]);

const HELP_FLAGS = new Set(['help', 'h']);

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  let command = '';
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq >= 0) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
        continue;
      }
      const key = arg.slice(2);
      if (VALUE_FLAGS.has(key)) {
        const next = argv[++index];
        if (next === undefined) throw new Error(`Option --${key} requires a value.`);
        flags[key] = next;
      } else {
        flags[key] = true;
      }
      continue;
    }
    if (arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg === '-e' || arg === '-o') {
      const next = argv[++index];
      if (next === undefined) throw new Error(`Option ${arg} requires a value.`);
      flags[arg === '-e' ? 'eval' : 'out'] = next;
      continue;
    }
    if (arg === '-') {
      positionals.push(arg);
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) throw new Error(`Unknown option "${arg}".`);
    if (!command) command = arg;
    else positionals.push(arg);
  }
  return { command, positionals, flags };
}

function ensureFlags(flags: Record<string, string | boolean>, allowed: string[]): void {
  const allowedSet = new Set([...allowed, ...HELP_FLAGS, 'url']);
  for (const key of Object.keys(flags)) {
    if (!allowedSet.has(key)) throw new Error(`Unknown option "--${key}". Run with --help for usage.`);
  }
}

function stringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const value = flags[key];
  return typeof value === 'string' ? value : undefined;
}

function intFlag(flags: Record<string, string | boolean>, key: string): number | undefined {
  const raw = stringFlag(flags, key);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`--${key} must be a positive number.`);
  return Math.round(value);
}

function timeFlag(flags: Record<string, string | boolean>): number | undefined {
  const raw = stringFlag(flags, 'time');
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error('--time must be a non-negative number of seconds.');
  return value;
}

function positiveNumberFlag(flags: Record<string, string | boolean>, key: string): number | undefined {
  const raw = stringFlag(flags, key);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`--${key} must be a positive number.`);
  return value;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function displayPath(filePath: string): string {
  const relative = path.relative(process.cwd(), filePath);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : filePath;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type HealthProbe =
  | { kind: 'ok'; health: AgentHealth }
  | { kind: 'unreachable' }
  | { kind: 'invalid'; detail: string };

async function probeHealth(url: string, timeoutMs = 1200): Promise<HealthProbe> {
  let response: Response;
  try {
    response = await fetch(`${url}/__agent/health`, { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return { kind: 'unreachable' };
  }
  if (!response.ok) return { kind: 'invalid', detail: `HTTP ${response.status} from /__agent/health` };
  try {
    const health = (await response.json()) as AgentHealth;
    if (!health || health.ok !== true) return { kind: 'invalid', detail: 'unexpected health payload' };
    return { kind: 'ok', health };
  } catch {
    return { kind: 'invalid', detail: 'health response was not JSON' };
  }
}

interface OwnedServer {
  stop: () => Promise<void>;
}

async function ensureServer(url: string): Promise<{ owned: OwnedServer[] }> {
  const probe = await probeHealth(url);
  if (probe.kind === 'ok') return { owned: [] };
  if (probe.kind === 'invalid') {
    throw new Error(`Server at ${url} is not the studio dev server (${probe.detail}). Start it with "npm run dev".`);
  }
  if (!existsSync(VITE_BIN)) {
    throw new Error('Vite is not installed. Run "npm install" before using the agent CLI.');
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid studio URL "${url}".`);
  }
  if (parsed.protocol !== 'http:') {
    throw new Error(`The agent CLI only starts a local http dev server; got "${url}".`);
  }
  const port = parsed.port || '5173';
  const host = parsed.hostname || '127.0.0.1';

  let output = '';
  const append = (chunk: Buffer): void => {
    output = (output + chunk.toString('utf8')).slice(-4000);
  };
  const child: ChildProcess = spawn(process.execPath, [VITE_BIN, '--host', host, '--port', port, '--strictPort'], {
    cwd: REPO_ROOT,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', append);
  child.stderr?.on('data', append);
  let exited = false;
  let exitCode: number | null = null;
  child.once('exit', (code) => {
    exited = true;
    exitCode = code;
  });

  const stop = async (): Promise<void> => {
    if (exited || child.exitCode !== null) return;
    child.kill('SIGTERM');
    for (let i = 0; i < 30 && child.exitCode === null && !exited; i++) await sleep(100);
    if (child.exitCode === null && !exited) child.kill('SIGKILL');
  };

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(`Vite dev server exited early (code ${exitCode}).\n${output.trim()}`);
    }
    await sleep(150);
    const next = await probeHealth(url, 500);
    if (next.kind === 'ok') return { owned: [{ stop }] };
  }
  await stop();
  throw new Error(`Timed out starting the Vite dev server at ${url}.\n${output.trim()}`);
}

interface HeadlessSession {
  browser: Browser;
  close: () => Promise<void>;
}

async function launchHeadless(url: string): Promise<HeadlessSession> {
  const browser = await chromium.launch({ headless: true, args: HEADLESS_ARGS });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const target = new URL(url);
  target.searchParams.set('agent', 'headless');

  const cleanup = async (): Promise<void> => {
    try {
      if (browser.isConnected()) await browser.close();
    } catch {
      // Preserve the original command error when cleanup also fails.
    }
  };

  try {
    await page.goto(target.toString(), { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(
      () => {
        const state = document.querySelector('.editor-status')?.getAttribute('data-state');
        const app = (window as unknown as { interdimensionalStudio?: unknown }).interdimensionalStudio;
        return Boolean(app) && (state === 'ok' || state === 'error');
      },
      null,
      { timeout: 45_000 },
    );
  } catch (error) {
    await cleanup();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Headless browser failed to load the studio at ${url}: ${message}`);
  }
  return { browser, close: cleanup };
}

async function sendCommand(
  url: string,
  command: AgentCommand,
  timeoutMs: number,
): Promise<AgentCommandResponse> {
  const request: AgentCommandRequest = { target: 'auto', timeoutMs, command };
  let response: Response;
  try {
    response = await fetch(`${url}/__agent/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(timeoutMs + 15_000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not reach the agent bridge at ${url}: ${message}`);
  }
  let payload: AgentCommandResponse;
  try {
    payload = (await response.json()) as AgentCommandResponse;
  } catch {
    throw new Error(`Agent bridge returned invalid JSON (HTTP ${response.status}).`);
  }
  if (!response.ok || !payload.ok) {
    throw new Error(payload.error ?? `Agent command failed with HTTP ${response.status}.`);
  }
  return payload;
}

function defaultTimeout(command: AgentCommand): number {
  switch (command.type) {
    case 'export':
      return 120_000;
    case 'shot':
    case 'exec':
    case 'reset':
      return 60_000;
    case 'inspect':
    case 'ping':
      return 30_000;
  }
}

function clipsLine(scene: SceneDescription): string {
  if (scene.clips.length === 0) return 'no animation clips';
  return scene.clips
    .map((clip) => `${clip.name} (${clip.duration.toFixed(2)}s, ${clip.tracks} tracks)`)
    .join(', ');
}

function printSceneSummary(scene: SceneDescription): void {
  const stats = scene.stats;
  console.log(`Scene: ${scene.source} · revision ${scene.revision}`);
  console.log(
    `  ${stats.objects} objects · ${stats.meshes} meshes · ${stats.skinnedMeshes} skinned · ${stats.bones} bones · ${stats.triangles.toLocaleString('en-US')} triangles`,
  );
  console.log(`  clips: ${clipsLine(scene)}`);
}

function printExec(label: string, result: ExecResult): number {
  if (result.ok) {
    console.log(`${label}: built in ${result.durationMs} ms`);
    printSceneSummary(result.scene);
    return 0;
  }
  console.error(`${label} failed (${result.outcome}) in ${result.durationMs} ms: ${result.error ?? 'unknown error'}`);
  printSceneSummary(result.scene);
  return 1;
}

const CAMERA_VIEWS: readonly CameraView[] = ['perspective', 'front', 'side', 'top'];

function readScriptInput(input: string): { code: string; source: string } {
  let code: string;
  let source: string;
  if (input === '-') {
    code = readFileSync(0, 'utf8');
    source = 'agent.ts';
  } else {
    const filePath = path.resolve(process.cwd(), input);
    if (!existsSync(filePath)) throw new Error(`Script file not found: ${input}`);
    code = readFileSync(filePath, 'utf8');
    source = path.basename(filePath);
  }
  if (!code.trim()) throw new Error('Script is empty.');
  return { code, source };
}

function preludeCommand(flags: Record<string, string | boolean>): AgentCommand | null {
  const script = stringFlag(flags, 'script');
  if (script === undefined) return null;
  if (!script) throw new Error('--script requires a file path.');
  const { code, source } = readScriptInput(script);
  return { type: 'exec', code, source };
}

function resolveViews(flags: Record<string, string | boolean>): CameraView[] | undefined {
  const viewsFlag = stringFlag(flags, 'views');
  const viewFlag = stringFlag(flags, 'view');
  if (viewsFlag && viewFlag) throw new Error('Use either --view or --views, not both.');
  const raw = viewsFlag
    ? viewsFlag.split(',').map((item) => item.trim()).filter(Boolean)
    : viewFlag
      ? [viewFlag.trim()]
      : undefined;
  if (!raw) return undefined;
  if (raw.length === 0) throw new Error('--views requires at least one view.');
  for (const view of raw) {
    if (!CAMERA_VIEWS.includes(view as CameraView)) {
      throw new Error(`Unknown view "${view}". Use: ${CAMERA_VIEWS.join(', ')}.`);
    }
  }
  return raw as CameraView[];
}

function withSuffix(filePath: string, suffix: string): string {
  const parsed = path.parse(filePath);
  const ext = parsed.ext || '.png';
  return path.join(parsed.dir, `${parsed.name}-${suffix}${ext}`);
}

function handleShotResult(flags: Record<string, string | boolean>, result: ShotResult): number {
  const outFlag = stringFlag(flags, 'out');
  const multiple = result.captures.length > 1;
  for (const capture of result.captures) {
    const destination = outFlag
      ? path.resolve(process.cwd(), multiple ? withSuffix(outFlag, capture.view) : outFlag)
      : path.resolve(process.cwd(), 'shots', `${capture.view}.png`);
    mkdirSync(path.dirname(destination), { recursive: true });
    const buffer = Buffer.from(capture.base64, 'base64');
    writeFileSync(destination, buffer);
    console.log(
      `Wrote ${displayPath(destination)} (${capture.view}, ${capture.width}x${capture.height}, ${formatBytes(buffer.length)})`,
    );
  }
  return 0;
}

function handleExportResult(flags: Record<string, string | boolean>, result: SceneExport): number {
  const outFlag = stringFlag(flags, 'out');
  let destination: string;
  if (outFlag) {
    destination = path.resolve(process.cwd(), outFlag);
    if (existsSync(destination) && statSync(destination).isDirectory()) {
      destination = path.join(destination, result.filename);
    }
  } else {
    destination = path.resolve(process.cwd(), result.filename);
  }
  mkdirSync(path.dirname(destination), { recursive: true });
  const buffer = result.encoding === 'base64' ? Buffer.from(result.data, 'base64') : Buffer.from(result.data, 'utf8');
  writeFileSync(destination, buffer);
  const clips = result.clipNames.length > 0 ? ` · clips: ${result.clipNames.join(', ')}` : ' · static (no clips)';
  console.log(`Wrote ${displayPath(destination)} (${formatBytes(buffer.length)}${clips})`);
  return 0;
}

function describeMaterial(material: InspectMaterial, indent: string): void {
  const parts = [material.name, material.type];
  if (material.color) parts.push(`color ${material.color}`);
  if (material.metalness !== undefined) parts.push(`metalness ${material.metalness}`);
  if (material.roughness !== undefined) parts.push(`roughness ${material.roughness}`);
  if (material.emissive && material.emissive !== '#000000') {
    parts.push(`emissive ${material.emissive}${material.emissiveIntensity ? ` x${material.emissiveIntensity}` : ''}`);
  }
  if (material.opacity !== undefined && material.opacity !== 1) parts.push(`opacity ${material.opacity}`);
  if (material.wireframe) parts.push('wireframe');
  console.log(`${indent}${parts.join(' · ')}`);
}

function printSelfCheck(result: InspectResult): void {
  const report = result.selfCheck;
  if (!report) return;
  console.log(
    `Self-Check: ${report.ok ? 'PASS' : 'FAIL'} · ${report.summary.errors} error${report.summary.errors === 1 ? '' : 's'} · ${report.summary.warnings} warning${report.summary.warnings === 1 ? '' : 's'} · ${report.summary.meshes} meshes · COM [${report.centerOfMass.join(', ')}]`,
  );
  for (const issue of report.issues) {
    console.log(`  - [${issue.severity}] ${issue.code}: ${issue.message}`);
  }
}

function printSockets(scene: SceneDescription): void {
  if (scene.sockets.length === 0) return;
  console.log(`Sockets (${scene.sockets.length}):`);
  for (const socket of scene.sockets) {
    console.log(
      `  ${socket.name} · world position [${socket.position.join(', ')}] · world rotation [${socket.rotation.join(', ')}] rad`,
    );
  }
}

function printInspect(result: InspectResult): void {
  printSceneSummary(result.scene);
  printSockets(result.scene);
  const ui = result.ui;
  console.log(
    `UI: view ${ui.view} · mode ${ui.mode} · wireframe ${ui.wireframe ? 'on' : 'off'} · skeleton ${ui.skeletonVisible ? 'on' : 'off'}`,
  );
  const timeline = ui.timeline;
  if (timeline.clip) {
    console.log(
      `Timeline: ${timeline.clip} ${timeline.time.toFixed(2)}s / ${timeline.duration.toFixed(2)}s · ${timeline.playing ? 'playing' : 'paused'} · loop ${timeline.loop ? 'on' : 'off'} · ${timeline.speed}x`,
    );
  } else {
    console.log('Timeline: no active clip');
  }
  if (ui.selected) console.log(`Selected: ${ui.selected}`);
  const object = result.object;
  if (object) printObject(object);
  printSelfCheck(result);
}

function printObject(object: InspectObject): void {
  console.log(`Object: ${object.name} [${object.type}]`);
  console.log(
    `  position [${object.position.join(', ')}] · rotation [${object.rotationDegrees.map((v) => `${v}°`).join(', ')}] · scale [${object.scale.join(', ')}]`,
  );
  console.log(`  world [${object.worldPosition.join(', ')}] · visible ${object.visible ? 'yes' : 'no'}`);
  if (Array.isArray(object.material)) {
    console.log(`  materials (${object.material.length}):`);
    for (const material of object.material) describeMaterial(material, '    ');
  } else if (object.material) {
    console.log('  material:');
    describeMaterial(object.material, '    ');
  }
}

async function runCli(parsed: ParsedArgs): Promise<number> {
  const { command, positionals, flags } = parsed;
  if (flags.help || command === 'help' || command === '') {
    console.log(USAGE);
    return command === '' && !flags.help ? 1 : 0;
  }

  const urlFlag = stringFlag(flags, 'url');
  const url = (urlFlag ?? process.env.STUDIO_URL ?? DEFAULT_URL).replace(/\/+$/, '');
  if (!/^https?:\/\//.test(url)) throw new Error(`Invalid studio URL "${url}".`);

  if (command === 'status') {
    ensureFlags(flags, []);
    const probe = await probeHealth(url, 1500);
    if (probe.kind === 'unreachable') {
      console.log(`Studio dev server is not running at ${url}.`);
      return 1;
    }
    if (probe.kind === 'invalid') {
      console.error(`Server at ${url} is not the studio dev server (${probe.detail}).`);
      return 1;
    }
    const { health } = probe;
    console.log(`Studio bridge: ok (${health.name})`);
    console.log(`  interactive clients: ${health.interactive}`);
    console.log(`  headless clients: ${health.headless}`);
    for (const client of health.clients) {
      console.log(
        `  - ${client.kind} ${client.id.slice(0, 8)} · ${client.connected ? (client.waiting ? 'polling' : 'connected') : 'offline'}`,
      );
    }
    return 0;
  }

  let agentCommand: AgentCommand;
  let prelude: AgentCommand | null = null;
  let execute: (response: AgentCommandResponse) => number = () => 0;

  switch (command) {
    case 'exec': {
      ensureFlags(flags, ['source', 'eval']);
      const evalCode = stringFlag(flags, 'eval');
      if (evalCode !== undefined) {
        if (positionals.length > 0) throw new Error('Pass either a script file or -e/--eval code, not both.');
        if (!evalCode.trim()) throw new Error('Code passed to -e/--eval is empty.');
        agentCommand = { type: 'exec', code: evalCode, source: stringFlag(flags, 'source') ?? 'agent.ts' };
      } else {
        if (positionals.length !== 1) {
          throw new Error('exec needs a script file, "-" for stdin, or -e/--eval <code>.');
        }
        const { code, source } = readScriptInput(positionals[0]);
        agentCommand = { type: 'exec', code, source: stringFlag(flags, 'source') ?? source };
      }
      const label = (agentCommand as Extract<AgentCommand, { type: 'exec' }>).source ?? 'script';
      execute = (response) => printExec(`Built ${label}`, response.result as ExecResult);
      break;
    }
    case 'shot': {
      ensureFlags(flags, ['out', 'view', 'views', 'width', 'height', 'clip', 'time', 'pause', 'clean', 'no-clean', 'focus', 'zoom', 'script']);
      prelude = preludeCommand(flags);
      const views = resolveViews(flags);
      const width = intFlag(flags, 'width');
      const height = intFlag(flags, 'height');
      const clean = flags['no-clean'] ? false : flags.clean ? true : undefined;
      const clip = stringFlag(flags, 'clip');
      const time = timeFlag(flags);
      const focus = stringFlag(flags, 'focus');
      if (focus !== undefined && !focus.trim()) throw new Error('--focus requires an object or bone name.');
      const zoom = positiveNumberFlag(flags, 'zoom');
      agentCommand = {
        type: 'shot',
        ...(views ? { views } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(clean !== undefined ? { clean } : {}),
        ...(clip !== undefined ? { clip } : {}),
        ...(time !== undefined ? { time } : {}),
        ...(flags.pause ? { pause: true } : {}),
        ...(focus !== undefined ? { focus } : {}),
        ...(zoom !== undefined ? { zoom } : {}),
      };
      execute = (response) => handleShotResult(flags, response.result as ShotResult);
      break;
    }
    case 'export': {
      ensureFlags(flags, [
        'out',
        'clip',
        'filename',
        'script',
        'bake-textures',
        'bake-size',
        'bake-physics',
        'no-bake-physics',
      ]);
      prelude = preludeCommand(flags);
      if (positionals.length !== 1) throw new Error('export needs one format: glb, obj, or ts.');
      const format = positionals[0].toLowerCase();
      if (format !== 'glb' && format !== 'obj' && format !== 'ts') {
        throw new Error(`Unknown export format "${positionals[0]}". Use glb, obj, or ts.`);
      }
      const bakeSize = intFlag(flags, 'bake-size');
      const bakeTextures = Boolean(flags['bake-textures']) || bakeSize !== undefined;
      if (bakeTextures && format !== 'glb') {
        throw new Error('--bake-textures and --bake-size are only supported for glb exports.');
      }
      if (bakeSize !== undefined && (bakeSize < 16 || bakeSize > 4096)) {
        throw new Error('--bake-size must be between 16 and 4096 pixels.');
      }
      if (flags['bake-physics'] && flags['no-bake-physics']) {
        throw new Error('Use either --bake-physics or --no-bake-physics, not both.');
      }
      const bakePhysics = flags['no-bake-physics'] ? false : flags['bake-physics'] ? true : undefined;
      if (bakePhysics && format !== 'glb') {
        throw new Error('--bake-physics is only supported for glb exports.');
      }
      agentCommand = {
        type: 'export',
        format: format as ExportFormat,
        ...(stringFlag(flags, 'clip') !== undefined ? { clip: stringFlag(flags, 'clip')! } : {}),
        ...(stringFlag(flags, 'filename') !== undefined ? { filename: stringFlag(flags, 'filename')! } : {}),
        ...(bakeTextures ? { bakeTextures: true } : {}),
        ...(bakeSize !== undefined ? { bakeSize } : {}),
        ...(bakePhysics !== undefined ? { bakePhysics } : {}),
      };
      execute = (response) => handleExportResult(flags, response.result as SceneExport);
      break;
    }
    case 'inspect': {
      ensureFlags(flags, ['name', 'json', 'self-check', 'script']);
      prelude = preludeCommand(flags);
      if (positionals.length > 0) throw new Error('inspect takes no positional arguments; use --name <object>.');
      const selfCheck = Boolean(flags['self-check']);
      agentCommand = {
        type: 'inspect',
        ...(stringFlag(flags, 'name') !== undefined ? { name: stringFlag(flags, 'name')! } : {}),
        ...(selfCheck ? { selfCheck: true } : {}),
      };
      execute = (response) => {
        const result = response.result as InspectResult;
        if (flags.json) console.log(JSON.stringify(result, null, 2));
        else printInspect(result);
        if (selfCheck && result.selfCheck && !result.selfCheck.ok) return 1;
        return 0;
      };
      break;
    }
    case 'reset': {
      ensureFlags(flags, []);
      if (positionals.length > 0) throw new Error('reset takes no arguments.');
      agentCommand = { type: 'reset' };
      execute = (response) => printExec('Reset', response.result as ExecResult);
      break;
    }
    default:
      throw new Error(`Unknown command "${command}". Run with --help for usage.`);
  }

  const { owned } = await ensureServer(url);
  let session: HeadlessSession | null = null;
  try {
    const before = await probeHealth(url);
    const health = before.kind === 'ok' ? before.health : null;
    const hasInteractive = (health?.interactive ?? 0) > 0;
    if (!hasInteractive) session = await launchHeadless(url);

    if (prelude) {
      const preludeResponse = await sendCommand(url, prelude, defaultTimeout(prelude));
      const preludeResult = preludeResponse.result as ExecResult;
      if (!preludeResult.ok) {
        console.error(`--script failed (${preludeResult.outcome}): ${preludeResult.error ?? 'unknown error'}`);
        printSceneSummary(preludeResult.scene);
        return 1;
      }
    }

    const timeoutMs = defaultTimeout(agentCommand);
    const response = await sendCommand(url, agentCommand, timeoutMs);
    return execute(response);
  } finally {
    if (session) await session.close();
    for (const item of owned) await item.stop();
  }
}

const parsed = parseArgs(process.argv.slice(2));
try {
  const code = await runCli(parsed);
  process.exitCode = code;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`agent: ${message}`);
  process.exitCode = 1;
}
