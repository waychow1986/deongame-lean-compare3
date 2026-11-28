import { useEffect, useRef, useState } from 'react';
import type { Game, LobbyRoom, RoomView, UserSelf } from '../../shared/types';

export class ApiFailure extends Error {
  constructor(public status: number, public code: string, message: string, public body: Record<string, unknown> = {}) { super(message); }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiFailure(0, 'NETWORK', '网络连接失败，请稍后再试');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch { /* ignore */ }
  if (!res.ok) {
    const err = (data.error ?? {}) as { code?: string; message?: string };
    throw new ApiFailure(res.status, err.code ?? 'INTERNAL', err.message ?? '服务器出错了，请稍后再试', err as Record<string, unknown>);
  }
  return data as T;
}

type Msg =
  | { type: 'lobby'; game: Game; version: number; rooms: LobbyRoom[] }
  | { type: 'room'; state: RoomView }
  | { type: 'me'; user: UserSelf }
  | { type: 'room-closed'; roomId: string; reason: string }
  | { type: 'pong' };

/**
 * 实时通道：优先 WebSocket；5 秒内连不上或连续断开 3 次时改为每秒轮询，并每 15 秒重试 WebSocket（TD-005）。
 */
export function useLive(opts: { lobbyGame?: Game; roomId?: string; onMsg: (m: Msg) => void }): 'websocket' | 'polling' | 'connecting' {
  const [transport, setTransport] = useState<'websocket' | 'polling' | 'connecting'>('connecting');
  const cb = useRef(opts.onMsg);
  cb.current = opts.onMsg;
  const { lobbyGame, roomId } = opts;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let fails = 0;
    let pollTimer: number | undefined;
    let pingTimer: number | undefined;
    let retryTimer: number | undefined;
    let lobbyVersion = -1;
    let roomVersion = -1;

    const poll = async () => {
      try {
        if (lobbyGame) {
          const r = await api<{ version: number; rooms: LobbyRoom[] }>('GET', `/api/rooms?game=${lobbyGame}`);
          if (r.version !== lobbyVersion) { lobbyVersion = r.version; cb.current({ type: 'lobby', game: lobbyGame, version: r.version, rooms: r.rooms }); }
          const me = await api<{ user: UserSelf }>('GET', '/api/me');
          cb.current({ type: 'me', user: me.user });
        }
        if (roomId) {
          const r = await api<{ state: RoomView }>('GET', `/api/rooms/${roomId}/state`);
          if (r.state.version !== roomVersion) { roomVersion = r.state.version; cb.current({ type: 'room', state: r.state }); }
        }
      } catch (e) {
        if (e instanceof ApiFailure && e.status === 404 && roomId) cb.current({ type: 'room-closed', roomId, reason: 'empty' });
      }
    };
    const startPolling = () => {
      if (closed || pollTimer) return;
      setTransport('polling');
      pollTimer = window.setInterval(poll, 1000);
      void poll();
      retryTimer = window.setTimeout(() => { if (!closed) { fails = 0; connect(); } }, 15000);
    };
    const stopPolling = () => { if (pollTimer) window.clearInterval(pollTimer); pollTimer = undefined; };

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const sock = new WebSocket(`${proto}://${location.host}/ws`);
      ws = sock;
      let opened = false;
      const openTimeout = window.setTimeout(() => { if (!opened) { sock.close(); } }, 5000);
      sock.onopen = () => {
        opened = true;
        window.clearTimeout(openTimeout);
        fails = 0;
        stopPolling();
        setTransport('websocket');
        if (lobbyGame) sock.send(JSON.stringify({ type: 'subscribe-lobby', game: lobbyGame }));
        if (roomId) void poll();
        pingTimer = window.setInterval(() => sock.readyState === 1 && sock.send(JSON.stringify({ type: 'ping' })), 20000);
      };
      sock.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data as string) as Msg;
          if (m.type === 'room') { if (roomId && m.state.id !== roomId) return; roomVersion = m.state.version; }
          cb.current(m);
        } catch { /* ignore */ }
      };
      sock.onclose = () => {
        window.clearTimeout(openTimeout);
        if (pingTimer) window.clearInterval(pingTimer);
        if (closed) return;
        fails++;
        if (!opened || fails >= 3) startPolling();
        else window.setTimeout(() => !closed && connect(), [1000, 2000, 5000][Math.min(fails - 1, 2)]);
      };
    };
    connect();
    if (roomId || lobbyGame) void poll();
    return () => {
      closed = true;
      stopPolling();
      if (retryTimer) window.clearTimeout(retryTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      ws?.close();
    };
  }, [lobbyGame, roomId]);

  return transport;
}
