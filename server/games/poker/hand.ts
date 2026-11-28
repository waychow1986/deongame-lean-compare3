import type { HandResult, LegalActions } from '../../../shared/types.js';
import { bestHand, compareScore } from './cards.js';

export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;
/** 每手每人累计投入上限（FR-046）。 */
export const HAND_CAP = 1000;

export class PokerError extends Error {
  constructor(public code: 'ILLEGAL_ACTION' | 'NOT_YOUR_TURN' | 'GAME_NOT_ACTIVE', message: string) { super(message); }
}

export interface HandPlayer {
  seat: number; hole: string[]; committed: number; streetBet: number; folded: boolean; allIn: boolean;
  acted: boolean; canRaise: boolean; lastAction: string | null;
}

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'done';
export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';

/** 一手无限注德州扑克（纯逻辑）。座位号顺时针递增。 */
export class PokerHand {
  players: HandPlayer[];
  board: string[] = [];
  street: Street = 'preflop';
  currentBet = 0;
  lastRaiseSize = BIG_BLIND;
  toAct: number | null = null;
  smallBlindSeat: number;
  bigBlindSeat: number;
  result: (HandResult & { deltas: Record<number, number> }) | null = null;
  private deck: string[];

  constructor(seats: number[], public dealerSeat: number, deck: string[], public handNo = 1) {
    const sorted = [...seats].sort((a, b) => a - b);
    if (sorted.length < 2) throw new Error('need 2 players');
    this.deck = [...deck];
    this.players = sorted.map((seat) => ({ seat, hole: [], committed: 0, streetBet: 0, folded: false, allIn: false, acted: false, canRaise: true, lastAction: null }));
    if (sorted.length === 2) {
      this.smallBlindSeat = dealerSeat;
      this.bigBlindSeat = this.nextSeat(dealerSeat, () => true);
    } else {
      this.smallBlindSeat = this.nextSeat(dealerSeat, () => true);
      this.bigBlindSeat = this.nextSeat(this.smallBlindSeat, () => true);
    }
    // 发牌：从小盲起每人第 1 张，再每人第 2 张
    const order = this.orderFrom(this.smallBlindSeat);
    for (let r = 0; r < 2; r++) for (const p of order) p.hole.push(this.draw());
    this.put(this.p(this.smallBlindSeat), SMALL_BLIND);
    this.put(this.p(this.bigBlindSeat), BIG_BLIND);
    this.currentBet = Math.max(this.p(this.smallBlindSeat).streetBet, this.p(this.bigBlindSeat).streetBet);
    this.toAct = this.nextToAct(this.bigBlindSeat);
    this.checkRoundEnd();
  }

  p(seat: number): HandPlayer {
    const pl = this.players.find((x) => x.seat === seat);
    if (!pl) throw new Error('no seat');
    return pl;
  }

  has(seat: number): boolean { return this.players.some((x) => x.seat === seat); }

  private draw(): string {
    const c = this.deck.shift();
    if (!c) throw new Error('deck empty');
    return c;
  }

  /** 从 seat 起（含）顺时针的玩家顺序。 */
  private orderFrom(seat: number): HandPlayer[] {
    const i = this.players.findIndex((x) => x.seat >= seat);
    const start = i < 0 ? 0 : i;
    return [...this.players.slice(start), ...this.players.slice(0, start)];
  }

  private nextSeat(seat: number, pred: (p: HandPlayer) => boolean): number {
    const after = this.orderFrom(seat + 1);
    const n = after.find(pred);
    return n ? n.seat : seat;
  }

  private active(p: HandPlayer): boolean { return !p.folded && !p.allIn; }

  private needsAction(p: HandPlayer): boolean { return this.active(p) && (!p.acted || p.streetBet < this.currentBet); }

  private nextToAct(fromSeat: number): number | null {
    const order = this.orderFrom(fromSeat + 1);
    const n = order.find((p) => this.needsAction(p));
    return n ? n.seat : null;
  }

  /** 该座位本轮最多能到的注额（受每手上限约束）。 */
  maxTo(p: HandPlayer): number { return p.streetBet + (HAND_CAP - p.committed); }

  private put(p: HandPlayer, to: number): void {
    const add = to - p.streetBet;
    p.committed += add;
    p.streetBet = to;
    if (p.committed >= HAND_CAP) p.allIn = true;
  }

