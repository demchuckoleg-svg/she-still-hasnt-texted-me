import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  CODE_LENGTH, CODE_LETTERS, INPUT_BYTES, PROTOCOL, type ClientMessage, type ServerMessage,
} from '../shared/net/protocol';
import { TICK_RATE } from '../shared/sim/types';
import { Room, type Connection } from './room';

const MAX_ROOMS = 40;
const EMPTY_ROOM_TICKS = 90 * TICK_RATE;
const MAX_MESSAGE_BYTES = 2048;
/** Inputs come 30 times a second; anything far beyond that is not a player. */
const MAX_MESSAGES_PER_SECOND = 120;
const HEARTBEAT_MS = 10_000;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml',
};

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

export interface GameServer {
  port: number;
  close(): Promise<void>;
}

/** Serves the built game and hosts every room in one process. */
export async function startServer(port: number, clientDir: string, host = '0.0.0.0'): Promise<GameServer> {
  const rooms = new Map<string, Room>();
  let tickMs = 0;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/health') {
      const players = [...rooms.values()].reduce((n, r) => n + r.playerCount, 0);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({
        status: 'ok', rooms: rooms.size, players, tickMs: Number(tickMs.toFixed(2)),
        memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      }));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    let name: string;
    try {
      name = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const file = path.join(clientDir, name === '/' ? 'index.html' : name);
    const info = file.startsWith(clientDir + path.sep) ? await stat(file).catch(() => null) : null;
    if (!info?.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    // Built files have a hash in their name, so only the page itself must be rechecked.
    const cache = name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'content-length': info.size, 'cache-control': cache, 'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MESSAGE_BYTES });
  const alive = new WeakSet<WebSocket>();

  function newCode(): string {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
      if (!rooms.has(code)) return code;
    }
  }

  wss.on('connection', (ws) => {
    let room: Room | null = null;
    let slot = -1;
    let budget = MAX_MESSAGES_PER_SECOND;
    let refilled = Date.now();
    const conn: Connection = {
      send: (data) => {
        if (ws.readyState === ws.OPEN) ws.send(data);
      },
      backlog: () => ws.bufferedAmount,
      close: () => ws.close(4001, 'Opened somewhere else'),
    };
    const fail = (code: Extract<ServerMessage, { t: 'error' }>['code'], text: string) =>
      conn.send(JSON.stringify({ t: 'error', code, text } satisfies ServerMessage));

    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => room?.disconnect(slot, conn));
    ws.on('message', (raw, isBinary) => {
      const now = Date.now();
      budget = Math.min(MAX_MESSAGES_PER_SECOND, budget + ((now - refilled) / 1000) * MAX_MESSAGES_PER_SECOND);
      refilled = now;
      if (--budget < 0) return ws.close(4008, 'Too many messages');
      const bytes = raw as Buffer;
      if (isBinary) {
        if (room && bytes.byteLength === INPUT_BYTES) room.onInput(slot, bytes);
        return;
      }
      let m: ClientMessage;
      try {
        m = JSON.parse(bytes.toString('utf8'));
      } catch {
        return;
      }
      if (!m || typeof m !== 'object') return;
      if (room) {
        if (room.onMessage(slot, m)) room = null;
        return;
      }
      if (m.t !== 'create' && m.t !== 'join' && m.t !== 'resume') return;
      if (m.protocol !== PROTOCOL) return fail('version', 'The game was updated. Reload the page.');
      let target: Room | undefined;
      if (m.t === 'create') {
        if (rooms.size >= MAX_ROOMS) return fail('busy', 'The server is full right now. Try again soon.');
        target = new Room(newCode(), randomSeed);
        rooms.set(target.code, target);
      } else {
        target = rooms.get(String(m.code).toUpperCase());
        if (!target) return fail(m.t === 'resume' ? 'expired' : 'missing', 'No room with that code.');
      }
      const seat = m.t === 'resume' ? target.resume(conn, m.token) : target.join(conn, m.name, m.chassis);
      if (seat === null) return;
      room = target;
      slot = seat;
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);

  // Fixed steps against the wall clock; after a long stall, drop the backlog instead of racing.
  let next = performance.now();
  const loop = setInterval(() => {
    const now = performance.now();
    if (now - next > 250) next = now;
    while (next <= now) {
      next += 1000 / TICK_RATE;
      const start = performance.now();
      for (const [code, room] of rooms) {
        try {
          room.step();
        } catch (err) {
          console.error(`Room ${code} crashed and was closed:`, err);
          rooms.delete(code);
          continue;
        }
        if (room.idleTicks > EMPTY_ROOM_TICKS) rooms.delete(code);
      }
      tickMs += (performance.now() - start - tickMs) * 0.02;
    }
  }, 5);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  return {
    port: typeof address === 'object' && address ? address.port : port,
    close: async () => {
      clearInterval(loop);
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDir = path.resolve(process.env.CLIENT_DIR ?? path.join(here, '../dist'));
  const running = await startServer(Number(process.env.PORT ?? 3001), clientDir, process.env.HOST);
  console.log(`Cogfall is up on port ${running.port}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void running.close().then(() => process.exit(0)));
}
