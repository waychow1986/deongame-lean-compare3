import type { PieceType, Side, XPieceView } from '../../../shared/types.js';
import { Rng } from '../../rng.js';
import { Board, HIDDEN_POOL, parseSq, type Move, type XPiece } from './engine.js';

/** 盲棋电脑：只接收按观察者过滤后的棋子列表（看不到盖子身份，TD-006/TD-011），2 层 alpha-beta。 */
const VALUE: Record<PieceType, number> = { K: 1000, R: 9, C: 4.5, N: 4, B: 2, A: 2, P: 1 };

function hiddenAverage(pieces: XPieceView[], captured: { side: Side; type: PieceType }[], side: Side): number {
  const pool = [...HIDDEN_POOL];
  const known = [
    ...pieces.filter((p) => p.side === side && p.revealed && p.type && p.type !== 'K').map((p) => p.type as PieceType),
    ...captured.filter((c) => c.side === side).map((c) => c.type),
  ];
  for (const t of known) { const i = pool.indexOf(t); if (i >= 0) pool.splice(i, 1); }
  if (pool.length === 0) return 3;
  return pool.reduce((s, t) => s + VALUE[t], 0) / pool.length;
}

function evaluate(b: Board, side: Side, avg: Record<Side, number>): number {
  let s = 0;
  for (const p of b.pieces) {
    const v = p.revealed && p.type ? VALUE[p.type] : avg[p.side];
    s += p.side === side ? v : -v;
  }
  return s;
}

export function chooseBotMove(view: { pieces: XPieceView[]; captured: { side: Side; type: PieceType }[] }, side: Side, rng: Rng): Move | null {
  const pieces: XPiece[] = view.pieces.map((p) => {
    const [x, y] = parseSq(p.square);
    return { side: p.side, type: p.revealed ? p.type : undefined, revealed: p.revealed, x, y };
  });
  const board = new Board(pieces);
  const enemy: Side = side === 'red' ? 'black' : 'red';
  const avg = { red: hiddenAverage(view.pieces, view.captured, 'red'), black: hiddenAverage(view.pieces, view.captured, 'black') };
  const moves = board.legalMoves(side);
  if (moves.length === 0) return null;
  let best = -Infinity;
  let bestMoves: Move[] = [];
  for (const m of moves) {
    const b1 = board.clone();
    b1.apply(parseSq(m.from), parseSq(m.to));
    const replies = b1.legalMoves(enemy);
    let worst: number;
    if (replies.length === 0) worst = 10000;
    else {
      worst = Infinity;
      for (const r of replies) {
        const b2 = b1.clone();
        b2.apply(parseSq(r.from), parseSq(r.to));
        const v = evaluate(b2, side, avg) - (b2.inCheck(side) ? 0.5 : 0);
        if (v < worst) worst = v;
        if (worst <= best) break; // alpha 剪枝
      }
    }
    if (worst > best + 1e-9) { best = worst; bestMoves = [m]; } else if (Math.abs(worst - best) < 1e-9) bestMoves.push(m);
  }
  return bestMoves[rng.int(bestMoves.length)];
}
