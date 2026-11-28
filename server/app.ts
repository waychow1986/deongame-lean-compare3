import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import type pg from 'pg';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import type { Game, UserSelf } from '../shared/types.js';
import { AuthStore } from './auth.js';
import { AppError, E } from './errors.js';
import { Hub, type Persistence, type Room, type TestSetup } from './hub.js';
import { validateTestSetup } from './testSetup.js';

export interface AppOptions { pool: pg.Pool; webRoot?: string; logLevel?: string }

declare module 'fastify' {
  interface FastifyRequest { user?: UserSelf; sid?: string }
}

function parseCookies(h: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (h ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; hub: Hub }> {
  const { pool } = opts;
  const app = Fastify({
    bodyLimit: 64 * 1024,
    logger: {
      level: opts.logLevel ?? process.env.LOG_LEVEL ?? 'info',
      formatters: { level: (label) => ({ level: label }) },
      serializers: {
        req: (req) => ({ method: req.method, url: req.routeOptions?.url ?? '' }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    },
  });
  const auth = new AuthStore(pool);

  const db: Persistence = {
    async settleXiangqi(winnerId, loserId, participants) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const before = new Map<number, number>();
        const after = new Map<number, number>();
        for (const id of participants) {
          const r = await c.query<{ score: number }>('SELECT score FROM users WHERE id = $1 FOR UPDATE', [id]);
          if (r.rows[0]) { before.set(id, r.rows[0].score); after.set(id, r.rows[0].score); }
        }
        if (winnerId !== null) {
          const r = await c.query<{ score: number }>('UPDATE users SET score = score + 10 WHERE id = $1 RETURNING score', [winnerId]);
          if (r.rows[0]) after.set(winnerId, r.rows[0].score);
        }
        if (loserId !== null) {
          const r = await c.query<{ score: number }>('UPDATE users SET score = GREATEST(score - 10, 0) WHERE id = $1 RETURNING score', [loserId]);
          if (r.rows[0]) after.set(loserId, r.rows[0].score);
        }
        await c.query('COMMIT');
        app.log.info({ event: 'xiangqi-settled', winnerId, loserId }, 'xiangqi settled');
        return participants.filter((id) => before.has(id)).map((id) => ({ userId: id, before: before.get(id)!, after: after.get(id)! }));
      } catch (err) {
        await c.query('ROLLBACK').catch(() => undefined);
        app.log.error({ err }, 'xiangqi settlement failed');
        throw err;
      } finally {
        c.release();
      }
    },
    async addChips(deltas) {
      if (!deltas.length) return;
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        for (const d of deltas) await c.query('UPDATE users SET chips = chips + $2 WHERE id = $1', [d.userId, d.delta]);
        await c.query('COMMIT');
        app.log.info({ event: 'poker-settled', deltas }, 'poker settled');
      } catch (err) {
        await c.query('ROLLBACK').catch(() => undefined);
        app.log.error({ err }, 'poker settlement failed');
        throw err;
      } finally {
        c.release();
      }
    },
    async chipsOf(userId) {
      const r = await pool.query<{ chips: string }>('SELECT chips FROM users WHERE id = $1', [userId]);
      return Number(r.rows[0]?.chips ?? 0);
    },
  };

  // ---------- WebSocket 连接表 ----------
  const sockets = new Map<number, Set<WebSocket>>();
  const lobbySubs = new Map<WebSocket, Game>();
  const send = (ws: WebSocket, msg: unknown) => { try { ws.send(JSON.stringify(msg)); } catch { /* ignore */ } };

  const hub: Hub = new Hub(db, {
    roomChanged(room: Room) {
      const ids = new Set<number>([...room.members.map((m) => m.userId).filter((v): v is number => v !== null), ...room.formerMembers]);
      for (const id of ids) for (const ws of sockets.get(id) ?? []) send(ws, { type: 'room', state: hub.view(room, id) });
    },
    lobbyChanged(game: Game) {
      const rooms = hub.lobby(game);
      for (const [ws, g] of lobbySubs) if (g === game) send(ws, { type: 'lobby', game, version: hub.lobbyVersion, rooms });
    },
    userChanged(userId: number) {
      void auth.getUser(userId).then((u) => { if (u) for (const ws of sockets.get(userId) ?? []) send(ws, { type: 'me', user: u }); });
    },
    roomClosed(userIds, roomId, reason) {
      for (const id of userIds) for (const ws of sockets.get(id) ?? []) send(ws, { type: 'room-closed', roomId, reason });
    },
  });
  const sweeper = setInterval(() => hub.sweep(), 2000);
  sweeper.unref();
  app.addHook('onClose', async () => clearInterval(sweeper));

  // ---------- 测试造数开关（TD-014，缓存 5 秒） ----------
  let hookCache: { at: number; on: boolean } | null = null;
  const hooksEnabled = async (): Promise<boolean> => {
    if (hookCache && Date.now() - hookCache.at < 5000) return hookCache.on;
    const r = await pool.query<{ value: string }>("SELECT value FROM app_flags WHERE key = 'test_hooks_enabled'");
    hookCache = { at: Date.now(), on: r.rows[0]?.value === 'true' };
    return hookCache.on;
  };

  // ---------- 通用 ----------
  app.setErrorHandler((err: Error & { validation?: unknown; statusCode?: number; code?: string }, _req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, ...err.extra } });
    }
    if (err.validation) return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: '请求内容不正确' } });
    if (err.statusCode === 413) return reply.status(413).send({ error: { code: 'PAYLOAD_TOO_LARGE', message: '请求内容过大' } });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: { code: 'VALIDATION_ERROR', message: '请求内容不正确' } });
    app.log.error({ err }, 'unexpected error');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: '服务器出错了，请稍后再试' } });
  });

  const checkOrigin = (req: FastifyRequest) => {
    const origin = req.headers.origin;
    if (!origin) return; // 非浏览器客户端（无 Origin）不视为跨站
    const host = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0].trim() ?? req.headers.host;
    let oh = '';
    try { oh = new URL(origin).host; } catch { throw E.origin(); }
    if (oh !== host && oh !== req.headers.host) throw E.origin();
  };

  app.addHook('preHandler', async (req) => {
    if (req.method === 'POST') checkOrigin(req);
    const sid = parseCookies(req.headers.cookie).sid;
    if (sid && req.url.startsWith('/api/')) {
      const u = await auth.userBySession(sid);
      if (u) { req.user = u; req.sid = sid; hub.touch(u.id); }
    }
  });

  const requireUser = (req: FastifyRequest): UserSelf => { if (!req.user) throw E.unauth(); return req.user; };
  const secure = (req: FastifyRequest) => req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https';
  const setSid = (req: FastifyRequest, reply: FastifyReply, token: string) => {
    reply.header('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}${secure(req) ? '; Secure' : ''}`);
  };

  app.get('/healthz', async (_req, reply) => {
    try { await pool.query('SELECT 1'); return { status: 'ok' }; } catch {
      app.log.warn({ event: 'db-unavailable' }, 'database unavailable');
      return reply.status(503).send({ status: 'db-unavailable' });
    }
  });

  // ---------- 账号 ----------
  const credsSchema = { body: { type: 'object', additionalProperties: false, properties: { username: { type: 'string' }, password: { type: 'string' } } } };
  const readCreds = (body: unknown) => {
    const b = (body ?? {}) as { username?: string; password?: string };
    const username = (b.username ?? '').trim();
    const password = b.password ?? '';
    const fields: Record<string, string> = {};
    if (!username) fields.username = '请填写用户名';
    if (!password) fields.password = '请填写密码';
    if (Object.keys(fields).length) throw E.validation(Object.values(fields).join('，'), fields);
    return { username, password };
  };

  app.post('/api/auth/register', { schema: credsSchema }, async (req, reply) => {
    const { username, password } = readCreds(req.body);
    const u = await auth.register(username, password);
    if (u === 'taken') throw E.taken();
    setSid(req, reply, await auth.createSession(u.id));
    return reply.status(201).send({ user: u });
  });

  app.post('/api/auth/login', { schema: credsSchema }, async (req, reply) => {
    const { username, password } = readCreds(req.body);
    const u = await auth.login(username, password);
    if (!u) throw E.badCreds();
    setSid(req, reply, await auth.createSession(u.id));
    return { user: u };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.user) hub.leave(req.user.id);
    if (req.sid) await auth.deleteSession(req.sid);
    reply.header('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    return reply.status(204).send();
  });

  app.get('/api/me', async (req) => {
    const u = requireUser(req);
    const rid = hub.userRoom.get(u.id);
    return { user: u, currentRoomId: rid && hub.rooms.has(rid) ? rid : null };
  });

  // ---------- 大厅与房间 ----------
  app.get('/api/rooms', async (req) => {
    requireUser(req);
    const game = (req.query as { game?: string }).game;
    if (game !== 'xiangqi' && game !== 'poker') throw E.validation('请选择游戏', { game: '请选择游戏' });
    return { version: hub.lobbyVersion, rooms: hub.lobby(game) };
  });

  app.post('/api/rooms', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['game'], properties: { game: { enum: ['xiangqi', 'poker'] }, opponent: { enum: ['human', 'bot'] }, testSetup: { type: 'object' } } } },
  }, async (req, reply) => {
    const u = requireUser(req);
    const b = req.body as { game: Game; opponent?: 'human' | 'bot'; testSetup?: TestSetup };
    let ts: TestSetup | null = null;
    if (b.testSetup !== undefined) {
      if (!(await hooksEnabled())) throw E.hooksDisabled();
      ts = validateTestSetup(b.testSetup);
    }
    const room = hub.create(u, b.game, b.opponent, ts);
    return reply.status(201).send({ roomId: room.id, state: hub.view(room, u.id) });
  });

  type IdParams = { Params: { id: string } };
  app.post<IdParams>('/api/rooms/:id/join', async (req) => {
    const u = requireUser(req);
    const room = hub.join(u, req.params.id);
    return { state: hub.view(room, u.id) };
  });

  app.post<IdParams>('/api/rooms/:id/leave', async (req) => {
    const u = requireUser(req);
    const room = hub.leave(u.id, req.params.id);
    return { state: room ? hub.view(room, u.id) : null };
  });

  app.get<IdParams>('/api/rooms/:id/state', async (req) => {
    const u = requireUser(req);
    const room = hub.memberRoom(u.id, req.params.id);
    return { state: hub.view(room, u.id) };
  });

  const sqPattern = '^[a-i][0-9]$';
  app.post<IdParams>('/api/rooms/:id/xiangqi/move', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: { from: { type: 'string', pattern: sqPattern }, to: { type: 'string', pattern: sqPattern } } } },
  }, async (req) => {
    const u = requireUser(req);
    const b = req.body as { from: string; to: string };
    return { state: hub.view(hub.move(u.id, req.params.id, b.from, b.to), u.id) };
  });
  app.post<IdParams>('/api/rooms/:id/xiangqi/resign', async (req) => {
    const u = requireUser(req);
    return { state: hub.view(hub.resign(u.id, req.params.id), u.id) };
  });
  app.post<IdParams>('/api/rooms/:id/xiangqi/offer-draw', async (req) => {
    const u = requireUser(req);
    return { state: hub.view(hub.offerDraw(u.id, req.params.id), u.id) };
  });
  app.post<IdParams>('/api/rooms/:id/xiangqi/respond-draw', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['accept'], properties: { accept: { type: 'boolean' } } } },
  }, async (req) => {
    const u = requireUser(req);
    return { state: hub.view(hub.respondDraw(u.id, req.params.id, (req.body as { accept: boolean }).accept), u.id) };
  });

  app.post<IdParams>('/api/rooms/:id/poker/add-bot', async (req) => {
    const u = requireUser(req);
    return { state: hub.view(hub.addBot(u.id, req.params.id), u.id) };
  });
  app.post<IdParams>('/api/rooms/:id/poker/start', async (req) => {
    const u = requireUser(req);
    return { state: hub.view(hub.start(u.id, req.params.id), u.id) };
  });
  app.post<IdParams>('/api/rooms/:id/poker/action', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['type'], properties: { type: { enum: ['fold', 'check', 'call', 'bet', 'raise', 'allin'] }, amount: { type: 'integer', minimum: 1 } } } },
  }, async (req) => {
    const u = requireUser(req);
    const b = req.body as { type: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'; amount?: number };
    if ((b.type === 'bet' || b.type === 'raise') && !b.amount) throw E.validation('请输入金额', { amount: '请输入金额' });
    return { state: hub.view(hub.pokerAction(u.id, req.params.id, b.type, b.amount), u.id) };
  });

  // ---------- WebSocket ----------
  await app.register(fastifyWebsocket, { options: { maxPayload: 4096 } });
  app.register(async (scope) => {
    scope.get('/ws', { websocket: true }, (socket, req) => {
      const user = req.user;
      if (!user) { socket.close(4401, 'unauthenticated'); return; }
      const set = sockets.get(user.id) ?? new Set();
      set.add(socket);
      sockets.set(user.id, set);
      hub.wsOpen(user.id);
      const rid = hub.userRoom.get(user.id);
      const room = rid ? hub.rooms.get(rid) : undefined;
      if (room) send(socket, { type: 'room', state: hub.view(room, user.id) });
      socket.on('message', (raw: Buffer) => {
        hub.touch(user.id);
        let msg: { type?: string; game?: string };
        try { msg = JSON.parse(raw.toString()); } catch { return; }
        if (msg.type === 'ping') send(socket, { type: 'pong' });
        else if (msg.type === 'subscribe-lobby' && (msg.game === 'xiangqi' || msg.game === 'poker')) {
          lobbySubs.set(socket, msg.game);
          send(socket, { type: 'lobby', game: msg.game, version: hub.lobbyVersion, rooms: hub.lobby(msg.game) });
        } else if (msg.type === 'unsubscribe-lobby') lobbySubs.delete(socket);
      });
      socket.on('close', () => {
        set.delete(socket);
        lobbySubs.delete(socket);
        hub.wsClose(user.id);
      });
    });
  });
  // WebSocket 升级前校验同源与会话
  app.addHook('onRequest', async (req) => {
    if (req.url === '/ws' || req.url.startsWith('/ws?')) {
      checkOrigin(req);
      const sid = parseCookies(req.headers.cookie).sid;
      const u = sid ? await auth.userBySession(sid) : null;
      if (!u) throw E.unauth();
      req.user = u;
    }
  });

  // ---------- 静态网页 ----------
  const webRoot = opts.webRoot ?? join(process.cwd(), 'dist', 'web');
  if (existsSync(webRoot)) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.method !== 'GET') return reply.status(404).send({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
      return reply.sendFile('index.html');
    });
  }

  return { app, hub };
}