  legalActions(seat: number): LegalActions | null {
    if (this.street === 'done' || this.toAct !== seat) return null;
    const p = this.p(seat);
    const maxTo = this.maxTo(p);
    const toCall = this.currentBet > p.streetBet;
    const canRaiseHere = p.canRaise && maxTo > this.currentBet;
    const minRaiseTo = this.currentBet + this.lastRaiseSize;
    return {
      fold: true,
      check: !toCall,
      call: toCall ? Math.min(this.currentBet, maxTo) : null,
      bet: this.currentBet === 0 && maxTo > 0 ? { min: Math.min(BIG_BLIND, maxTo), max: maxTo } : null,
      raise: this.currentBet > 0 && canRaiseHere ? { min: Math.min(minRaiseTo, maxTo), max: maxTo } : null,
      allin: maxTo > p.streetBet ? maxTo : null,
    };
  }

  act(seat: number, type: ActionType, amount?: number): void {
    if (this.street === 'done') throw new PokerError('GAME_NOT_ACTIVE', '本手牌已结束');
    if (this.toAct !== seat) throw new PokerError('NOT_YOUR_TURN', '还没轮到你');
    const p = this.p(seat);
    const maxTo = this.maxTo(p);
    const illegal = (m: string) => new PokerError('ILLEGAL_ACTION', m);
    let to: number;
    switch (type) {
      case 'fold':
        p.folded = true; p.acted = true; p.lastAction = 'fold';
        return this.advance(seat);
      case 'check':
        if (this.currentBet > p.streetBet) throw illegal('有需要跟的注，不能过牌');
        p.acted = true; p.lastAction = 'check';
        return this.advance(seat);
      case 'call':
        if (this.currentBet <= p.streetBet) throw illegal('没有需要跟的注');
        to = Math.min(this.currentBet, maxTo);
        break;
      case 'bet':
        if (this.currentBet > 0) throw illegal('本轮已有下注，请选择加注');
        if (!amount || amount < 1) throw illegal('请输入下注金额');
        if (amount < BIG_BLIND && amount < maxTo) throw illegal(`最少下注 ${BIG_BLIND}`);
        to = Math.min(amount, maxTo);
        break;
      case 'raise':
        if (this.currentBet === 0) throw illegal('本轮还没有下注，请选择下注');
        if (!p.canRaise) throw illegal('当前只能跟注或弃牌');
        if (!amount || amount <= this.currentBet) throw illegal('加注金额必须高于当前注额');
        if (amount < this.currentBet + this.lastRaiseSize && amount < maxTo) throw illegal(`最少加注到 ${this.currentBet + this.lastRaiseSize}`);
        if (maxTo <= this.currentBet) throw illegal('已无法加注');
        to = Math.min(amount, maxTo);
        break;
      case 'allin':
        if (maxTo <= p.streetBet) throw illegal('已无法再投入');
        to = maxTo;
        break;
      default:
        throw illegal('未知行动');
    }
    const prevBet = this.currentBet;
    this.put(p, to);
    p.acted = true;
    if (to > prevBet) {
      const size = to - prevBet;
      const full = size >= this.lastRaiseSize;
      if (full) this.lastRaiseSize = size;
      this.currentBet = to;
      for (const o of this.players) {
        if (o === p || !this.active(o)) continue;
        if (full) o.canRaise = true;
        else if (o.acted) o.canRaise = false; // 不完整加注不重新开放已行动玩家的加注权
        o.acted = false;
      }
    }
    p.lastAction = p.allIn ? 'allin' : type === 'bet' && prevBet === 0 ? 'bet' : to > prevBet ? 'raise' : 'call';
    this.advance(seat);
  }

  /** 主动离开：按弃牌处理（FR-052）。轮到别人时也可以弃牌。 */
  forceFold(seat: number): void {
    if (this.street === 'done' || !this.has(seat)) return;
    const p = this.p(seat);
    if (p.folded) return;
    p.folded = true; p.acted = true; p.lastAction = 'fold';
    if (this.toAct === seat) this.advance(seat);
    else this.checkRoundEnd();
  }

  private advance(seat: number): void {
    this.toAct = this.nextToAct(seat);
    this.checkRoundEnd();
  }

