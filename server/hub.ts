import { randomUUID } from 'node:crypto';
import type { Game, LobbyRoom, Member, PieceType, RoomView, Side, XiangqiResult, XiangqiView, PokerView, HandResult } from '../shared/types.js';
import { AppError, E } from './errors.js';
import { Rng } from './rng.js';
import { Board, parseSq, randomLayout, sq, type Layout, type XPiece } from './games/xiangqi/engine.js';
import { chooseBotMove } from './games/xiangqi/bot.js';
import { PokerHand, PokerError, type ActionType } from './games/poker/hand.js';
import { chooseBotAction } from './games/poker/bot.js';
import { fullDeck } from './games/poker/cards.js';

export interface TestSetup {
  seed?: string;
  xiangqiLayout?: { red: Layout; black: Layout };
  xiangqiPosition?: { pieces: { square: string; side: Side; type: PieceType; revealed: boolean }[]; turn: Side };
  pokerDecks?: string[][];
  fastTimers?: boolean;
}

export interface Persistence {
  /** 盲棋结算：胜方 +10，负方 -10（最低 0）。电脑一方传 null。 */
  settleXiangqi(winnerId: number | null, loserId: number | null, participants: number[]): Promise<{ userId: number; before: number; after: number }[]>;
  addChips(deltas: { userId: number; delta: number }[]): Promise<void>;
  chipsOf(userId: number): Promise<number>;
}

export interface HubEvents {
  roomChanged(room: Room): void;
  lobbyChanged(game: Game): void;
  userChanged(userId: number): void;
  roomClosed(userIds: number[], roomId: string, reason: string): void;
}

interface Slot { userId: number | null; username: string; isBot: boolean; joinedAt: number }

interface XState {
  mode: 'online' | 'bot';
  board: Board;
  turn: Side;
  red: Slot | null;
  black: Slot | null;
  lastMove: XiangqiView['lastMove'];
  captured: XiangqiView['captured'];
  drawOffer: { by: Side } | null;
  botThinking: boolean;
  result: XiangqiResult | null;
}

interface PSeat extends Slot { seat: number; balance: number }

interface PState {
  seats: (PSeat | null)[];
  reserved: Set<number>;
  hand: PokerHand | null;
  phase: PokerView['phase'];
  handNo: number;
  dealerSeat: number | null;
  lastHandResult: HandResult | null;
  nextHandAt: number | null;
  leftInHand: Set<number>;
  botCount: number;
}

export interface Room {
  id: string;
  game: Game;
  hostUserId: number;
  version: number;
  status: 'waiting' | 'playing' | 'finished';
  members: Slot[];
  formerMembers: Set<number>;
  rng: Rng;
  fast: boolean;
  testSetup: TestSetup | null;
  x: XState | null;
  p: PState | null;
  timer: NodeJS.Timeout | null;
}

const other = (s: Side): Side => (s === 'red' ? 'black' : 'red');

export class Hub {
  rooms = new Map<string, Room>();
  userRoom = new Map<number, string>();
  private wsCount = new Map<number, number>();
  private lastSeen = new Map<number, number>();

  private retryDelays: number[];

  /** retryDelays：结算写库失败后的重试间隔（技术方案：200 ms、1 s、3 s，共重试 3 次）。 */
  constructor(private db: Persistence, private ev: HubEvents, opts: { retryDelays?: number[] } = {}) {
    this.retryDelays = opts.retryDelays ?? [200, 1000, 3000];
  }

  /** 结算写库：失败按 retryDelays 重试；全部失败时对局作废、房间解散（积分/筹码不变）。 */
  private settleWithRetry<T>(room: Room, write: () => Promise<T>, onOk: (v: T) => void): void {
    const attempt = (i: number): void => {
      write().then((v) => { if (this.rooms.get(room.id) === room) onOk(v); }, () => {
        if (i < this.retryDelays.length) {
          const t = setTimeout(() => attempt(i + 1), this.retryDelays[i]);
          t.unref();
        } else {
          this.closeRoom(room, 'settle-failed');
        }
      });
    };
    attempt(0);
  }

