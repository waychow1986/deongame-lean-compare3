import type { PieceType, Side } from '../../../shared/types.js';
import type { Rng } from '../../rng.js';

/** 盲棋（揭棋）规则引擎：纯逻辑，不访问网络与数据库。 */
export interface XPiece {
  side: Side;
  /** 真实身份；在电脑的推演中，已移动但身份未知的棋子为 undefined（不产生着法）。 */
  type: PieceType | undefined;
  revealed: boolean;
  x: number;
  y: number;
}

export interface Move { from: string; to: string }

const FILES = 'abcdefghi';
export const sq = (x: number, y: number): string => FILES[x] + String(y);
export const parseSq = (s: string): [number, number] => [FILES.indexOf(s[0]), Number(s[1])];
export const isSquare = (s: string): boolean => /^[a-i][0-9]$/.test(s);

/** 红方开局位置（黑方按行镜像 y -> 9-y）。 */
const RED_START: Record<string, PieceType> = {
  a0: 'R', b0: 'N', c0: 'B', d0: 'A', e0: 'K', f0: 'A', g0: 'B', h0: 'N', i0: 'R',
  b2: 'C', h2: 'C', a3: 'P', c3: 'P', e3: 'P', g3: 'P', i3: 'P',
};

export function startSquares(side: Side): Record<string, PieceType> {
  const out: Record<string, PieceType> = {};
  for (const [s, t] of Object.entries(RED_START)) {
    const [x, y] = parseSq(s);
    out[sq(x, side === 'red' ? y : 9 - y)] = t;
  }
  return out;
}

/** 某方开局格对应的棋子类型（位置类型），不是开局格返回 undefined。 */
export function positionType(side: Side, x: number, y: number): PieceType | undefined {
  return startSquares(side)[sq(x, y)];
}

export const HIDDEN_POOL: PieceType[] = ['R', 'R', 'N', 'N', 'B', 'B', 'A', 'A', 'C', 'C', 'P', 'P', 'P', 'P', 'P'];

export type Layout = Record<string, PieceType>;

export function randomLayout(rng: Rng, side: Side): Layout {
  const squares = Object.keys(startSquares(side)).filter((s) => startSquares(side)[s] !== 'K');
  const pool = rng.shuffle([...HIDDEN_POOL]);
  const out: Layout = {};
  squares.forEach((s, i) => { out[s] = pool[i]; });
  return out;
}

export function isValidLayout(side: Side, layout: Layout): boolean {
  const squares = Object.keys(startSquares(side)).filter((s) => startSquares(side)[s] !== 'K');
  const keys = Object.keys(layout);
  if (keys.length !== 15 || !keys.every((k) => squares.includes(k))) return false;
  const a = Object.values(layout).sort().join('');
  return a === [...HIDDEN_POOL].sort().join('');
}

export class Board {
  pieces: XPiece[];
  constructor(pieces: XPiece[]) { this.pieces = pieces; }

  static initial(red: Layout, black: Layout): Board {
    const pieces: XPiece[] = [];
    for (const side of ['red', 'black'] as Side[]) {
      const layout = side === 'red' ? red : black;
      for (const [s, t] of Object.entries(startSquares(side))) {
        const [x, y] = parseSq(s);
        if (t === 'K') pieces.push({ side, type: 'K', revealed: true, x, y });
        else pieces.push({ side, type: layout[s], revealed: false, x, y });
      }
    }
    return new Board(pieces);
  }

  clone(): Board { return new Board(this.pieces.map((p) => ({ ...p }))); }

  at(x: number, y: number): XPiece | undefined { return this.pieces.find((p) => p.x === x && p.y === y); }

  /** 走法类型：盖着的按位置类型，翻开的按真实身份。 */
  moveType(p: XPiece): PieceType | undefined {
    return p.revealed ? p.type : positionType(p.side, p.x, p.y);
  }

  king(side: Side): XPiece | undefined { return this.pieces.find((p) => p.side === side && p.type === 'K'); }

