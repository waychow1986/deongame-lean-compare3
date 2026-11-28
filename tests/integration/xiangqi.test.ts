import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, startServer, waitFor, type TestServer } from '../support/server.js';

let s: TestServer;
beforeAll(async () => { s = await startServer(); });
afterAll(async () => { await s.close(); });

async function user(name: string) {
  const c = new Client(s.base);
  const r = await c.post('/api/auth/register', { username: `${s.prefix}${name}`, password: 'pw' });
  return { c, id: r.body.user.id as number, name: `${s.prefix}${name}` };
}
const RED = { a0: 'N', b0: 'R', c0: 'A', d0: 'B', f0: 'B', g0: 'A', h0: 'R', i0: 'N', b2: 'C', h2: 'C', a3: 'P', c3: 'P', e3: 'P', g3: 'P', i3: 'P' };
const BLACK = { a9: 'R', b9: 'N', c9: 'B', d9: 'A', f9: 'A', g9: 'B', h9: 'N', i9: 'R', b7: 'C', h7: 'C', a6: 'P', c6: 'P', e6: 'P', g6: 'P', i6: 'P' };

describe('盲棋联机（AC-2、AC-4、AC-6、AC-8、AC-11）', () => {
  it('建房、列表、加入、走子同步、隐藏信息不下发、认输计分', async () => {
    const a = await user('xa'); const b = await user('xb');
    const cr = await a.c.post('/api/rooms', { game: 'xiangqi', opponent: 'human', testSetup: { xiangqiLayout: { red: RED, black: BLACK } } });
    expect(cr.status).toBe(201);
    const rid = cr.body.roomId;
    const list = await b.c.get('/api/rooms?game=xiangqi');
    expect(list.body.rooms.some((r: any) => r.id === rid && r.hostUsername === a.name && r.playerCount === 1 && r.capacity === 2)).toBe(true);
    const j = await b.c.post(`/api/rooms/${rid}/join`);
    expect(j.status).toBe(200);
    expect(j.body.state.status).toBe('playing');
    expect(j.body.state.members.map((m: any) => m.username)).toEqual([a.name, b.name]);
    expect(j.body.state.xiangqi.mySide).toBe('black');
    // 隐藏信息：盖着的棋子没有 type
    for (const p of j.body.state.xiangqi.pieces) if (!p.revealed) expect(p).not.toHaveProperty('type');
    // 不轮到时走子
    expect((await b.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'b9', to: 'c7' })).body.error.code).toBe('NOT_YOUR_TURN');
    // a0 位置是车位，真实身份为马：只能按车走
    expect((await a.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'a0', to: 'b2' })).status).toBe(422);
    const mv = await a.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'a0', to: 'a2' });
    expect(mv.status).toBe(200);
    const st = (await b.c.get(`/api/rooms/${rid}/state`)).body.state;
    expect(st.xiangqi.pieces.find((p: any) => p.square === 'a2')).toMatchObject({ revealed: true, type: 'N' });
    expect(st.xiangqi.turn).toBe('black');
    const ra = await b.c.post(`/api/rooms/${rid}/xiangqi/resign`);
    expect(ra.body.state.xiangqi.result).toMatchObject({ winner: 'red', reason: 'resign' });
    const done = await waitFor(async () => { const r = (await a.c.get(`/api/rooms/${rid}/state`)).body.state; return r.xiangqi.result.scoreChanges.length === 2 && r; });
    expect(done.xiangqi.result.scoreChanges).toEqual(expect.arrayContaining([{ userId: a.id, before: 1000, after: 1010 }, { userId: b.id, before: 1000, after: 990 }]));
    expect((await a.c.get('/api/me')).body).toMatchObject({ user: { score: 1010 }, currentRoomId: null });
  });

  it('积分最低为 0；将死结束', async () => {
    const a = await user('ma'); const b = await user('mb');
    await s.pool.query('UPDATE users SET score = 5 WHERE id = $1', [b.id]);
    const pos = { turn: 'red', pieces: [
      { square: 'd0', side: 'red', type: 'K', revealed: true }, { square: 'a8', side: 'red', type: 'R', revealed: true }, { square: 'b8', side: 'red', type: 'R', revealed: true },
      { square: 'e9', side: 'black', type: 'K', revealed: true } ] };
    const rid = (await a.c.post('/api/rooms', { game: 'xiangqi', opponent: 'human', testSetup: { xiangqiPosition: pos } })).body.roomId;
    await b.c.post(`/api/rooms/${rid}/join`);
    const r = await a.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'a8', to: 'a9' });
    expect(r.body.state.xiangqi.result).toMatchObject({ winner: 'red', reason: 'checkmate' });
    const st = await waitFor(async () => { const x = (await b.c.get(`/api/rooms/${rid}/state`)).body.state; return x.xiangqi.result.scoreChanges.length === 2 && x; });
    expect(st.xiangqi.result.scoreChanges).toEqual(expect.arrayContaining([{ userId: b.id, before: 5, after: 0 }]));
  });

  it('提和与同意和棋，积分不变；对局中离开按认输', async () => {
    const a = await user('da'); const b = await user('db');
    const rid = (await a.c.post('/api/rooms', { game: 'xiangqi', opponent: 'human' })).body.roomId;
    await b.c.post(`/api/rooms/${rid}/join`);
    expect((await b.c.post('/api/rooms', { game: 'poker' })).body.error.code).toBe('ALREADY_IN_ROOM');
    await a.c.post(`/api/rooms/${rid}/xiangqi/offer-draw`);
    const rj = await b.c.post(`/api/rooms/${rid}/xiangqi/respond-draw`, { accept: false });
    expect(rj.body.state.xiangqi.drawOffer).toBeNull();
    await a.c.post(`/api/rooms/${rid}/xiangqi/offer-draw`);
    const ok = await b.c.post(`/api/rooms/${rid}/xiangqi/respond-draw`, { accept: true });
    expect(ok.body.state.xiangqi.result).toMatchObject({ winner: null, reason: 'draw' });
    const rid2 = (await a.c.post('/api/rooms', { game: 'xiangqi', opponent: 'human' })).body.roomId;
    await b.c.post(`/api/rooms/${rid2}/join`);
    const lv = await a.c.post(`/api/rooms/${rid2}/leave`);
    expect(lv.body.state.xiangqi.result).toMatchObject({ winner: 'black', reason: 'leave' });
    // 已开局的房间无法加入
    const c = await user('dc');
    expect((await c.c.post(`/api/rooms/${rid2}/join`)).body.error.message).toBe('房间已不存在');
  });

  it('人机对局：电脑自动走出合法一步', async () => {
    const a = await user('ba');
    const cr = await a.c.post('/api/rooms', { game: 'xiangqi', opponent: 'bot', testSetup: { fastTimers: true } });
    const rid = cr.body.roomId;
    expect(cr.body.state.status).toBe('playing');
    expect((await a.c.get('/api/rooms?game=xiangqi')).body.rooms.some((r: any) => r.id === rid)).toBe(false);
    await a.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'b0', to: 'c2' });
    const st = await waitFor(async () => { const x = (await a.c.get(`/api/rooms/${rid}/state`)).body.state; return x.xiangqi.turn === 'red' && !x.xiangqi.botThinking && x; });
    expect(st.xiangqi.lastMove.side).toBe('black');
    await a.c.post(`/api/rooms/${rid}/leave`);
  });
});

describe('电脑思考中（公开观察点）', () => {
  it('玩家走子后的响应中 botThinking 为 true，此时玩家不能走子', async () => {
    const a = await user('bt');
    const rid = (await a.c.post('/api/rooms', { game: 'xiangqi', opponent: 'bot' })).body.roomId;
    const r = await a.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'a3', to: 'a4' });
    expect(r.body.state.xiangqi.botThinking).toBe(true);
    expect((await a.c.post(`/api/rooms/${rid}/xiangqi/move`, { from: 'c3', to: 'c4' })).body.error.code).toBe('NOT_YOUR_TURN');
    await a.c.post(`/api/rooms/${rid}/leave`);
  });
});
