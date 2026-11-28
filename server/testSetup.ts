import type { PieceType, Side } from '../shared/types.js';
import { E } from './errors.js';
import { isSquare, isValidLayout, positionType } from './games/xiangqi/engine.js';
import { isCard } from './games/poker/cards.js';
import type { TestSetup } from './hub.js';

const TYPES = ['K', 'A', 'B', 'N', 'R', 'C', 'P'];

/** 校验测试造数 testSetup（TD-014）。 */
export function validateTestSetup(raw: unknown): TestSetup {
  const bad = (m: string) => E.validation(`testSetup 不正确：${m}`, { testSetup: m });
  if (!raw || typeof raw !== 'object') throw bad('必须是对象');
  const t = raw as Record<string, unknown>;
  const allowed = ['seed', 'xiangqiLayout', 'xiangqiPosition', 'pokerDecks', 'fastTimers'];
  for (const k of Object.keys(t)) if (!allowed.includes(k)) throw bad(`未知字段 ${k}`);
  const out: TestSetup = {};
  if (t.seed !== undefined) { if (typeof t.seed !== 'string') throw bad('seed'); out.seed = t.seed; }
  if (t.fastTimers !== undefined) { if (typeof t.fastTimers !== 'boolean') throw bad('fastTimers'); out.fastTimers = t.fastTimers; }
  if (t.xiangqiLayout !== undefined && t.xiangqiPosition !== undefined) throw bad('xiangqiLayout 与 xiangqiPosition 互斥');
  if (t.xiangqiLayout !== undefined) {
    const l = t.xiangqiLayout as { red: Record<string, PieceType>; black: Record<string, PieceType> };
    if (!l || typeof l !== 'object' || !isValidLayout('red', l.red ?? {}) || !isValidLayout('black', l.black ?? {})) throw bad('xiangqiLayout');
    out.xiangqiLayout = { red: { ...l.red }, black: { ...l.black } };
  }
  if (t.xiangqiPosition !== undefined) {
    const p = t.xiangqiPosition as TestSetup['xiangqiPosition'];
    if (!p || !Array.isArray(p.pieces) || (p.turn !== 'red' && p.turn !== 'black')) throw bad('xiangqiPosition');
    const seen = new Set<string>();
    for (const pc of p.pieces) {
      if (!pc || !isSquare(pc.square) || !TYPES.includes(pc.type) || (pc.side !== 'red' && pc.side !== 'black') || typeof pc.revealed !== 'boolean') throw bad('棋子');
      if (seen.has(pc.square)) throw bad('格子重复');
      seen.add(pc.square);
      if (!pc.revealed && pc.type !== 'K') {
        const x = 'abcdefghi'.indexOf(pc.square[0]);
        const pt = positionType(pc.side as Side, x, Number(pc.square[1]));
        if (!pt || pt === 'K') throw bad('盖着的棋子必须位于开局格');
      }
    }
    for (const side of ['red', 'black']) if (p.pieces.filter((pc) => pc.side === side && pc.type === 'K').length !== 1) throw bad('每方恰好一个将帅');
    out.xiangqiPosition = { pieces: p.pieces.map((pc) => ({ ...pc })), turn: p.turn };
  }
  if (t.pokerDecks !== undefined) {
    const d = t.pokerDecks;
    if (!Array.isArray(d) || !d.every((deck) => Array.isArray(deck) && deck.every((c) => typeof c === 'string' && isCard(c)) && new Set(deck).size === deck.length && deck.length <= 52)) throw bad('pokerDecks');
    out.pokerDecks = d.map((deck: string[]) => [...deck]);
  }
  return out;
}