  /** 伪合法目标格（不检查是否送将）。 */
  targets(p: XPiece): [number, number][] {
    const t = this.moveType(p);
    const out: [number, number][] = [];
    const inBoard = (x: number, y: number) => x >= 0 && x <= 8 && y >= 0 && y <= 9;
    const canLand = (x: number, y: number) => { const q = this.at(x, y); return !q || q.side !== p.side; };
    const inPalace = (x: number, y: number) => x >= 3 && x <= 5 && (p.side === 'red' ? y <= 2 : y >= 7);
    const ownHalf = (y: number) => (p.side === 'red' ? y <= 4 : y >= 5);
    const { x, y } = p;
    switch (t) {
      case 'K':
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (inBoard(nx, ny) && inPalace(nx, ny) && canLand(nx, ny)) out.push([nx, ny]);
        }
        break;
      case 'A':
        for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nx = x + dx, ny = y + dy;
          // 盖着的士第一次移动按正常士走法（九宫内）；翻开后不受九宫限制（FR-026）
          if (inBoard(nx, ny) && (p.revealed || inPalace(nx, ny)) && canLand(nx, ny)) out.push([nx, ny]);
        }
        break;
      case 'B':
        for (const [dx, dy] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
          const nx = x + dx, ny = y + dy;
          if (!inBoard(nx, ny) || this.at(x + dx / 2, y + dy / 2)) continue; // 塞象眼
          if (!p.revealed && !ownHalf(ny)) continue; // 盖着时按正常象走法
          if (canLand(nx, ny)) out.push([nx, ny]);
        }
        break;
      case 'N':
        for (const [dx, dy, lx, ly] of [[1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1], [2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0]]) {
          const nx = x + dx, ny = y + dy;
          if (inBoard(nx, ny) && !this.at(x + lx, y + ly) && canLand(nx, ny)) out.push([nx, ny]);
        }
        break;
      case 'R':
      case 'C':
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          let nx = x + dx, ny = y + dy;
          let screened = false;
          while (inBoard(nx, ny)) {
            const q = this.at(nx, ny);
            if (!screened) {
              if (!q) out.push([nx, ny]);
              else {
                if (t === 'R') { if (q.side !== p.side) out.push([nx, ny]); break; }
                screened = true;
              }
            } else if (q) {
              if (q.side !== p.side) out.push([nx, ny]);
              break;
            }
            nx += dx; ny += dy;
          }
        }
        break;
      case 'P': {
        const fwd = p.side === 'red' ? 1 : -1;
        if (inBoard(x, y + fwd) && canLand(x, y + fwd)) out.push([x, y + fwd]);
        if (!ownHalf(y)) {
          for (const dx of [1, -1]) if (inBoard(x + dx, y) && canLand(x + dx, y)) out.push([x + dx, y]);
        }
        break;
      }
      default:
        break;
    }
    return out;
  }

  attacked(side: Side, x: number, y: number): boolean {
    const enemy: Side = side === 'red' ? 'black' : 'red';
    return this.pieces.some((p) => p.side === enemy && this.targets(p).some(([tx, ty]) => tx === x && ty === y));
  }

  kingsFacing(): boolean {
    const r = this.king('red'), b = this.king('black');
    if (!r || !b || r.x !== b.x) return false;
    for (let yy = Math.min(r.y, b.y) + 1; yy < Math.max(r.y, b.y); yy++) if (this.at(r.x, yy)) return false;
    return true;
  }

  inCheck(side: Side): boolean {
    const k = this.king(side);
    if (!k) return true;
    return this.attacked(side, k.x, k.y);
  }

  /** 应用着法（不校验），返回被吃的棋子。走动的盖子翻开。 */
  apply(from: [number, number], to: [number, number]): { moved: XPiece; captured?: XPiece; wasHidden: boolean } {
    const p = this.at(from[0], from[1]);
    if (!p) throw new Error('no piece');
    const captured = this.at(to[0], to[1]);
    if (captured) this.pieces = this.pieces.filter((q) => q !== captured);
    const wasHidden = !p.revealed;
    p.x = to[0]; p.y = to[1]; p.revealed = true;
    return { moved: p, captured, wasHidden };
  }

  legalMoves(side: Side): Move[] {
    const out: Move[] = [];
    for (const p of this.pieces.filter((q) => q.side === side)) {
      for (const [tx, ty] of this.targets(p)) {
        if (this.isSafe(side, [p.x, p.y], [tx, ty])) out.push({ from: sq(p.x, p.y), to: sq(tx, ty) });
      }
    }
    return out;
  }

  private isSafe(side: Side, from: [number, number], to: [number, number]): boolean {
    const b = this.clone();
    b.apply(from, to);
    return !b.inCheck(side) && !b.kingsFacing();
  }

  isLegal(side: Side, m: Move): boolean {
    if (!isSquare(m.from) || !isSquare(m.to)) return false;
    const [fx, fy] = parseSq(m.from);
    const [tx, ty] = parseSq(m.to);
    const p = this.at(fx, fy);
    if (!p || p.side !== side) return false;
    if (!this.targets(p).some(([x, y]) => x === tx && y === ty)) return false;
    return this.isSafe(side, [fx, fy], [tx, ty]);
  }
}
