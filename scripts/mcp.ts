import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSX_CLI = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const AGENT_SCRIPT = path.join(REPO_ROOT, 'scripts', 'agent.ts');
const DEFAULT_TIMEOUT_MS = 180_000;

interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function runAgent(args: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI, AGENT_SCRIPT, ...args], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

function resultText(result: CliResult): string {
  const output = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join('\n');
  if (result.timedOut) return `Command timed out after ${DEFAULT_TIMEOUT_MS / 1000}s.${output ? `\n${output}` : ''}`;
  return output || `Agent CLI exited with code ${result.code ?? 'unknown'}.`;
}

function textContent(text: string, isError = false) {
  return { content: [{ type: 'text' as const, text }], ...(isError ? { isError: true } : {}) };
}

interface ScriptInput {
  script?: string;
  code?: string;
}

function prepareScript(input: ScriptInput): { args: string[]; cleanup: () => void } {
  if (input.script !== undefined && input.code !== undefined) {
    throw new Error('Pass either "script" (a file path) or "code" (inline builder source), not both.');
  }
  if (input.code !== undefined) {
    if (!input.code.trim()) throw new Error('"code" is empty.');
    const dir = mkdtempSync(path.join(os.tmpdir(), 'interdimensional-mcp-'));
    const file = path.join(dir, 'model.ts');
    writeFileSync(file, input.code);
    return { args: ['--script', file], cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  }
  if (input.script !== undefined) {
    if (!input.script.trim()) throw new Error('"script" is empty.');
    return { args: ['--script', input.script], cleanup: () => {} };
  }
  return { args: [], cleanup: () => {} };
}

const scriptInputSchema = {
  script: z.string().optional().describe('Path to a builder script (.ts) to run before the command.'),
  code: z.string().optional().describe('Inline builder script source to run before the command (alternative to script).'),
};

const server = new McpServer({ name: 'interdimensional3js', version: '0.1.0' });

server.registerTool(
  'exec',
  {
    title: 'Build model',
    description:
      'Build the studio scene from a TypeScript builder script. Provide a script file path ("script") or inline source ("code"). Returns build status and a scene summary.',
    inputSchema: {
      script: z.string().optional().describe('Path to a builder script (.ts) to execute.'),
      code: z.string().optional().describe('Inline builder script source to execute.'),
      source: z.string().optional().describe('Display name for inline code (default: mcp.ts).'),
    },
  },
  async ({ script, code, source }) => {
    try {
      if (script !== undefined && code !== undefined) {
        throw new Error('Pass either "script" (a file path) or "code" (inline builder source), not both.');
      }
      if (script === undefined && code === undefined) {
        throw new Error('exec requires "script" or "code".');
      }
      const args = code !== undefined
        ? ['exec', '-e', code, '--source', source ?? 'mcp.ts']
        : ['exec', script!];
      const result = await runAgent(args);
      return textContent(resultText(result), result.code !== 0);
    } catch (error) {
      return textContent(error instanceof Error ? error.message : String(error), true);
    }
  },
);

server.registerTool(
  'shot',
  {
    title: 'Capture screenshots',
    description:
      'Render clean PNG screenshots of the scene and return them as MCP image content. Supports preset views, dimensions, frozen animation clip/time, and focus/zoom close-ups. Pass "script"/"code" to build a model first.',
    inputSchema: {
      ...scriptInputSchema,
      view: z.enum(['perspective', 'front', 'side', 'top']).optional().describe('Single camera view (default: perspective).'),
      views: z.array(z.enum(['perspective', 'front', 'side', 'top'])).min(1).optional().describe('Multiple camera views; returns one PNG per view.'),
      width: z.number().int().positive().optional().describe('Image width in pixels (default: 1024).'),
      height: z.number().int().positive().optional().describe('Image height in pixels (default: 768).'),
      clip: z.string().optional().describe('Animation clip name to freeze.'),
      time: z.number().min(0).optional().describe('Clip time in seconds to freeze.'),
      pause: z.boolean().optional().describe('Pause playback before capture.'),
      clean: z.boolean().optional().describe('Hide helpers/grid/skeleton/gizmo (true by default; set false for a debug view).'),
      focus: z.string().optional().describe('Mesh, group, or bone name to frame tightly (e.g. "Head" or "hand.L").'),
      zoom: z.number().positive().optional().describe('Framing multiplier (default 1; 2 frames 2x closer for close-ups).'),
    },
  },
  async (input) => {
    let scriptCleanup = () => {};
    const outDir = mkdtempSync(path.join(os.tmpdir(), 'interdimensional-mcp-shot-'));
    try {
      if (input.view !== undefined && input.views !== undefined) {
        throw new Error('Pass either "view" or "views", not both.');
      }
      const prepared = prepareScript(input);
      scriptCleanup = prepared.cleanup;
      const args = ['shot', ...prepared.args, '--out', path.join(outDir, 'shot.png')];
      if (input.views !== undefined) args.push('--views', input.views.join(','));
      else if (input.view !== undefined) args.push('--view', input.view);
      if (input.width !== undefined) args.push('--width', String(input.width));
      if (input.height !== undefined) args.push('--height', String(input.height));
      if (input.clip !== undefined) args.push('--clip', input.clip);
      if (input.time !== undefined) args.push('--time', String(input.time));
      if (input.pause) args.push('--pause');
      if (input.clean === false) args.push('--no-clean');
      else if (input.clean === true) args.push('--clean');
      if (input.focus !== undefined) args.push('--focus', input.focus);
      if (input.zoom !== undefined) args.push('--zoom', String(input.zoom));

      const result = await runAgent(args);
      if (result.code !== 0) return textContent(resultText(result), true);

      const files = readdirSync(outDir)
        .filter((name) => name.toLowerCase().endsWith('.png'))
        .sort();
      if (files.length === 0) return textContent('shot produced no PNG captures.', true);

      const summary = result.stdout.trim() || `Captured ${files.length} view(s).`;
      return {
        content: [
          { type: 'text' as const, text: summary },
          ...files.map((name) => ({
            type: 'image' as const,
            data: readFileSync(path.join(outDir, name)).toString('base64'),
            mimeType: 'image/png',
          })),
        ],
      };
    } catch (error) {
      return textContent(error instanceof Error ? error.message : String(error), true);
    } finally {
      scriptCleanup();
      rmSync(outDir, { recursive: true, force: true });
    }
  },
);

server.registerTool(
  'inspect',
  {
    title: 'Inspect scene',
    description:
      'Return JSON describing the current scene (including scene.sockets with world-space position and rotation), UI state, timeline, and optionally a named object. Pass "script"/"code" to build a model first.',
    inputSchema: {
      ...scriptInputSchema,
      name: z.string().optional().describe('Object name to inspect in detail (omit for the scene and current selection).'),
      selfCheck: z.boolean().optional().describe('Include geometric self-check diagnostics (floating parts, overlaps, balance).'),
    },
  },
  async (input) => {
    try {
      const prepared = prepareScript(input);
      try {
        const args = ['inspect', '--json', ...prepared.args];
        if (input.name !== undefined) args.push('--name', input.name);
        if (input.selfCheck) args.push('--self-check');
        const result = await runAgent(args);
        if (result.code !== 0) return textContent(resultText(result), true);
        return textContent(result.stdout.trim());
      } finally {
        prepared.cleanup();
      }
    } catch (error) {
      return textContent(error instanceof Error ? error.message : String(error), true);
    }
  },
);

server.registerTool(
  'export',
  {
    title: 'Export model',
    description:
      'Export the scene as GLB (skeleton + clips), static OBJ, or standalone TypeScript. Pass "script"/"code" to build a model first. Returns the CLI output with the written file path.',
    inputSchema: {
      ...scriptInputSchema,
      format: z.enum(['glb', 'obj', 'ts']).describe('Export format: glb, obj, or ts.'),
      clip: z.string().optional().describe('Animation clip to export (glb/ts; obj ignores clips).'),
      filename: z.string().optional().describe('Embedded filename override.'),
      bakeTextures: z.boolean().optional().describe('Bake procedural and custom shader materials into UV-space PBR albedo/roughness/normal textures before GLB export (glb only).'),
      bakeSize: z.number().int().min(16).max(4096).optional().describe('Baked texture resolution in pixels (default 512; glb only).'),
      bakePhysics: z.boolean().optional().describe('Bake secondary physics simulation into keyframe tracks before GLB export (glb only; default true when physics bodies exist).'),
      out: z.string().optional().describe('Output file or directory path (default: suggested filename in the working directory).'),
    },
  },
  async (input) => {
    try {
      const prepared = prepareScript(input);
      try {
        const args = ['export', input.format, ...prepared.args];
        if (input.clip !== undefined) args.push('--clip', input.clip);
        if (input.filename !== undefined) args.push('--filename', input.filename);
        if (input.bakeTextures) args.push('--bake-textures');
        if (input.bakeSize !== undefined) args.push('--bake-size', String(input.bakeSize));
        if (input.bakePhysics === true) args.push('--bake-physics');
        else if (input.bakePhysics === false) args.push('--no-bake-physics');
        if (input.out !== undefined) args.push('--out', input.out);
        const result = await runAgent(args);
        return textContent(resultText(result), result.code !== 0);
      } finally {
        prepared.cleanup();
      }
    } catch (error) {
      return textContent(error instanceof Error ? error.message : String(error), true);
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
