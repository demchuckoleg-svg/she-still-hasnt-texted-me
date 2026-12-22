import type { ClientMessage, ServerMessage } from '../../shared/net/protocol';
import { TICK_RATE } from '../../shared/sim/types';
import { Room, type Connection } from '../../server/room';

export interface TransportEvents {
  message(m: ServerMessage): void;
  snapshot(bytes: Uint8Array): void;
  closed(): void;
}

/** How the game talks to a room. Swapping this is all it takes to move off WebSockets. */
export interface Transport {
  send(m: ClientMessage): void;
  sendInput(bytes: Uint8Array<ArrayBuffer>): void;
  close(): void;
}

export function openSocket(events: TransportEvents, onOpen: () => void): Transport {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';
  let closed = false;
  const finish = () => {
    if (!closed) events.closed();
    closed = true;
  };
  ws.onopen = onOpen;
  ws.onmessage = (e) => {
    if (closed) return;
    if (typeof e.data === 'string') events.message(JSON.parse(e.data));
    else events.snapshot(new Uint8Array(e.data));
  };
  ws.onclose = finish;
  return {
    send: (m) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m)),
    sendInput: (b) => ws.readyState === WebSocket.OPEN && ws.send(b),
    close: () => {
      closed = true;
      ws.close();
    },
  };
}

/** Runs a whole room inside this tab, for practice without a server. */
export function openPractice(events: TransportEvents, name: string, chassis: string): Transport {
  const room = new Room('SOLO', () => Math.floor(Math.random() * 2 ** 31));
  let open = true;
  const later = (fn: () => void) => queueMicrotask(() => open && fn());
  const conn: Connection = {
    send: (d) => later(() => (typeof d === 'string' ? events.message(JSON.parse(d)) : events.snapshot(d))),
    backlog: () => 0,
    close: () => {},
  };
  const slot = room.join(conn, name, chassis)!;
  let next = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    // A hidden tab pauses instead of catching up.
    if (now - next > 250) next = now;
    while (next <= now) {
      next += 1000 / TICK_RATE;
      room.step();
    }
  }, 4);
  return {
    send: (m) => void room.onMessage(slot, m),
    sendInput: (b) => room.onInput(slot, b),
    close: () => {
      open = false;
      clearInterval(timer);
    },
  };
}
