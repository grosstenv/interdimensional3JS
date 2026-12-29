import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type {
  AgentClientKind,
  AgentClientSummary,
  AgentCommand,
  AgentCommandRequest,
  AgentCommandResponse,
  AgentHealth,
  AgentPollDelivery,
  AgentResultRequest,
  AgentTarget,
} from '../src/bridge/protocol';

const PREFIX = '/__agent';
const COMMAND_BODY_LIMIT = 4 * 1024 * 1024;
const RESULT_BODY_LIMIT = 64 * 1024 * 1024;
const POLL_WAIT_DEFAULT = 20_000;
const POLL_WAIT_MAX = 30_000;
const COMMAND_TIMEOUT_DEFAULT = 30_000;
const COMMAND_TIMEOUT_MAX = 180_000;
const CLIENT_STALE_MS = 120_000;
const CLIENT_CONNECTED_MS = 30_000;
const COMMAND_TYPES = new Set(['ping', 'exec', 'inspect', 'reset', 'shot', 'export']);

interface WaitingPoll {
  res: ServerResponse;
  timer: NodeJS.Timeout;
}

interface ClientState {
  id: string;
  kind: AgentClientKind;
  lastSeen: number;
  waiting: WaitingPoll | null;
}

interface PendingCommand {
  id: string;
  command: AgentCommand;
  target: AgentTarget;
  timer: NodeJS.Timeout;
  state: 'queued' | 'delivered' | 'done';
  clientId?: string;
  clientKind?: AgentClientKind;
  resolve: (outcome: { status: number; body: AgentCommandResponse }) => void;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(payload);
}

function sendNoContent(res: ServerResponse): void {
  if (res.writableEnded) return;
  res.statusCode = 204;
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        fail(new Error('Request body is too large.'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (error) => fail(error));
  });
}

async function readJson<T>(req: IncomingMessage, limit: number): Promise<T> {
  const raw = await readBody(req, limit);
  if (!raw.trim()) throw new Error('Request body is empty.');
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('Request body is not valid JSON.');
  }
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function parseTarget(value: unknown): AgentTarget {
  return value === 'interactive' || value === 'headless' ? value : 'auto';
}

function parseKind(value: string | null): AgentClientKind {
  return value === 'headless' ? 'headless' : 'interactive';
}

function isAgentCommand(value: unknown): value is AgentCommand {
  if (!value || typeof value !== 'object') return false;
  const type = (value as { type?: unknown }).type;
  return typeof type === 'string' && COMMAND_TYPES.has(type);
}

/**
 * Local dev-server agent bridge: long-poll endpoints that connect CLI or HTTP
 * clients to a browser running the studio. Only mounted by `vite dev`.
 */
