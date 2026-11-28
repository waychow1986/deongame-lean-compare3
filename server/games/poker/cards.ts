/** 扑克牌与牌型比较（7 选 5）。牌为两字符：点数 2-9TJQKA + 花色 shdc。 */
export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

export function fullDeck(): string[] {
  const out: string[] = [];
  for (const s of SUITS) for (const r of RANKS) out.push(r + s);
  return out;
}

export const isCard = (c: string): boolean => c.length === 2 && RANKS.includes(c[0]) && SUITS.includes(c[1]);

export const HAND_NAMES = ['high-card', 'pair', 'two-pair', 'three-of-a-kind', 'straight', 'flush', 'full-house', 'four-of-a-kind', 'straight-flush', 'royal-flush'] as const;

export interface HandScore { score: number[]; name: string; best: string[] }

function score5(cards: string[]): number[] {
  const ranks = cards.map((c) => RANKS.indexOf(c[0])).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniq = [...new Set(ranks)];
  let straightHigh = -1;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 12 && ranks[1] === 3) straightHigh = 3; // A-2-3-4-5
  }
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map((g) => g[0]);
  if (straightHigh >= 0 && flush) return [straightHigh === 12 ? 9 : 8, straightHigh];
  if (groups[0][1] === 4) return [7, ...byGroup];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...byGroup];
  if (flush) return [5, ...ranks];
  if (straightHigh >= 0) return [4, straightHigh];
  if (groups[0][1] === 3) return [3, ...byGroup];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...byGroup];
  if (groups[0][1] === 2) return [1, ...byGroup];
  return [0, ...ranks];
}

export function compareScore(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

export function bestHand(cards: string[]): HandScore {
  let best: HandScore | null = null;
  const n = cards.length;
  const idx = [0, 1, 2, 3, 4];
  const combos: string[][] = [];
  if (n <= 5) combos.push(cards);
  else {
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) combos.push([cards[a], cards[b], cards[c], cards[d], cards[e]]);
  }
  void idx;
  for (const combo of combos) {
    const s = score5(combo);
    if (!best || compareScore(s, best.score) > 0) best = { score: s, name: HAND_NAMES[s[0]], best: combo };
  }
  return best as HandScore;
}
