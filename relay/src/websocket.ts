// The server's side of WebSocket (RFC 6455), as much as live channels take:
// whole binary messages either way. Node has only the client's.

import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { continuation: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 } as const;

/** Why a socket closes (RFC 6455 §7.4.1). */
export const CLOSE = { normal: 1000, goingAway: 1001, protocol: 1002, unsupported: 1003, policy: 1008, tooLarge: 1009, tryLater: 1013 } as const;

export interface ServerSocket {
  /** Sends a binary message. */
  send(message: Uint8Array): void;
  /** The bytes that wait for the other side to take them. */
  readonly waiting: number;
  close(reason: string, code: number): void;
  onmessage: (message: Uint8Array) => void;
  /** Once, however it ended. */
  onclose: (reason: string) => void;
}

/** What to answer a request to upgrade that isn't one for a WebSocket, or undefined if it is. */
export function refusal(req: IncomingMessage): string | undefined {
  const { upgrade, 'sec-websocket-key': key, 'sec-websocket-version': version } = req.headers;
  if (req.method !== 'GET' || upgrade?.toLowerCase() !== 'websocket' || !/^[A-Za-z0-9+/]{22}==$/.test(key ?? '')) return '400 Bad Request';
  return version === '13' ? undefined : '426 Upgrade Required\r\nSec-WebSocket-Version: 13';
}

function frame(op: number, payload: Uint8Array): Buffer {
  const n = payload.length;
  const head = Buffer.alloc(n < 126 ? 2 : n < 65_536 ? 4 : 10);
  head[0] = 0x80 | op;
  if (n < 126) head[1] = n;
  else if (n < 65_536) {
    head[1] = 126;
    head.writeUInt16BE(n, 2);
  } else {
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, payload]);
}

/**
 * Accepts a WebSocket that `refusal` had nothing against. It pings every
 * `heartbeat` milliseconds, and ends if nothing at all came since the last.
 */
export function accept(req: IncomingMessage, socket: Socket, head: Buffer, o: { maxMessage: number; heartbeat: number }): ServerSocket {
  const answer = createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
  socket.setNoDelay(true);
  socket.setTimeout(0);
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`);

  let ended = false;
  let closing = false;
  let alive = true;
  let buffer: Buffer = Buffer.alloc(0);
  let parts: Buffer[] | undefined;
  let size = 0;

  const ws: ServerSocket = {
    send(message) {
      if (!closing && !ended) socket.write(frame(OP.binary, message));
    },
    get waiting() {
      return socket.writableLength;
    },
    close(reason, code) {
      if (closing || ended) return;
      closing = true;
      const payload = Buffer.concat([Buffer.of(code >> 8, code & 255), Buffer.from(reason)]);
      socket.end(frame(OP.close, payload));
      // It needn't wait for whoever doesn't answer.
      setTimeout(() => socket.destroy(), 1_000).unref();
    },
    onmessage: () => {},
    onclose: () => {},
  };

  const end = () => {
    if (ended) return;
    ended = true;
    clearInterval(beat);
    socket.destroy();
    ws.onclose('');
  };
  const beat = setInterval(() => {
    if (!alive) return end();
    alive = false;
    if (!closing) socket.write(frame(OP.ping, Buffer.alloc(0)));
  }, o.heartbeat);
  beat.unref();

  /** Takes one frame off the buffer, if it's whole. */
  function step(): boolean {
    if (buffer.length < 2) return false;
    const [first, second] = [buffer[0]!, buffer[1]!];
    const fin = (first & 0x80) !== 0;
    const op = first & 0x0f;
    let length = second & 0x7f;
    // No extension was agreed on, and clients mask all they send.
    if (first & 0x70 || !(second & 0x80)) return broken(CLOSE.protocol);
    if (op >= 8 && (!fin || length > 125)) return broken(CLOSE.protocol);
    let at = 2;
    if (length === 126) {
      if (buffer.length < 4) return false;
      length = buffer.readUInt16BE(2);
      at = 4;
    } else if (length === 127) {
      if (buffer.length < 10) return false;
      length = Number(buffer.readBigUInt64BE(2));
      at = 10;
    }
    if (op < 8 && size + length > o.maxMessage) return broken(CLOSE.tooLarge);
    if (buffer.length < at + 4 + length) return false;
    const mask = buffer.subarray(at, at + 4);
    const payload = Buffer.from(buffer.subarray(at + 4, at + 4 + length));
    for (let i = 0; i < length; i++) payload[i]! ^= mask[i & 3]!;
    buffer = buffer.subarray(at + 4 + length);

    if (op === OP.close) {
      ws.close('', CLOSE.normal);
      return false;
    }
    if (op === OP.ping) {
      if (!closing) socket.write(frame(OP.pong, payload));
      return true;
    }
    if (op === OP.pong) return true;
    if (op === OP.text) return broken(CLOSE.unsupported);
    if (op === OP.binary ? parts !== undefined : op !== OP.continuation || parts === undefined) return broken(CLOSE.protocol);
    parts ??= [];
    parts.push(payload);
    size += length;
    if (fin) {
      const message = parts.length === 1 ? parts[0]! : Buffer.concat(parts);
      parts = undefined;
      size = 0;
      ws.onmessage(message);
    }
    return true;
  }

  function broken(code: number): false {
    ws.close('', code);
    return false;
  }

  const take = (chunk: Buffer) => {
    if (closing || ended) return;
    alive = true;
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    while (!closing && !ended && step());
  };
  socket.on('data', take);
  socket.on('error', end);
  socket.on('end', end);
  socket.on('close', end);
  // Once whoever accepts it has said what to do with what came already.
  if (head.length > 0) queueMicrotask(() => take(head));
  return ws;
}
