import { describe, expect, it } from 'vitest';
import { Hub, type HubEvents, type Persistence } from './hub.js';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** 可控的假持久层：前 failXiangqi / failChips 次调用失败。 */
function fakeDb(opts: { failXiangqi?: number; failChips?: number } = {}) {
  const calls = { xiangqi: 0, chips: 0, chipWrites: [] as { userId: number; delta: number }[][] };
  const db: Persistence = {
    async settleXiangqi(winnerId, loserId, participants) {
      calls.xiangqi++;
      if (calls.xiangqi <= (opts.failXiangqi ?? 0)) throw new Error('db down');
      return participants.map((id) => ({ userId: id, before: 1000, after: id === winnerId ? 1010 : id === loserId ? 990 : 1000 }));
    },
    async addChips(deltas) {
      calls.chips++;
      if (calls.chips <= (opts.failChips ?? 0)) throw new Error('db down');
      calls.chipWrites.push(deltas);
    },
    async chipsOf() { return 1000; },
  };
  return { db, calls };
}

function events() {
  const closed: { userIds: number[]; roomId: string; reason: string }[] = [];
  const ev: HubEvents = { roomChanged() {}, lobbyChanged() {}, userChanged() {}, roomClosed(userIds, roomId, reason) { closed.push({ userIds, roomId, reason }); } };
  return { ev, closed };
}

const A = { id: 1, username: 'a', chips: 1000 };
const B = { id: 2, username: 'b', chips: 1000 };
const C = { id: 3, username: 'c', chips: 1000 };
const FAST = [1, 1, 1];

function pokerRoom(hub: Hub, players = [A, B]) {
  const room = hub.create(players[0], 'poker', undefined, { fastTimers: true, seed: 'x' });
  for (const u of players.slice(1)) hub.join(u, room.id);
  hub.start(A.id, room.id);
  return room;
}

describe('Hub：德州扑克两手之间加入电脑（FR-041、A-12）', () => {
  it('上一手结束、展示结果期间，房主可以加入电脑，电脑参加下一手', async () => {
    const { db } = fakeDb();
    const hub = new Hub(db, events().ev, { retryDelays: FAST });
    const room = pokerRoom(hub);
    // 两人桌：庄家（座 0，A）先行动，弃牌即结束本手
    hub.pokerAction(A.id, room.id, 'fold');
    await tick();
    expect(room.p!.phase).toBe('between-hands');
    hub.addBot(A.id, room.id);
    const botSeat = room.p!.seats.findIndex((s) => s?.isBot);
    expect(botSeat).toBeGreaterThan(-1);
    await tick(120);
    expect(room.p!.handNo).toBe(2);
    expect(room.p!.hand!.has(botSeat)).toBe(true);
  });

  it('一手牌进行中仍不能加入电脑', () => {
    const hub = new Hub(fakeDb().db, events().ev, { retryDelays: FAST });
    const room = pokerRoom(hub);
    expect(() => hub.addBot(A.id, room.id)).toThrow(/两手牌之间/);
  });
});