  // ---------- 在线状态 ----------
  touch(userId: number): void {
    const was = this.isConnected(userId);
    this.lastSeen.set(userId, Date.now());
    if (!was) this.onConnectivity(userId);
  }
  wsOpen(userId: number): void { this.wsCount.set(userId, (this.wsCount.get(userId) ?? 0) + 1); this.touch(userId); }
  wsClose(userId: number): void {
    this.wsCount.set(userId, Math.max(0, (this.wsCount.get(userId) ?? 1) - 1));
    this.lastSeen.set(userId, 0);
    setTimeout(() => { if (!this.isConnected(userId)) this.onConnectivity(userId); }, 5000).unref();
  }
  isConnected(userId: number | null): boolean {
    if (userId === null) return true;
    if ((this.wsCount.get(userId) ?? 0) > 0) return true;
    return Date.now() - (this.lastSeen.get(userId) ?? 0) < 10000;
  }
  private onConnectivity(userId: number): void {
    const rid = this.userRoom.get(userId);
    const room = rid ? this.rooms.get(rid) : undefined;
    if (room) this.changed(room);
  }
  /** 轮询客户端的断线检测：定期扫描。 */
  sweep(): void {
    for (const room of this.rooms.values()) {
      const sig = room.members.map((m) => this.isConnected(m.userId)).join();
      const r = room as Room & { _conn?: string };
      if (r._conn !== undefined && r._conn !== sig) this.changed(room);
      r._conn = sig;
    }
  }

  // ---------- 大厅 ----------
  lobby(game: Game): LobbyRoom[] {
    const out: LobbyRoom[] = [];
    for (const r of this.rooms.values()) {
      if (r.game !== game) continue;
      if (game === 'xiangqi') {
        if (r.x?.mode === 'online' && r.status === 'waiting' && r.members.length === 1) {
          out.push({ id: r.id, game, hostUsername: r.members[0].username, playerCount: 1, capacity: 2, status: 'waiting' });
        }
      } else if (r.p) {
        const count = r.p.seats.filter(Boolean).length + r.p.reserved.size;
        const host = r.members.find((m) => m.userId === r.hostUserId);
        if (count < 9 && host) out.push({ id: r.id, game, hostUsername: host.username, playerCount: count, capacity: 9, status: r.p.phase === 'waiting' ? 'waiting' : 'playing' });
      }
    }
    return out;
  }

  lobbyVersion = 0;

  private changed(room: Room, lobby = true): void {
    room.version++;
    this.ev.roomChanged(room);
    if (lobby) { this.lobbyVersion++; this.ev.lobbyChanged(room.game); }
  }

  // ---------- 房间 ----------
  create(user: { id: number; username: string; chips?: number }, game: Game, opponent: 'human' | 'bot' | undefined, ts: TestSetup | null): Room {
    this.ensureFree(user.id);
    const room: Room = {
      id: randomUUID(), game, hostUserId: user.id, version: 1, status: 'waiting',
      members: [{ userId: user.id, username: user.username, isBot: false, joinedAt: Date.now() }],
      formerMembers: new Set(), rng: new Rng(ts?.seed), fast: !!ts?.fastTimers, testSetup: ts, x: null, p: null, timer: null,
    };
    if (game === 'xiangqi') {
      if (!opponent) throw E.validation('请选择对手', { opponent: '请选择对手' });
      room.x = this.newXiangqi(room, opponent === 'bot' ? 'bot' : 'online');
      room.x.red = room.members[0];
      if (opponent === 'bot') {
        room.x.black = { userId: null, username: '电脑', isBot: true, joinedAt: Date.now() };
        room.status = 'playing';
      }
    } else {
      room.p = { seats: Array(9).fill(null), reserved: new Set(), hand: null, phase: 'waiting', handNo: 0, dealerSeat: null, lastHandResult: null, nextHandAt: null, leftInHand: new Set(), botCount: 0 };
      room.p.seats[0] = { ...room.members[0], seat: 0, balance: user.chips ?? 0 };
    }
    this.rooms.set(room.id, room);
    this.userRoom.set(user.id, room.id);
    this.touch(user.id);
    this.changed(room);
    return room;
  }