export function agentBridgePlugin(): Plugin {
  return {
    name: 'interdimensional-agent-bridge',
    apply: 'serve',
    configureServer(server) {
      const clients = new Map<string, ClientState>();
      const queue: PendingCommand[] = [];
      const pending = new Map<string, PendingCommand>();

      const pruneClients = (): void => {
        const now = Date.now();
        for (const [id, client] of clients) {
          if (!client.waiting && now - client.lastSeen > CLIENT_STALE_MS) clients.delete(id);
        }
      };

      const pickClient = (target: AgentTarget): ClientState | null => {
        const now = Date.now();
        const candidates = [...clients.values()].filter(
          (client) => client.waiting !== null && now - client.lastSeen < CLIENT_CONNECTED_MS,
        );
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => {
          const aInteractive = a.kind === 'interactive' ? 1 : 0;
          const bInteractive = b.kind === 'interactive' ? 1 : 0;
          if (aInteractive !== bInteractive) return bInteractive - aInteractive;
          return b.lastSeen - a.lastSeen;
        });
        if (target === 'interactive') return candidates.find((c) => c.kind === 'interactive') ?? null;
        if (target === 'headless') return candidates.find((c) => c.kind === 'headless') ?? null;
        return candidates[0];
      };

      const deliverQueued = (): void => {
        for (let index = 0; index < queue.length; ) {
          const item = queue[index];
          const client = pickClient(item.target);
          if (!client || !client.waiting) {
            index++;
            continue;
          }
          const poll = client.waiting;
          client.waiting = null;
          client.lastSeen = Date.now();
          clearTimeout(poll.timer);
          queue.splice(index, 1);
          item.state = 'delivered';
          item.clientId = client.id;
          item.clientKind = client.kind;
          const delivery: AgentPollDelivery = { id: item.id, command: item.command };
          sendJson(poll.res, 200, delivery);
        }
      };

      const finish = (
        item: PendingCommand,
        status: number,
        body: Omit<AgentCommandResponse, 'id'>,
      ): void => {
        if (item.state === 'done') return;
        item.state = 'done';
        clearTimeout(item.timer);
        pending.delete(item.id);
        const queuedIndex = queue.indexOf(item);
        if (queuedIndex >= 0) queue.splice(queuedIndex, 1);
        item.resolve({ status, body: { id: item.id, ...body } });
      };

      const health = (): AgentHealth => {
        pruneClients();
        const now = Date.now();
        const summary: AgentClientSummary[] = [...clients.values()].map((client) => ({
          id: client.id,
          kind: client.kind,
          connected: Boolean(client.waiting) || now - client.lastSeen < CLIENT_CONNECTED_MS,
          waiting: Boolean(client.waiting),
          lastSeen: client.lastSeen,
        }));
        return {
          ok: true,
          name: 'interdimensional3JS agent bridge',
          clients: summary,
          interactive: summary.filter((client) => client.kind === 'interactive' && client.connected).length,
          headless: summary.filter((client) => client.kind === 'headless' && client.connected).length,
        };
      };

      const handle = async (
        req: IncomingMessage,
        res: ServerResponse,
        url: URL,
      ): Promise<void> => {
        const route = url.pathname.slice(PREFIX.length);

        if (route === '/health' && req.method === 'GET') {
          sendJson(res, 200, health());
          return;
        }

        if (route === '/poll' && req.method === 'GET') {
          const id = (url.searchParams.get('clientId') ?? '').trim() || randomUUID();
          const kind = parseKind(url.searchParams.get('kind'));
          const waitMs = clampNumber(
            Number(url.searchParams.get('wait')),
            POLL_WAIT_DEFAULT,
            1000,
            POLL_WAIT_MAX,
          );
          const existing = clients.get(id);
          if (existing?.waiting) {
            clearTimeout(existing.waiting.timer);
            sendNoContent(existing.waiting.res);
            existing.waiting = null;
          }
          const client: ClientState = existing ?? { id, kind, lastSeen: Date.now(), waiting: null };
          client.kind = kind;
          client.lastSeen = Date.now();
          clients.set(id, client);

          const timer = setTimeout(() => {
            if (client.waiting?.res !== res) return;
            client.waiting = null;
            client.lastSeen = Date.now();
            sendNoContent(res);
          }, waitMs);
          client.waiting = { res, timer };
          res.on('close', () => {
            if (client.waiting?.res === res) {
              clearTimeout(timer);
              client.waiting = null;
              clients.delete(id);
            }
          });
          deliverQueued();
          return;
        }

        if (route === '/result' && req.method === 'POST') {
          let payload: AgentResultRequest;
          try {
            payload = await readJson<AgentResultRequest>(req, RESULT_BODY_LIMIT);
          } catch (error) {
            sendJson(res, 400, { ok: false, error: (error as Error).message });
            return;
          }
          if (!payload || typeof payload.id !== 'string') {
            sendJson(res, 400, { ok: false, error: 'Result is missing a command id.' });
            return;
          }
          const item = pending.get(payload.id);
          if (!item) {
            sendJson(res, 404, { ok: false, error: 'Unknown or expired command id.' });
            return;
          }
          if (item.clientId) {
            const client = clients.get(item.clientId);
            if (client) client.lastSeen = Date.now();
          }
          if (payload.ok) {
            finish(item, 200, {
              ok: true,
              clientId: item.clientId,
              clientKind: item.clientKind,
              result: payload.result,
            });
          } else {
            finish(item, 200, {
              ok: false,
              clientId: item.clientId,
              clientKind: item.clientKind,
              error: typeof payload.error === 'string' && payload.error ? payload.error : 'Command failed.',
            });
          }
          sendJson(res, 200, { ok: true });
          return;
        }

        if (route === '/command' && req.method === 'POST') {
          let request: AgentCommandRequest;
          try {
            request = await readJson<AgentCommandRequest>(req, COMMAND_BODY_LIMIT);
          } catch (error) {
            sendJson(res, 400, { ok: false, error: (error as Error).message });
            return;
          }
          if (!isAgentCommand(request?.command)) {
            sendJson(res, 400, { ok: false, error: 'Request is missing a valid command.' });
            return;
          }
          const target = parseTarget(request.target);
          const timeoutMs = clampNumber(request.timeoutMs, COMMAND_TIMEOUT_DEFAULT, 1000, COMMAND_TIMEOUT_MAX);
          const id = randomUUID();

          const outcome = await new Promise<{ status: number; body: AgentCommandResponse }>((resolve) => {
            const item: PendingCommand = {
              id,
              command: request.command,
              target,
              state: 'queued',
              timer: setTimeout(() => {
                finish(item, 504, {
                  ok: false,
                  error: `Timed out after ${timeoutMs} ms waiting for a studio client to respond.`,
                });
              }, timeoutMs),
              resolve,
            };
            pending.set(id, item);
            queue.push(item);
            deliverQueued();
          });
          sendJson(res, outcome.status, outcome.body);
          return;
        }

        sendJson(res, 404, { ok: false, error: `Unknown agent endpoint: ${url.pathname}` });
      };

      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? '/';
        if (!rawUrl.startsWith(PREFIX)) {
          next();
          return;
        }
        const url = new URL(rawUrl, 'http://127.0.0.1');
        void handle(req, res, url).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          if (!res.headersSent) sendJson(res, 500, { ok: false, error: message });
          else if (!res.writableEnded) res.end();
        });
      });

      server.httpServer?.once('close', () => {
        for (const client of clients.values()) {
          if (client.waiting) {
            clearTimeout(client.waiting.timer);
            sendNoContent(client.waiting.res);
            client.waiting = null;
          }
        }
        for (const item of [...pending.values()]) {
          finish(item, 503, { ok: false, error: 'Studio dev server is shutting down.' });
        }
      });
    },
  };
}