  private checkRoundEnd(): void {
    const live = this.players.filter((p) => !p.folded);
    if (live.length === 1) return this.finish(false);
    if (this.toAct !== null && this.players.some((p) => this.needsAction(p))) return;
    // 本轮结束
    const canAct = live.filter((p) => !p.allIn);
    const goShowdown = canAct.length <= 1;
    while (true) {
      for (const p of this.players) { p.streetBet = 0; p.acted = false; p.canRaise = true; if (!p.folded && !p.allIn) p.lastAction = null; }
      this.currentBet = 0;
      this.lastRaiseSize = BIG_BLIND;
      if (this.street === 'preflop') { this.board.push(this.draw(), this.draw(), this.draw()); this.street = 'flop'; }
      else if (this.street === 'flop') { this.board.push(this.draw()); this.street = 'turn'; }
      else if (this.street === 'turn') { this.board.push(this.draw()); this.street = 'river'; }
      else return this.finish(true);
      if (!goShowdown) break;
    }
    this.toAct = this.nextToAct(this.dealerSeat);
    if (this.toAct === null) this.checkRoundEnd();
  }

  /** 主池与边池：只在有玩家全下时按全下额分层（FR-048）。 */
  pots(): { amount: number; eligibleSeats: number[] }[] {
    const live = this.players.filter((p) => !p.folded);
    const levels: number[] = [...new Set(live.filter((p) => p.allIn).map((p) => p.committed))].sort((a, b) => a - b);
    levels.push(Infinity);
    const pots: { amount: number; eligibleSeats: number[] }[] = [];
    let prev = 0;
    for (const L of levels) {
      const amount = this.players.reduce((s, p) => s + Math.max(0, Math.min(p.committed, L) - prev), 0);
      const eligible = live.filter((p) => (L === Infinity ? !p.allIn : p.committed >= L)).map((p) => p.seat);
      if (amount > 0) {
        if (eligible.length === 0 && pots.length) pots[pots.length - 1].amount += amount;
        else pots.push({ amount, eligibleSeats: eligible.length ? eligible : live.map((p) => p.seat) });
      }
      prev = L;
    }
    return pots;
  }

  private finish(showdown: boolean): void {
    this.street = 'done';
    this.toAct = null;
    const won: Record<number, number> = {};
    const handInfo: Record<number, { hand: string; best: string[] }> = {};
    const live = this.players.filter((p) => !p.folded);
    if (!showdown || live.length === 1) {
      const total = this.players.reduce((s, p) => s + p.committed, 0);
      won[live[0].seat] = total;
    } else {
      const scores = new Map(live.map((p) => [p.seat, bestHand([...p.hole, ...this.board])]));
      for (const [seat, s] of scores) handInfo[seat] = { hand: s.name, best: s.best };
      for (const pot of this.pots()) {
        const elig = pot.eligibleSeats;
        let top: number[] = [];
        let topScore: number[] | null = null;
        for (const seat of elig) {
          const sc = scores.get(seat)!.score;
          const c = topScore ? compareScore(sc, topScore) : 1;
          if (c > 0) { top = [seat]; topScore = sc; } else if (c === 0) top.push(seat);
        }
        const share = Math.floor(pot.amount / top.length);
        let rem = pot.amount - share * top.length;
        for (const seat of top) won[seat] = (won[seat] ?? 0) + share;
        // 余数给庄家左侧最近的赢家（A-15）
        for (const p of this.orderFrom(this.dealerSeat + 1)) {
          if (rem <= 0) break;
          if (top.includes(p.seat)) { won[p.seat] += rem; rem = 0; }
        }
      }
    }
    const deltas: Record<number, number> = {};
    for (const p of this.players) deltas[p.seat] = (won[p.seat] ?? 0) - p.committed;
    this.result = {
      handNo: this.handNo,
      winners: Object.entries(won).filter(([, a]) => a > 0).map(([seat, amount]) => ({ seat: Number(seat), amount, ...(handInfo[Number(seat)] ? { hand: handInfo[Number(seat)].hand, bestFive: handInfo[Number(seat)].best } : {}) })),
      showdown: showdown && live.length > 1 ? live.map((p) => ({ seat: p.seat, holeCards: [...p.hole] })) : [],
      wonWithoutShowdown: !(showdown && live.length > 1),
      deltas,
    };
  }
}
