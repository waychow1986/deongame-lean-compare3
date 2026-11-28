import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Client, startServer, waitFor, type TestServer } from '../support/server.js';

let s: TestServer;
beforeAll(async () => { s = await startServer(); });
afterAll(async () => { await s.close(); });

async function user(name: string) {
  const c = new Client(s.base);
  const r = await c.post('/api/auth/register', { username: `${s.prefix}${name}`, password: 'pw' });
  return { c, id: r.body.user.id as number };
}

function connect(c: Client): Promise<{ ws: WebSocket; msgs: any[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(s.base.replace('http', 'ws') + '/ws', { headers: { cookie: c.cookie, origin: s.base } });
    const msgs: any[] = [];
    ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
    ws.on('open', () => resolve({ ws, msgs }));
    ws.on('error', reject);
  });
}

describe('实时推送与断线（FR-012、FR-034、FR-060）', () => {
  it('大厅订阅收到新房间；房间推送不含暗子身份；断线后对方看到断线，重连后回到对局', async () => {
    const a = await user('wa'); const b = await user('wb');
    const lb = await connect(b.c);
    lb.ws.send(JSON.stringify({ type: 'subscribe-lobby', game: 'xiangqi' }));
    const rid = (await a.c.post('/api/rooms', { game: 'xiangqi', opponent: 'human' })).body.roomId;
    await waitFor(async () => lb.msgs.some((m) => m.type === 'lobby' && m.rooms.some((r: any) => r.id === rid)));
    await b.c.post(`/api/rooms/${rid}/join`);
    await a.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'a3', to: 'a4' });
    await waitFor(async () => lb.msgs.some((m) => m.type === 'room' && m.state.xiangqi.lastMove));
    for (const m of lb.msgs.filter((x) => x.type === 'room')) for (const p of m.state.xiangqi.pieces) if (!p.revealed) expect(p.type).toBeUndefined();
    lb.ws.close();
    // b 断线（无连接、无请求超过 10 秒的轮询窗口也视为断线；关闭 WebSocket 立即视为断线）
    const st = await waitFor(async () => {
      s.hub['lastSeen'].set(b.id, 0);
      const x = (await a.c.get(`/api/rooms/${rid}/state`)).body.state;
      return x.xiangqi.black.connected === false && x;
    });
    expect(st.xiangqi.black.connected).toBe(false);
    expect(st.status).toBe('playing');
    // 重新登录后回到对局
    const again = new Client(s.base);
    await again.post('/api/auth/login', { username: `${s.prefix}wb`, password: 'pw' });
    expect((await again.get('/api/me')).body.currentRoomId).toBe(rid);
    expect((await a.c.get(`/api/rooms/${rid}/state`)).body.state.xiangqi.black.connected).toBe(true);
    await a.c.post(`/api/rooms/${rid}/xiangqi/resign`);
  });

  it('跨站 WebSocket 升级被拒绝', async () => {
    const a = await user('wx');
    await expect(new Promise((resolve, reject) => {
      const ws = new WebSocket(s.base.replace('http', 'ws') + '/ws', { headers: { cookie: a.c.cookie, origin: 'http://evil.example' } });
      ws.on('open', () => resolve('open'));
      ws.on('error', reject);
      ws.on('unexpected-response', (_req, res) => reject(new Error(String(res.statusCode))));
    })).rejects.toThrow('403');
  });
});