  private newXiangqi(room: Room, mode: 'online' | 'bot'): XState {
    const ts = room.testSetup;
    let board: Board;
    let turn: Side = 'red';
    if (ts?.xiangqiPosition) {
      board = new Board(ts.xiangqiPosition.pieces.map((p) => { const [x, y] = parseSq(p.square); return { side: p.side, type: p.type, revealed: p.revealed || p.type === 'K', x, y }; }));
      turn = ts.xiangqiPosition.turn;
    } else if (ts?.xiangqiLayout) {
      board = Board.initial(ts.xiangqiLayout.red, ts.xiangqiLayout.black);
    } else {
      board = Board.initial(randomLayout(room.rng, 'red'), randomLayout(room.rng, 'black'));
    }
    return { mode, board, turn, red: null, black: null, lastMove: null, captured: [], drawOffer: null, botThinking: false, result: null };
  }

  private ensureFree(userId: number): void {
    const cur = this.userRoom.get(userId);
    if (cur && this.rooms.has(cur)) throw E.alreadyInRoom(cur);
  }

  get(roomId: string): Room {
    const r = this.rooms.get(roomId);
    if (!r) throw E.roomNotFound();
    return r;
  }

  memberRoom(userId: number, roomId: string): Room {
    const r = this.get(roomId);
    if (!r.members.some((m) => m.userId === userId) && !r.formerMembers.has(userId)) throw E.notInRoom();
    return r;
  }

  activeRoom(userId: number, roomId: string): Room {
    const r = this.get(roomId);
    if (!r.members.some((m) => m.userId === userId)) throw E.notInRoom();
    return r;
  }