describe('Hub：结算写库失败的重试与恢复（技术方案：重试 3 次，仍失败则对局作废、房间解散）', () => {
  it('盲棋：前两次写库失败，重试后成功，积分变化照常显示', async () => {
    const { db, calls } = fakeDb({ failXiangqi: 2 });
    const hub = new Hub(db, events().ev, { retryDelays: FAST });
    const room = hub.create(A, 'xiangqi', 'human', null);
    hub.join(B, room.id);
    hub.resign(A.id, room.id);
    await tick(50);
    expect(calls.xiangqi).toBe(3);
    expect(room.x!.result!.scoreChanges).toEqual([{ userId: 1, before: 1000, after: 990 }, { userId: 2, before: 1000, after: 1010 }]);
  });

  it('盲棋：4 次都失败时对局作废、房间解散、双方收到关闭推送', async () => {
    const { db, calls } = fakeDb({ failXiangqi: 99 });
    const { ev, closed } = events();
    const hub = new Hub(db, ev, { retryDelays: FAST });
    const room = hub.create(A, 'xiangqi', 'human', null);
    hub.join(B, room.id);
    hub.resign(A.id, room.id);
    await tick(50);
    expect(calls.xiangqi).toBe(4);
    expect(hub.rooms.has(room.id)).toBe(false);
    expect(closed).toEqual([{ userIds: [1, 2], roomId: room.id, reason: 'settle-failed' }]);
    expect(hub.userRoom.has(A.id) || hub.userRoom.has(B.id)).toBe(false);
  });

  it('扑克：结算写库完成前处于“结算中”，筹码不变；重试成功后才更新筹码并进入下一手', async () => {
    const { db, calls } = fakeDb({ failChips: 2 });
    const hub = new Hub(db, events().ev, { retryDelays: [30, 30, 30] });
    const room = pokerRoom(hub);
    hub.pokerAction(A.id, room.id, 'fold');
    expect(room.p!.phase).toBe('settling');
    expect(room.p!.seats[0]!.balance).toBe(1000);
    expect(() => hub.addBot(A.id, room.id)).toThrow();
    await tick(150);
    expect(calls.chips).toBe(3);
    expect(calls.chipWrites).toHaveLength(1);
    expect(room.p!.seats[0]!.balance).toBe(990);
    expect(room.p!.seats[1]!.balance).toBe(1010);
  });

  it('扑克：每手结算 4 次都失败时本手作废、房间解散，内存筹码不变', async () => {
    const { db, calls } = fakeDb({ failChips: 99 });
    const { ev, closed } = events();
    const hub = new Hub(db, ev, { retryDelays: FAST });
    const room = pokerRoom(hub);
    hub.pokerAction(A.id, room.id, 'fold');
    await tick(50);
    expect(calls.chips).toBe(4);
    expect(hub.rooms.has(room.id)).toBe(false);
    expect(closed).toEqual([{ userIds: [1, 2], roomId: room.id, reason: 'settle-failed' }]);
    expect(room.p!.seats[0]!.balance).toBe(1000);
  });

  it('扑克：一手进行中离开时扣除已投入的写库 4 次都失败，房间解散、其余成员收到关闭推送', async () => {
    const { db, calls } = fakeDb({ failChips: 99 });
    const { ev, closed } = events();
    const hub = new Hub(db, ev, { retryDelays: FAST });
    const room = pokerRoom(hub, [A, B, C]);
    const leaver = room.p!.hand!.toAct!;
    const leaverId = room.p!.seats[leaver]!.userId!;
    hub.leave(leaverId, room.id);
    await tick(50);
    expect(calls.chips).toBe(4);
    expect(hub.rooms.has(room.id)).toBe(false);
    expect(closed).toHaveLength(1);
    expect(closed[0].reason).toBe('settle-failed');
    expect(closed[0].userIds.sort()).toEqual([1, 2, 3].filter((i) => i !== leaverId));
  });
});

describe('Hub：提和（FR-031、A-9）', () => {
  it('提和方在自己回合提和后走子，提和仍有效，对方可以同意', async () => {
    const hub = new Hub(fakeDb().db, events().ev, { retryDelays: FAST });
    const room = hub.create(A, 'xiangqi', 'human', null);
    hub.join(B, room.id);
    hub.offerDraw(A.id, room.id);
    const m = room.x!.board.legalMoves('red')[0];
    hub.move(A.id, room.id, m.from, m.to);
    expect(room.x!.drawOffer).toEqual({ by: 'red' });
    hub.respondDraw(B.id, room.id, true);
    expect(room.x!.result).toMatchObject({ winner: null, reason: 'draw' });
  });

  it('对方不答复而直接走子视为拒绝，提和撤销，提和方之后可以再提', () => {
    const hub = new Hub(fakeDb().db, events().ev, { retryDelays: FAST });
    const room = hub.create(A, 'xiangqi', 'human', null);
    hub.join(B, room.id);
    const m = room.x!.board.legalMoves('red')[0];
    hub.move(A.id, room.id, m.from, m.to);
    hub.offerDraw(A.id, room.id);
    const n = room.x!.board.legalMoves('black')[0];
    hub.move(B.id, room.id, n.from, n.to);
    expect(room.x!.drawOffer).toBeNull();
    hub.offerDraw(A.id, room.id);
    expect(room.x!.drawOffer).toEqual({ by: 'red' });
  });
});
