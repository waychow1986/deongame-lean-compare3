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

describe('德州扑克（AC-2、AC-9、AC-10、AC-11）', () => {
  it('两人一手牌：底牌只自己可见、摊牌按牌型、筹码结算并可为负', async () => {
    const a = await user('pa'); const b = await user('pb');
    await s.pool.query('UPDATE users SET chips = 10 WHERE id = $1', [b.id]);
    // 庄家=座0(a)=小盲先发：a: As Ad；b: 2c 7d；公共牌 Kh 8s 3d 4c 9h
    const deck = ['As', '2c', 'Ad', '7d', 'Kh', '8s', '3d', '4c', '9h'];
    const rid = (await a.c.post('/api/rooms', { game: 'poker', testSetup: { pokerDecks: [deck], fastTimers: true } })).body.roomId;
    const lobby = (await b.c.get('/api/rooms?game=poker')).body.rooms.find((r: any) => r.id === rid);
    expect(lobby).toMatchObject({ playerCount: 1, capacity: 9, status: 'waiting' });
    await b.c.post(`/api/rooms/${rid}/join`);
    expect((await b.c.post(`/api/rooms/${rid}/poker/start`)).body.error.code).toBe('NOT_HOST');
    const st = (await a.c.post(`/api/rooms/${rid}/poker/start`)).body.state;
    expect(st.poker.phase).toBe('preflop');
    expect(st.poker.seats[0].holeCards).toEqual(['As', 'Ad']);
    expect(st.poker.seats[1].holeCards).toBeNull();
    expect(JSON.stringify(st.poker)).not.toContain('"7d"');
    expect(st.poker.toActSeat).toBe(0);
    await a.c.post(`/api/rooms/${rid}/poker/action`, { type: 'raise', amount: 200 });
    const vb = (await b.c.post(`/api/rooms/${rid}/poker/action`, { type: 'call' })).body.state;
    expect(vb.poker.board).toEqual(['Kh', '8s', '3d']);
    expect(vb.poker.seats[1].chips).toBe(-190);
    for (let i = 0; i < 3; i++) {
      await b.c.post(`/api/rooms/${rid}/poker/action`, { type: 'check' });
      await a.c.post(`/api/rooms/${rid}/poker/action`, { type: 'check' });
    }
    const after = await waitFor(async () => { const x = (await b.c.get(`/api/rooms/${rid}/state`)).body.state; return x.poker.lastHandResult && x; });
    expect(after.poker.lastHandResult.winners[0]).toMatchObject({ seat: 0, amount: 400, hand: 'pair' });
    const meB = await waitFor(async () => { const m = (await b.c.get('/api/me')).body.user; return m.chips === -190 && m; });
    expect(meB.chips).toBe(-190);
    // 下一手自动开始，负筹码玩家照常参加
    const next = await waitFor(async () => { const x = (await b.c.get(`/api/rooms/${rid}/state`)).body.state; return x.poker.handNo === 2 && x; });
    expect(next.poker.seats[1].inHand).toBe(true);
    // 超过上限的加注按全下
    const toAct = next.poker.toActSeat;
    const actor = toAct === 0 ? a : b;
    const r = (await actor.c.post(`/api/rooms/${rid}/poker/action`, { type: 'raise', amount: 99999 })).body.state;
    expect(r.poker.seats[toAct].committed).toBe(1000);
    expect(r.poker.seats[toAct].allIn).toBe(true);
    // 离开按弃牌，筹码扣除已投入
    const other = toAct === 0 ? b : a;
    await other.c.post(`/api/rooms/${rid}/leave`);
    expect((await other.c.get('/api/me')).body.currentRoomId).toBeNull();
  });

  it('房主加入电脑玩家补位并开始，电脑自动行动', async () => {
    const a = await user('ba');
    const rid = (await a.c.post('/api/rooms', { game: 'poker', testSetup: { fastTimers: true, seed: 's1' } })).body.roomId;
    expect((await a.c.post(`/api/rooms/${rid}/poker/start`)).body.error.code).toBe('NOT_ENOUGH_PLAYERS');
    const ab = (await a.c.post(`/api/rooms/${rid}/poker/add-bot`)).body.state;
    expect(ab.poker.seats[1]).toMatchObject({ username: '电脑1', isBot: true, chips: 1000 });
    await a.c.post(`/api/rooms/${rid}/poker/start`);
    const st = await waitFor(async () => { const x = (await a.c.get(`/api/rooms/${rid}/state`)).body.state; return x.poker.toActSeat === 0 && x; });
    expect(st.poker.legalActions.fold).toBe(true);
    await a.c.post(`/api/rooms/${rid}/poker/action`, { type: 'fold' });
    await waitFor(async () => { const x = (await a.c.get(`/api/rooms/${rid}/state`)).body.state; return x.poker.handNo === 2 && x; });
    await a.c.post(`/api/rooms/${rid}/leave`);
    expect((await a.c.get(`/api/rooms/${rid}/state`)).status).toBe(404);
  });
});