  join(user: { id: number; username: string; chips?: number }, roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room || room.status === 'finished') throw E.roomNotFound();
    if (room.members.some((m) => m.userId === user.id)) return room;
    this.ensureFree(user.id);
    const slot: Slot = { userId: user.id, username: user.username, isBot: false, joinedAt: Date.now() };
    if (room.game === 'xiangqi') {
      const x = room.x as XState;
      if (x.mode === 'bot' || room.status !== 'waiting') throw E.started();
      if (room.members.length >= 2) throw E.full();
      room.members.push(slot);
      x.black = slot;
      room.status = 'playing';
    } else {
      const p = room.p as PState;
      const free = p.seats.findIndex((s, i) => !s && !p.reserved.has(i));
      if (free < 0) throw E.full();
      room.members.push(slot);
      p.seats[free] = { ...slot, seat: free, balance: user.chips ?? 0 };
    }
    this.userRoom.set(user.id, room.id);
    this.touch(user.id);
    this.changed(room);
    this.schedule(room);
    return room;
  }

  /** 主动离开（含退出登录）。 */
  leave(userId: number, roomId?: string): Room | null {
    const rid = roomId ?? this.userRoom.get(userId);
    if (!rid) return null;
    const room = this.rooms.get(rid);
    if (!room) { this.userRoom.delete(userId); if (roomId) throw E.roomNotFound(); return null; }
    if (!room.members.some((m) => m.userId === userId)) {
      if (room.formerMembers.has(userId)) { room.formerMembers.delete(userId); return null; }
      throw E.notInRoom();
    }
    if (room.game === 'xiangqi') return this.leaveXiangqi(room, userId);
    this.leavePoker(room, userId);
    return this.rooms.has(room.id) ? room : null;
  }

  private removeMember(room: Room, userId: number): void {
    room.members = room.members.filter((m) => m.userId !== userId);
    this.userRoom.delete(userId);
  }

  private closeRoom(room: Room, reason: string): void {
    if (this.rooms.get(room.id) !== room) return;
    if (room.timer) clearTimeout(room.timer);
    this.rooms.delete(room.id);
    const ids = room.members.map((m) => m.userId).filter((v): v is number => v !== null);
    for (const id of ids) this.userRoom.delete(id);
    if (ids.length) this.ev.roomClosed(ids, room.id, reason);
    this.lobbyVersion++;
    this.ev.lobbyChanged(room.game);
  }

  // ---------- 盲棋 ----------
  private leaveXiangqi(room: Room, userId: number): Room | null {
    const x = room.x as XState;
    if (room.status === 'waiting') { this.removeMember(room, userId); this.closeRoom(room, 'empty'); return null; }
    if (room.status === 'playing') {
      const side: Side = x.red?.userId === userId ? 'red' : 'black';
      this.finishXiangqi(room, other(side), 'leave');
    }
    return room;
  }

  private sideOf(room: Room, userId: number): Side {
    const x = room.x as XState;
    if (x.red?.userId === userId) return 'red';
    if (x.black?.userId === userId) return 'black';
    throw E.notInRoom();
  }

  move(userId: number, roomId: string, from: string, to: string): Room {
    const room = this.activeRoom(userId, roomId);
    const x = this.requireX(room);
    const side = this.sideOf(room, userId);
    if (x.turn !== side || x.botThinking) throw E.notYourTurn();
    if (!x.board.isLegal(side, { from, to })) throw E.illegalMove();
    this.applyMove(room, side, from, to);
    return room;
  }

  private requireX(room: Room): XState {
    if (!room.x) throw E.notActive();
    if (room.status !== 'playing') throw E.notActive('对局不在进行中');
    return room.x;
  }

  private applyMove(room: Room, side: Side, from: string, to: string): void {
    const x = room.x as XState;
    const r = x.board.apply(parseSq(from), parseSq(to));
    x.lastMove = { from, to, side, ...(r.wasHidden ? { revealedType: r.moved.type } : {}), ...(r.captured ? { captured: { side: r.captured.side, type: r.captured.type as PieceType } } : {}) };
    if (r.captured) x.captured.push({ side: r.captured.side, type: r.captured.type as PieceType, wasHidden: !r.captured.revealed });
    // 提和方的对方不答复而走子视为拒绝；提和方自己走子不撤销自己的提和
    if (x.drawOffer && x.drawOffer.by !== side) x.drawOffer = null;
    x.turn = other(side);
    if (x.board.legalMoves(x.turn).length === 0) {
      this.finishXiangqi(room, side, x.board.inCheck(x.turn) ? 'checkmate' : 'stalemate');
      return;
    }
    this.schedule(room); // 先标记电脑思考中，再推送
    this.changed(room, false);
  }

  resign(userId: number, roomId: string): Room {
    const room = this.activeRoom(userId, roomId);
    this.requireX(room);
    this.finishXiangqi(room, other(this.sideOf(room, userId)), 'resign');
    return room;
  }

  offerDraw(userId: number, roomId: string): Room {
    const room = this.activeRoom(userId, roomId);
    const x = this.requireX(room);
    if (x.mode === 'bot') throw E.notActive('与电脑对局不能提和');
    if (x.drawOffer) throw E.illegalAction('已有待答复的提和');
    x.drawOffer = { by: this.sideOf(room, userId) };
    this.changed(room, false);
    return room;
  }

  respondDraw(userId: number, roomId: string, accept: boolean): Room {
    const room = this.activeRoom(userId, roomId);
    const x = this.requireX(room);
    const side = this.sideOf(room, userId);
    if (!x.drawOffer || x.drawOffer.by === side) throw E.illegalAction('没有需要答复的提和');
    if (accept) this.finishXiangqi(room, null, 'draw');
    else { x.drawOffer = null; this.changed(room, false); }
    return room;
  }

  private finishXiangqi(room: Room, winner: Side | null, reason: XiangqiResult['reason']): void {
    const x = room.x as XState;
    if (room.timer) { clearTimeout(room.timer); room.timer = null; }
    x.botThinking = false;
    x.drawOffer = null;
    x.result = { winner, reason, scoreChanges: [] };
    room.status = 'finished';
    // 结束后成员与房间解绑（可立即开新房间），房间保留 10 分钟供查看结果
    for (const m of room.members) if (m.userId !== null) { room.formerMembers.add(m.userId); this.userRoom.delete(m.userId); }
    this.changed(room);
    const win = winner ? x[winner] : null;
    const lose = winner ? x[other(winner)] : null;
    const finalize = (changes: { userId: number; before: number; after: number }[]) => {
      if (x.result) x.result.scoreChanges = changes;
      this.changed(room, false);
      for (const c of changes) this.ev.userChanged(c.userId);
    };
    const ids = [x.red?.userId, x.black?.userId].filter((v): v is number => typeof v === 'number');
    // 作废时通知仍在查看结果的双方（成员已解绑，room.members 仍保留双方）
    this.settleWithRetry(room, () => this.db.settleXiangqi(win?.userId ?? null, lose?.userId ?? null, ids), finalize);
    const t = setTimeout(() => { if (this.rooms.get(room.id) === room) this.rooms.delete(room.id); }, 10 * 60 * 1000);
    t.unref();
  }

  private schedule(room: Room): void {
    if (room.timer) return;
    if (room.x && room.status === 'playing') {
      const x = room.x;
      const bot = x[x.turn];
      if (bot?.isBot) {
        x.botThinking = true;
        room.timer = setTimeout(() => {
          room.timer = null;
          if (room.status !== 'playing' || !room.x) return;
          const view = this.xiangqiView(room, x.turn);
          const m = chooseBotMove({ pieces: view.pieces, captured: view.captured }, x.turn, room.rng);
          x.botThinking = false;
          if (m) this.applyMove(room, x.turn, m.from, m.to);
        }, room.fast ? 50 : 600);
        room.timer.unref();
      }
    }
    if (room.p) this.schedulePoker(room);
  }

  // ---------- 德州扑克 ----------
  addBot(userId: number, roomId: string): Room {
    const room = this.activeRoom(userId, roomId);
    const p = room.p;
    if (!p) throw E.notActive();
    if (room.hostUserId !== userId) throw E.notHost();
    if (p.phase !== 'waiting' && p.phase !== 'between-hands') throw E.notActive('一手牌进行中，请在两手牌之间加入电脑玩家');
    const free = p.seats.findIndex((s, i) => !s && !p.reserved.has(i));
    if (free < 0) throw E.full();
    p.botCount++;
    const bot: PSeat = { userId: null, username: `电脑${p.botCount}`, isBot: true, joinedAt: Date.now(), seat: free, balance: 1000 };
    p.seats[free] = bot;
    room.members.push(bot);
    this.changed(room);
    return room;
  }

  private eligibleSeats(p: PState): number[] {
    return p.seats.filter((s): s is PSeat => !!s && (s.isBot || this.isConnected(s.userId))).map((s) => s.seat);
  }

  start(userId: number, roomId: string): Room {
    const room = this.activeRoom(userId, roomId);
    const p = room.p;
    if (!p) throw E.notActive();
    if (room.hostUserId !== userId) throw E.notHost();
    if (p.phase !== 'waiting') throw E.notActive('牌局已经开始');
    if (this.eligibleSeats(p).length < 2) throw E.notEnough();
    this.startHand(room);
    return room;
  }

  private startHand(room: Room): void {
    const p = room.p as PState;
    const seats = this.eligibleSeats(p);
    if (seats.length < 2) { p.phase = 'waiting'; room.status = 'waiting'; p.hand = null; this.changed(room); return; }
    p.handNo++;
    const prev = p.dealerSeat;
    p.dealerSeat = prev === null ? seats[0] : (seats.find((s) => s > prev) ?? seats[0]);
    const preset = room.testSetup?.pokerDecks?.[p.handNo - 1] ?? [];
    const rest = room.rng.shuffle(fullDeck().filter((c) => !preset.includes(c)));
    p.hand = new PokerHand(seats, p.dealerSeat, [...preset, ...rest], p.handNo);
    p.leftInHand = new Set();
    p.phase = 'preflop';
    room.status = 'playing';
    this.changed(room);
    this.afterPokerChange(room);
  }

  pokerAction(userId: number, roomId: string, type: ActionType, amount?: number): Room {
    const room = this.activeRoom(userId, roomId);
    const p = room.p;
    if (!p || !p.hand || p.hand.street === 'done') throw E.notActive('当前没有进行中的一手牌');
    const seat = p.seats.findIndex((s) => s?.userId === userId);
    if (seat < 0 || !p.hand.has(seat)) throw E.notActive('你不在本手牌中');
    try {
      p.hand.act(seat, type, amount);
    } catch (e) {
      if (e instanceof PokerError) {
        if (e.code === 'NOT_YOUR_TURN') throw E.notYourTurn();
        if (e.code === 'GAME_NOT_ACTIVE') throw E.notActive(e.message);
        throw E.illegalAction(e.message);
      }
      throw e;
    }
    this.afterPokerChange(room);
    return room;
  }

  private afterPokerChange(room: Room): void {
    const p = room.p as PState;
    const h = p.hand;
    if (!h) return;
    if (h.street === 'done') return this.settleHand(room);
    p.phase = h.street as PokerView['phase'];
    this.changed(room, false);
    this.schedulePoker(room);
  }

  private settleHand(room: Room): void {
    const p = room.p as PState;
    const h = p.hand as PokerHand;
    const res = h.result!;
    const seatDeltas: { seat: PSeat; delta: number }[] = [];
    for (const [seatStr, delta] of Object.entries(res.deltas)) {
      const seat = Number(seatStr);
      if (p.leftInHand.has(seat)) continue; // 已在离开时结算
      const s = p.seats[seat];
      if (s) seatDeltas.push({ seat: s, delta });
    }
    const writes = seatDeltas.filter((d) => d.seat.userId !== null).map((d) => ({ userId: d.seat.userId as number, delta: d.delta }));
    if (room.timer) { clearTimeout(room.timer); room.timer = null; }
    // 结算中：写库完成前不接受新动作，内存筹码不变
    p.phase = 'settling';
    this.changed(room, false);
    this.settleWithRetry(room, () => this.db.addChips(writes), () => {
      for (const d of seatDeltas) d.seat.balance += d.delta; // 写库成功后才更新桌上筹码
      for (const w of writes) this.ev.userChanged(w.userId);
      this.afterSettled(room, h);
    });
  }

  private afterSettled(room: Room, h: PokerHand): void {
    const p = room.p as PState;
    const { deltas: _d, ...pub } = h.result!;
    void _d;
    p.lastHandResult = pub;
    p.phase = 'between-hands';
    p.reserved.clear();
    const wait = room.fast ? 50 : 3000;
    p.nextHandAt = Date.now() + wait;
    this.changed(room);
    if (room.timer) clearTimeout(room.timer);
    room.timer = setTimeout(() => {
      room.timer = null;
      if (!this.rooms.has(room.id) || !room.p) return;
      room.p.hand = null;
      room.p.nextHandAt = null;
      this.startHand(room);
    }, wait);
    room.timer.unref();
  }

  private schedulePoker(room: Room): void {
    const p = room.p as PState;
    const h = p.hand;
    if (!h || h.street === 'done' || h.toAct === null || room.timer) return;
    const seat = p.seats[h.toAct];
    if (!seat?.isBot) return;
    const handRef = h;
    room.timer = setTimeout(() => {
      room.timer = null;
      if (p.hand !== handRef || handRef.toAct !== seat.seat) return;
      const legal = handRef.legalActions(seat.seat);
      if (!legal) return;
      const a = chooseBotAction(handRef.p(seat.seat).hole, [...handRef.board], legal, room.rng);
      try { handRef.act(seat.seat, a.type, a.amount); } catch { handRef.act(seat.seat, legal.check ? 'check' : 'fold'); }
      this.afterPokerChange(room);
    }, room.fast ? 50 : 800);
    room.timer.unref();
  }

  private leavePoker(room: Room, userId: number): void {
    const p = room.p as PState;
    const seat = p.seats.findIndex((s) => s?.userId === userId);
    const h = p.hand;
    if (seat >= 0 && h && h.street !== 'done' && h.has(seat)) {
      const committed = h.p(seat).committed;
      p.leftInHand.add(seat);
      p.reserved.add(seat);
      this.settleWithRetry(room, () => this.db.addChips([{ userId, delta: -committed }]), () => this.ev.userChanged(userId));
      if (room.timer && h.toAct === seat) { clearTimeout(room.timer); room.timer = null; }
      h.forceFold(seat);
    }
    if (seat >= 0) p.seats[seat] = null;
    this.removeMember(room, userId);
    const humans = room.members.filter((m) => !m.isBot);
    if (humans.length === 0) { this.closeRoom(room, 'empty'); return; }
    if (room.hostUserId === userId) room.hostUserId = [...humans].sort((a, b) => a.joinedAt - b.joinedAt)[0].userId as number;
    if (h && h.street === 'done' && p.phase !== 'between-hands' && p.phase !== 'settling') this.settleHand(room);
    else if (h && h.street !== 'done') this.afterPokerChange(room);
    this.changed(room);
  }

  // ---------- 视图（TD-006：按观察者过滤） ----------
  member(room: Room, s: Slot): Member {
    return { userId: s.userId, username: s.username, isBot: s.isBot, connected: s.isBot || this.isConnected(s.userId) };
  }

  view(room: Room, viewerId: number): RoomView {
    let xv: XiangqiView | null = null;
    let pv: PokerView | null = null;
    if (room.x) {
      const x = room.x;
      const mySide: Side = x.black?.userId === viewerId ? 'black' : 'red';
      xv = this.xiangqiView(room, mySide);
    }
    if (room.p) pv = this.pokerView(room, viewerId);
    return {
      id: room.id, game: room.game, status: room.status, version: room.version, hostUserId: room.hostUserId,
      members: room.members.map((m) => this.member(room, m)), xiangqi: xv, poker: pv,
    };
  }

  xiangqiView(room: Room, mySide: Side): XiangqiView {
    const x = room.x as XState;
    const pieces = x.board.pieces.map((p: XPiece) => ({ square: sq(p.x, p.y), side: p.side, revealed: p.revealed, ...(p.revealed && p.type ? { type: p.type } : {}) }));
    return {
      mode: x.mode,
      red: x.red ? this.member(room, x.red) : null,
      black: x.black ? this.member(room, x.black) : null,
      mySide, pieces, turn: x.turn,
      inCheck: room.status === 'playing' && x.board.inCheck(x.turn) ? x.turn : null,
      lastMove: x.lastMove, captured: x.captured, drawOffer: x.drawOffer, botThinking: x.botThinking, result: x.result,
    };
  }

  pokerView(room: Room, viewerId: number): PokerView {
    const p = room.p as PState;
    const h = p.hand;
    const showdownSeats = new Map((p.lastHandResult && p.phase === 'between-hands' ? p.lastHandResult.showdown : []).map((s) => [s.seat, s.holeCards]));
    const mySeat = p.seats.findIndex((s) => s?.userId === viewerId);
    const seats = p.seats.map((s, i) => {
      if (!s) return null;
      const hp = h && h.has(i) ? h.p(i) : null;
      const inLiveHand = !!hp && h!.street !== 'done';
      const committed = inLiveHand ? hp!.committed : 0;
      let holeCards: string[] | null = null;
      if (hp && i === mySeat) holeCards = [...hp.hole];
      else if (showdownSeats.has(i)) holeCards = showdownSeats.get(i)!;
      return {
        seat: i, userId: s.userId, username: s.username, isBot: s.isBot, connected: s.isBot || this.isConnected(s.userId),
        chips: s.balance - committed, inHand: !!hp, folded: hp?.folded ?? false, allIn: hp?.allIn ?? false,
        committed, streetBet: inLiveHand ? hp!.streetBet : 0, lastAction: hp?.lastAction ?? null, holeCards,
      };
    });
    const live = !!h && h.street !== 'done';
    return {
      phase: p.phase, handNo: p.handNo, seats, mySeat: mySeat >= 0 ? mySeat : null,
      dealerSeat: h ? h.dealerSeat : p.dealerSeat, smallBlindSeat: h ? h.smallBlindSeat : null, bigBlindSeat: h ? h.bigBlindSeat : null,
      board: h ? [...h.board] : [], pots: live ? h!.pots() : [], currentBet: live ? h!.currentBet : 0,
      toActSeat: live ? h!.toAct : null, legalActions: live && mySeat >= 0 ? h!.legalActions(mySeat) : null,
      lastHandResult: p.lastHandResult, nextHandAt: p.nextHandAt ? new Date(p.nextHandAt).toISOString() : null,
    };
  }
}

export { AppError };
