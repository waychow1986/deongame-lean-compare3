import type { LegalActions } from '../../../shared/types.js';
import { Rng } from '../../rng.js';
import { RANKS, bestHand } from './cards.js';
import type { ActionType } from './hand.js';

/** 德州扑克电脑玩家：只读自己的底牌与公共信息（TD-012）。 */
export function chooseBotAction(hole: string[], board: string[], legal: LegalActions, rng: Rng): { type: ActionType; amount?: number } {
  let strength: number;
  if (board.length === 0) {
    const [a, b] = hole.map((c) => RANKS.indexOf(c[0]));
    strength = (a === b ? 0.5 + a / 24 : (Math.max(a, b) + Math.min(a, b) / 2) / 24) + (hole[0][1] === hole[1][1] ? 0.05 : 0);
  } else {
    const cat = bestHand([...hole, ...board]).score[0];
    strength = Math.min(1, 0.25 + cat * 0.2);
  }
  strength += (rng.next() - 0.5) * 0.15;
  const r = legal.raise ?? legal.bet;
  if (strength > 0.75 && r) {
    return { type: legal.raise ? 'raise' : 'bet', amount: Math.min(r.max, r.min * 2) };
  }
  if (legal.check) return { type: 'check' };
  if (legal.call !== null && (strength > 0.35 || legal.call <= 40)) return { type: 'call' };
  return { type: 'fold' };
}
