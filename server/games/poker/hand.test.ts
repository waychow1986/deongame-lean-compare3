import { describe, expect, it } from 'vitest';
import { bestHand, compareScore, fullDeck } from './cards.js';
import { PokerHand } from './hand.js';

const deckWith = (front: string[]) => [...front, ...fullDeck().filter((c) => !front.includes(c))];

describe('牌型比较', () => {
  const cmp = (a: string, b: string) => compareScore(bestHand(a.split(' ')).score, bestHand(b.split(' ')).score);
  it('牌型大小顺序', () => {
    expect(bestHand('As Ks Qs Js Ts 2d 3c'.split(' ')).name).toBe('royal-flush');
    expect(bestHand('9s 8s 7s 6s 5s 2d 3c'.split(' ')).name).toBe('straight-flush');
    expect(bestHand('9s 9h 9d 9c 5s 2d 3c'.split(' ')).name).toBe('four-of-a-kind');
    expect(bestHand('9s 9h 9d 5c 5s 2d 3c'.split(' ')).name).toBe('full-house');
    expect(bestHand('As 2s 3s 4d 5c 9d Tc'.split(' ')).name).toBe('straight');
    expect(cmp('Ah Kh 2h 3h 9h', 'As Ad Ac Kd Kc')).toBeLessThan(0);
    expect(cmp('As Ah Kd Qc 9s', 'As Ah Kd Qc 8s')).toBeGreaterThan(0);
    expect(cmp('As 2d 3c 4h 5s', '2s 3d 4c 5h 6s')).toBeLessThan(0);
  });
});

describe('一手牌流程（AC-9）', () => {
  it('两人：庄家下小盲，先行动；翻牌 3、转牌 1、河牌 1；摊牌按牌型赢底池', () => {
    // 小盲(座0=庄)先发：0:As 1:2c 0:Ad 1:7d；公共牌 Kh 8s 3d 4c 9h
    const h = new PokerHand([0, 3], 0, deckWith(['As', '2c', 'Ad', '7d', 'Kh', '8s', '3d', '4c', '9h']));
    expect(h.smallBlindSeat).toBe(0);
    expect(h.bigBlindSeat).toBe(3);
    expect(h.p(0).hole).toEqual(['As', 'Ad']);
    expect(h.toAct).toBe(0);
    h.act(0, 'call');
    expect(h.toAct).toBe(3);
    h.act(3, 'check');
    expect(h.street).toBe('flop');
    expect(h.board).toHaveLength(3);
    expect(h.toAct).toBe(3);
    h.act(3, 'bet', 40); h.act(0, 'call');
    expect(h.board).toHaveLength(4);
    h.act(3, 'check'); h.act(0, 'check');
    expect(h.board).toHaveLength(5);
    h.act(3, 'check'); h.act(0, 'check');
    expect(h.street).toBe('done');
    expect(h.result!.deltas).toEqual({ 0: 60, 3: -60 });
    expect(h.result!.winners[0]).toMatchObject({ seat: 0, amount: 120, hand: 'pair' });
    expect(h.result!.showdown).toHaveLength(2);
  });
  it('只剩一人未弃牌时直接赢得底池，不亮牌', () => {
    const h = new PokerHand([1, 2, 5], 1, fullDeck());
    expect(h.smallBlindSeat).toBe(2);
    expect(h.bigBlindSeat).toBe(5);
    expect(h.toAct).toBe(1);
    h.act(1, 'fold');
    h.act(2, 'fold');
    expect(h.result!.wonWithoutShowdown).toBe(true);
    expect(h.result!.deltas).toEqual({ 1: 0, 2: -10, 5: 10 });
    expect(h.result!.showdown).toEqual([]);
  });
  it('不轮到时不能行动；过牌与跟注的合法性', () => {
    const h = new PokerHand([0, 1, 2], 0, fullDeck());
    expect(() => h.act(1, 'fold')).toThrow(/还没轮到/);
    expect(() => h.act(0, 'check')).toThrow();
    expect(() => h.act(0, 'raise', 30)).toThrow(/最少加注到 40/);
    h.act(0, 'raise', 60);
    expect(h.legalActions(1)).toMatchObject({ call: 60, raise: { min: 100, max: 1000 } });
  });
});

describe('每手投入上限与全下（FR-046）', () => {
  it('超过 1000 的加注按全下处理，只投入到累计 1000', () => {
    const h = new PokerHand([0, 1], 0, fullDeck());
    h.act(0, 'raise', 5000);
    expect(h.p(0).committed).toBe(1000);
    expect(h.p(0).allIn).toBe(true);
    expect(h.p(0).lastAction).toBe('allin');
    h.act(1, 'call');
    expect(h.p(1).committed).toBe(1000);
    expect(h.street).toBe('done');
    expect(h.board).toHaveLength(5);
    const d = h.result!.deltas;
    expect(d[0] + d[1]).toBe(0);
  });
  it('边池：主池与边池分别结算', () => {
    const h = new PokerHand([0, 1, 2], 0, fullDeck());
    h.act(0, 'raise', 100);
    h.act(1, 'call');
    h.act(2, 'call');
    // 翻牌：座1 全下，座2 跟，座0 弃
    h.act(1, 'allin'); h.act(2, 'call'); h.act(0, 'fold');
    expect(h.street).toBe('done');
    const sum = Object.values(h.result!.deltas).reduce((a, b) => a + b, 0);
    expect(sum).toBe(0);
    expect(h.result!.deltas[0]).toBe(-100);
  });
  it('强制弃牌（离开）', () => {
    const h = new PokerHand([0, 1, 2], 0, fullDeck());
    h.forceFold(2);
    expect(h.p(2).folded).toBe(true);
    expect(h.toAct).toBe(0);
  });
});

describe('底池分层', () => {
  it('没有全下时只有一个主池', () => {
    const h = new PokerHand([0, 1, 2], 0, fullDeck());
    expect(h.pots()).toEqual([{ amount: 30, eligibleSeats: [0, 1, 2] }]);
  });
});
