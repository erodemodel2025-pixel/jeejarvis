/**
 * JEE JARVIS 2.0 — Pure Node RFC-6455 WebSocket & SSE Cross-Device Sync Hub
 *
 * Implements zero-dependency RFC-6455 WebSocket upgrade handshake, frame encode/decode,
 * ping/pong keepalive, cookie/token session verification on /ws/sync, plus SSE fallback
 * fan-out per authenticated accountId.
 */

import crypto from 'crypto';
import type http from 'http';
import type net from 'net';
import type express from 'express';
import type { SyncEventRecord } from '../types';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export interface SyncSessionIdentity {
  accountId: string;
  email: string;
  displayName: string;
  deviceId: string | null;
}

interface WsClient {
  socket: net.Socket;
  userId: string;
  deviceId: string | null;
  buffer: Buffer;
  alive: boolean;
}

interface SseClient {
  res: express.Response;
  userId: string;
  deviceId: string | null;
}

const wsClientsByUser = new Map<string, Set<WsClient>>();
const sseClientsByUser = new Map<string, Set<SseClient>>();

function encodeWsFrame(opcode: number, payloadBuf: Buffer): Buffer {
  const len = payloadBuf.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendWsJson(client: WsClient, data: unknown): void {
  if (client.socket.destroyed || !client.socket.writable) return;
  try {
    const payload = Buffer.from(JSON.stringify(data), 'utf8');
    client.socket.write(encodeWsFrame(0x1, payload));
  } catch {
    // ignore broken pipe
  }
}

function parseWsFrames(client: WsClient, onText: (text: string) => void, onClose: () => void): void {
  let buf = client.buffer;
  while (buf.length >= 2) {
    const b0 = buf[0];
    const b1 = buf[1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let offset = 2;

    if (payloadLen === 126) {
      if (buf.length < 4) break;
      payloadLen = buf.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      if (buf.length < 10) break;
      const bigLen = Number(buf.readBigUInt64BE(2));
      if (!Number.isFinite(bigLen) || bigLen > 2_000_000) {
        onClose();
        return;
      }
      payloadLen = bigLen;
      offset = 10;
    }

    const maskLen = masked ? 4 : 0;
    if (buf.length < offset + maskLen + payloadLen) break;

    let payload = buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
    if (masked) {
      const mask = buf.subarray(offset, offset + 4);
      const unmasked = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        unmasked[i] = payload[i] ^ mask[i & 3];
      }
      payload = unmasked;
    }

    buf = buf.subarray(offset + maskLen + payloadLen);

    if (opcode === 0x8) {
      try {
        client.socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
      } catch {
        // ignore
      }
      onClose();
      return;
    }
    if (opcode === 0x9) {
      // Ping -> Pong
      try {
        client.socket.write(encodeWsFrame(0xa, payload));
      } catch {
        // ignore
      }
      continue;
    }
    if (opcode === 0xa) {
      client.alive = true;
      continue;
    }
    if (opcode === 0x1) {
      client.alive = true;
      onText(payload.toString('utf8'));
    }
  }
  client.buffer = buf;
}

export function registerSseSyncClient(
  userId: string,
  res: express.Response,
  deviceId: string | null = null
): () => void {
  const client: SseClient = { res, userId, deviceId };
  let set = sseClientsByUser.get(userId);
  if (!set) {
    set = new Set();
    sseClientsByUser.set(userId, set);
  }
  set.add(client);

  return () => {
    const group = sseClientsByUser.get(userId);
    if (group) {
      group.delete(client);
      if (group.size === 0) sseClientsByUser.delete(userId);
    }
  };
}

export function broadcastSyncEvent(userId: string, event: SyncEventRecord, excludeDeviceId?: string | null): void {
  const wsGroup = wsClientsByUser.get(userId);
  if (wsGroup) {
    for (const c of wsGroup) {
      if (excludeDeviceId && c.deviceId && c.deviceId === excludeDeviceId) continue;
      sendWsJson(c, { type: 'sync_event', event });
    }
  }

  const sseGroup = sseClientsByUser.get(userId);
  if (sseGroup) {
    const frame = `event: sync_event\ndata: ${JSON.stringify({ type: 'sync_event', event })}\n\n`;
    for (const c of sseGroup) {
      if (excludeDeviceId && c.deviceId && c.deviceId === excludeDeviceId) continue;
      try {
        c.res.write(frame);
      } catch {
        // ignore dropped SSE socket
      }
    }
  }
}

export function attachSyncWebSocketServer(
  httpServer: http.Server,
  options: {
    resolveSession: (req: http.IncomingMessage) => SyncSessionIdentity | null;
  }
): () => void {
  const onUpgrade = (req: http.IncomingMessage, socket: net.Socket) => {
    const urlPath = String(req.url || '').split('?')[0];
    if (urlPath !== '/ws/sync') {
      return;
    }

    const session = options.resolveSession(req);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    if (!key || typeof key !== 'string') {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto.createHash('sha1').update(`${key.trim()}${WS_MAGIC_GUID}`).digest('base64');
    const parsedUrl = new URL(req.url || '/ws/sync', 'http://localhost');
    const deviceId = parsedUrl.searchParams.get('deviceId') || session.deviceId || null;

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n')
    );

    const client: WsClient = {
      socket,
      userId: session.accountId,
      deviceId,
      buffer: Buffer.alloc(0),
      alive: true,
    };

    let group = wsClientsByUser.get(session.accountId);
    if (!group) {
      group = new Set();
      wsClientsByUser.set(session.accountId, group);
    }
    group.add(client);

    const cleanup = () => {
      const g = wsClientsByUser.get(session.accountId);
      if (g) {
        g.delete(client);
        if (g.size === 0) wsClientsByUser.delete(session.accountId);
      }
      if (!socket.destroyed) socket.destroy();
    };

    sendWsJson(client, {
      type: 'connected',
      accountId: session.accountId,
      deviceId,
      timestamp: new Date().toISOString(),
    });

    socket.on('data', (chunk: Buffer) => {
      client.buffer = Buffer.concat([client.buffer, chunk]);
      parseWsFrames(
        client,
        (text) => {
          try {
            const msg = JSON.parse(text);
            if (msg?.type === 'ping') {
              sendWsJson(client, { type: 'pong', timestamp: new Date().toISOString() });
            }
          } catch {
            // ignore non-json client frames
          }
        },
        cleanup
      );
    });

    socket.on('close', cleanup);
    socket.on('error', cleanup);
  };

  httpServer.on('upgrade', onUpgrade);

  const heartbeat = setInterval(() => {
    for (const group of wsClientsByUser.values()) {
      for (const client of group) {
        if (!client.alive) {
          client.socket.destroy();
          group.delete(client);
          continue;
        }
        client.alive = false;
        try {
          client.socket.write(encodeWsFrame(0x9, Buffer.from('ping')));
        } catch {
          client.socket.destroy();
          group.delete(client);
        }
      }
    }
  }, 25_000);
  heartbeat.unref?.();

  return () => {
    clearInterval(heartbeat);
    httpServer.off('upgrade', onUpgrade);
    for (const group of wsClientsByUser.values()) {
      for (const c of group) {
        c.socket.destroy();
      }
    }
    wsClientsByUser.clear();
  };
}
