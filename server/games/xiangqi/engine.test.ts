import { describe, expect, it } from 'vitest';
import { Rng } from '../../rng.js';
import { chooseBotMove } from './bot.js';
import { Board, isValidLayout, parseSq, randomLayout, sq, startSquares, type Layout, type XPiece } from './engine.js';
import type { PieceType, Side } from '../../../shared/types.js';

const P = (s: string, side: Side, type: PieceType, revealed = true): XPiece => { const [x, y] = parseSq(s); return { side, type, revealed, x, y }; };
const targets = (b: Board, s: string) => { const [x, y] = parseSq(s); return b.targets(b.at(x, y)!).map(([a, c]) => sq(a, c)).sort(); };
const allRooks = (side: Side): Layout => Object.fromEntries(Object.entries(startSquares(side)).filter(([, t]) => t !== 'K').map(([s]) => [s, 'R' as PieceType]));

describe('开局（AC-3）', () => {
  it('每方 15 个盖子位于开局格，将帅翻开在标准位置', () => {
    const rng = new Rng('x');
    const b = Board.initial(randomLayout(rng, 'red'), randomLayout(rng, 'black'));
    expect(b.pieces).toHaveLength(32);
    expect(b.at(4, 0)).toMatchObject({ type: 'K', revealed: true, side: 'red' });
    expect(b.at(4, 9)).toMatchObject({ type: 'K', revealed: true, side: 'black' });
    expect(b.pieces.filter((p) => !p.revealed)).toHaveLength(30);
  });
  it('洗子是每方 15 枚在己方开局格内的排列，且 20 局中至少两局不同', () => {
    const seen = new Set<string>();
    const rng = new Rng();
    for (let i = 0; i < 20; i++) {
      const l = randomLayout(rng, 'red');
      expect(isValidLayout('red', l)).toBe(true);
      seen.add(JSON.stringify(l));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('盖子按位置类型走（AC-4）', () => {
  // 让所有盖子真实身份为车，验证走法仍按位置类型
  const b = () => Board.initial(allRooks('red'), allRooks('black'));
  it('马位盖子只能走日字（蹩马腿）', () => {
    expect(targets(b(), 'b0')).toEqual(['a2', 'c2']);
  });
  it('车位盖子按车走', () => { expect(targets(b(), 'a0')).toEqual(['a1', 'a2']); });
  it('炮位盖子按炮走，隔子吃', () => { expect(targets(b(), 'b2')).toContain('b9'); expect(targets(b(), 'b2')).toContain('b1'); });
  it('象位盖子按象走，士位盖子限九宫', () => {
    expect(targets(b(), 'c0')).toEqual(['a2', 'e2']);
    expect(targets(b(), 'd0')).toEqual(['e1']);
  });
  it('兵位盖子只能前进一格', () => { expect(targets(b(), 'a3')).toEqual(['a4']); });
  it('走后翻开为真实身份', () => {
    const board = b();
    expect(board.isLegal('red', { from: 'b0', to: 'b1' })).toBe(false);
    expect(board.isLegal('red', { from: 'b0', to: 'c2' })).toBe(true);
    board.apply([1, 0], [2, 2]);
    expect(board.at(2, 2)).toMatchObject({ revealed: true, type: 'R' });
    expect(targets(board, 'c2')).toContain('c1');
  });
});

describe('翻开后的走法（AC-5）', () => {
  it('翻开的象可以过河并在对方半场继续走，仍受塞象眼', () => {
    const b = new Board([P('e0', 'red', 'K'), P('d9', 'black', 'K'), P('c4', 'red', 'B')]);
    expect(targets(b, 'c4')).toEqual(['a2', 'a6', 'e2', 'e6']);
    b.apply([2, 4], [4, 6]);
    expect(targets(b, 'e6')).toEqual(['c4', 'c8', 'g4', 'g8']);
    b.pieces.push(P('f7', 'black', 'P'));
    expect(targets(b, 'e6')).toEqual(['c4', 'c8', 'g4']);
  });
  it('翻开的士不受九宫限制', () => {
    const b = new Board([P('e0', 'red', 'K'), P('d9', 'black', 'K'), P('a5', 'red', 'A')]);
    expect(targets(b, 'a5')).toEqual(['b4', 'b6']);
  });
  it('兵按当前所在半场决定能否横走', () => {
    const b = new Board([P('e0', 'red', 'K'), P('d9', 'black', 'K'), P('c5', 'red', 'P'), P('g2', 'red', 'P')]);
    expect(targets(b, 'c5')).toEqual(['b5', 'c6', 'd5']);
    expect(targets(b, 'g2')).toEqual(['g3']);
  });
  it('将帅照面与送将不合法', () => {
    const b = new Board([P('e0', 'red', 'K'), P('d9', 'black', 'K'), P('d5', 'black', 'R')]);
    expect(b.isLegal('red', { from: 'e0', to: 'd0' })).toBe(false);
    expect(b.isLegal('red', { from: 'e0', to: 'e1' })).toBe(true);
  });
});

describe('终局', () => {
  it('将死：无合法着法且被将', () => {
    const b = new Board([P('e0', 'red', 'K'), P('e9', 'black', 'K'), P('a1', 'black', 'R'), P('b0', 'black', 'R')]);
    expect(b.inCheck('red')).toBe(true);
    expect(b.legalMoves('red')).toHaveLength(0);
  });
  it('困毙：无合法着法且未被将', () => {
    const b = new Board([P('d0', 'red', 'K'), P('e9', 'black', 'K'), P('a1', 'black', 'R'), P('e8', 'black', 'R')]);
    expect(b.inCheck('red')).toBe(false);
    expect(b.legalMoves('red')).toHaveLength(0);
  });
});

describe('电脑（AC-7）', () => {
  it('从开局起总是走出合法的一步，且只用过滤后的视图', () => {
    const rng = new Rng('bot');
    const board = Board.initial(randomLayout(rng, 'red'), randomLayout(rng, 'black'));
    let side: Side = 'red';
    for (let i = 0; i < 30; i++) {
      const view = { pieces: board.pieces.map((p) => ({ square: sq(p.x, p.y), side: p.side, revealed: p.revealed, ...(p.revealed ? { type: p.type } : {}) })), captured: [] };
      const m = chooseBotMove(view, side, rng);
      if (!m) break;
      expect(board.isLegal(side, m)).toBe(true);
      board.apply(parseSq(m.from), parseSq(m.to));
      side = side === 'red' ? 'black' : 'red';
    }
  });
});
