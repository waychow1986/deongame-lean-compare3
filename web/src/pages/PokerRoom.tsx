import { useEffect, useState } from 'react';
import type { PokerSeat, PokerView, RoomView } from '../../../shared/types';
import { useSession } from '../App';

const SUIT: Record<string, { name: string; sym: string; red: boolean }> = {
  s: { name: '黑桃', sym: '♠', red: false }, h: { name: '红桃', sym: '♥', red: true },
  d: { name: '方块', sym: '♦', red: true }, c: { name: '梅花', sym: '♣', red: false },
};
const rankText = (r: string) => (r === 'T' ? '10' : r);
export const cardName = (c: string) => `${SUIT[c[1]].name}${rankText(c[0])}`;
const PHASE: Record<string, string> = { waiting: '等待开始', preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌', settling: '结算中', 'between-hands': '本手结束' };
const HAND_CN: Record<string, string> = {
  'high-card': '高牌', pair: '一对', 'two-pair': '两对', 'three-of-a-kind': '三条', straight: '顺子', flush: '同花',
  'full-house': '葫芦', 'four-of-a-kind': '四条', 'straight-flush': '同花顺', 'royal-flush': '皇家同花顺',
};
const ACTION_CN: Record<string, string> = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注', allin: '全下' };

export function Card({ c, small }: { c: string | null; small?: boolean }) {
  if (!c) return <span role="img" aria-label="背面" className={`card back ${small ? 'small' : ''}`} />;
  const s = SUIT[c[1]];
  return (
    <span role="img" aria-label={cardName(c)} className={`card ${s.red ? 'red' : ''} ${small ? 'small' : ''}`}>
      <span className="rank">{rankText(c[0])}</span><span className="suit">{s.sym}</span>
    </span>
  );
}

interface Props { state: RoomView; view: PokerView; act: (path: string, body?: unknown) => Promise<boolean>; onLeave: () => Promise<void> }

// 9 个座位在椭圆桌边的位置（百分比），索引 0 为桌子正下方，顺时针
const POS = Array.from({ length: 9 }, (_, i) => {
  const a = Math.PI / 2 + (i * 2 * Math.PI) / 9;
  return { left: 50 + 40 * Math.cos(a), top: 49 + 39 * Math.sin(a) };
});

function Seat({ s, view, pos }: { s: PokerSeat; view: PokerView; pos: { left: number; top: number } }) {
  const toAct = view.toActSeat === s.seat;
  const winner = view.phase === 'between-hands' && view.lastHandResult?.winners.find((w) => w.seat === s.seat);
  const showCards = s.inHand && !s.folded;
  return (
    <div role="group" aria-label={`座位 ${s.seat} ${s.username}`} className={`seat ${toAct ? 'acting' : ''} ${s.folded ? 'folded' : ''} ${winner ? 'winner' : ''} ${view.mySeat === s.seat ? 'mine' : ''}`}
      style={{ left: `${pos.left}%`, top: `${pos.top}%` }}>
      <div className="seat-cards">
        {showCards && (s.holeCards ? s.holeCards.map((c) => <Card key={c} c={c} small />) : [<Card key="a" c={null} small />, <Card key="b" c={null} small />])}
      </div>
      <div className="seat-box">
        <div className="seat-name" title={s.username}>
          {s.isBot && <span className="tag bot">电脑</span>}{s.username}{view.mySeat === s.seat && <span className="tag">你</span>}
        </div>
        <div className={`seat-chips ${s.chips < 0 ? 'neg' : ''}`}><span className="muted small">筹码 </span><span role="status" aria-label="筹码">{s.chips}</span></div>
        <div className="seat-flags">
          {view.dealerSeat === s.seat && <span className="dealer" title="庄家">D</span>}
          {view.smallBlindSeat === s.seat && view.phase !== 'waiting' && <span className="blind">小盲</span>}
          {view.bigBlindSeat === s.seat && view.phase !== 'waiting' && <span className="blind">大盲</span>}
          {!s.isBot && !s.connected && <span className="offline-tag">已断线</span>}
          {s.allIn && <span className="allin-tag">全下</span>}
          {s.lastAction && !s.allIn && <span className="act-tag">{ACTION_CN[s.lastAction] ?? s.lastAction}</span>}
          {winner && <span className="win-tag">赢 {winner.amount}</span>}
        </div>
      </div>
      {s.streetBet > 0 && <div className="seat-bet">{s.streetBet}</div>}
    </div>
  );
}

export function PokerRoom({ state, view, act, onLeave }: Props) {
  const { user } = useSession();
  const isHost = state.hostUserId === user?.id;
  const la = view.legalActions;
  const [amount, setAmount] = useState<number>(0);
  const [, tick] = useState(0);
  useEffect(() => {
    const r = la?.raise ?? la?.bet;
    if (r) setAmount(r.min);
  }, [la?.raise?.min, la?.bet?.min, view.toActSeat, view.handNo]);
  useEffect(() => { if (!view.nextHandAt) return; const t = window.setInterval(() => tick((n) => n + 1), 500); return () => window.clearInterval(t); }, [view.nextHandAt]);

  const rot = view.mySeat ?? 0;
  const inPot = view.pots.reduce((s, p) => s + p.amount, 0);
  const seated = view.seats.filter(Boolean).length;
  const betRange = la?.raise ?? la?.bet ?? null;
  const res = view.lastHandResult;
  const secs = view.nextHandAt ? Math.max(0, Math.ceil((new Date(view.nextHandAt).getTime() - Date.now()) / 1000)) : null;
  const toActSeat = view.toActSeat !== null ? view.seats[view.toActSeat] : null;
  const canAddBot = isHost && seated < 9 && (view.phase === 'waiting' || view.phase === 'between-hands');

  return (
    <div className="pk-layout">
      <section className="table-wrap">
        <div className="table" role="region" aria-label="牌桌">
          <div className="felt">
            <div className="table-center">
              <div className="phase-pill"><span className="muted small">牌局阶段 </span><span role="status" aria-label="牌局阶段">{PHASE[view.phase]}</span>{view.handNo > 0 && <span className="muted small"> · 第 {view.handNo} 手</span>}</div>
              <ul className="board-cards" aria-label="公共牌">
                {view.board.map((c) => <li key={c}><Card c={c} /></li>)}
                {Array.from({ length: 5 - view.board.length }, (_, i) => <li key={`e${i}`} className="slot" aria-hidden="true" />)}
              </ul>
              <div className="pot"><span className="muted small">底池 </span><span role="status" aria-label="底池">{inPot}</span>
                {view.pots.length > 1 && <span className="muted small">（主池 {view.pots[0].amount}，边池 {view.pots.slice(1).map((p) => p.amount).join('、')}）</span>}
              </div>
              <div className="blinds muted small">盲注 10/20 · 每手最多投入 1000</div>
            </div>
          </div>
          {view.seats.map((s, i) => s && <Seat key={i} s={s} view={view} pos={POS[(i - rot + 9) % 9]} />)}
        </div>
      </section>

      <aside className="side-panel">
        <div className="status-box">
          <div className="muted small">当前</div>
          <div className="status-text">
            {view.phase === 'waiting' ? (seated < 2 ? '等待更多玩家入座' : isHost ? '可以开始游戏了' : '等待房主开始游戏')
              : view.phase === 'between-hands' ? `本手结束${secs !== null ? `，${secs} 秒后开始下一手` : ''}`
                : la ? '轮到你行动' : toActSeat ? `等待 ${toActSeat.username} 行动` : '发牌中…'}
          </div>
          <div className="muted small">{seated}/9 人在座{isHost && ' · 你是房主'}</div>
        </div>

        {la && (
          <div className="action-box">
            <div className="row-btns">
              <button className="btn danger" onClick={() => void act('poker/action', { type: 'fold' })}>弃牌</button>
              {la.check && <button className="btn" onClick={() => void act('poker/action', { type: 'check' })}>过牌</button>}
              {la.call !== null && <button className="btn primary" onClick={() => void act('poker/action', { type: 'call' })}>跟注 {la.call}</button>}
            </div>
            {betRange && (
              <div className="bet-row">
                <label className="field inline">
                  <span>下注金额</span>
                  <input type="number" role="spinbutton" min={betRange.min} max={betRange.max} step={10} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
                </label>
                <input type="range" aria-hidden="true" tabIndex={-1} min={betRange.min} max={betRange.max} step={10} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
                <button className="btn primary" onClick={() => void act('poker/action', { type: la.raise ? 'raise' : 'bet', amount })}>{la.raise ? '加注' : '下注'}</button>
              </div>
            )}
            {betRange && <div className="muted small">最少 {betRange.min}，最多 {betRange.max}（金额为本轮总注额）</div>}
            {la.allin !== null && <button className="btn gold block" onClick={() => void act('poker/action', { type: 'allin' })}>全下</button>}
          </div>
        )}

        {(isHost && (view.phase === 'waiting' || canAddBot)) && (
          <div className="row-btns">
            {view.phase === 'waiting' && <button className="btn primary" onClick={() => void act('poker/start')}>开始游戏</button>}
            {canAddBot && <button className="btn" onClick={() => void act('poker/add-bot')}>加入电脑玩家</button>}
          </div>
        )}

        {res && (
          <div className="card-sub">
            <h3>第 {res.handNo} 手结果</h3>
            {res.winners.map((w) => (
              <p key={w.seat}><b>{view.seats[w.seat]?.username ?? `座位 ${w.seat}`}</b> 赢得 {w.amount}{w.hand && <>（{HAND_CN[w.hand] ?? w.hand}）</>}{res.wonWithoutShowdown && '，其他玩家均已弃牌'}</p>
            ))}
            {res.showdown.length > 0 && <div className="showdown">{res.showdown.map((s) => <div key={s.seat} className="sd-row"><span className="ellipsis">{view.seats[s.seat]?.username ?? `座位 ${s.seat}`}</span>{s.holeCards.map((c) => <Card key={c} c={c} small />)}</div>)}</div>}
          </div>
        )}

        <div className="card-sub rules">
          <h3>规则</h3>
          <ul>
            <li>无限注德州扑克，小盲 10 / 大盲 20。</li>
            <li>每手牌每人最多投入 1000，超过按全下处理。</li>
            <li>筹码可以为负数，负数也能继续游戏。</li>
          </ul>
        </div>
        <div className="actions">
          <button className="btn ghost" title="一手牌进行中离开按弃牌处理" onClick={() => void onLeave()}>离开房间</button>
        </div>
      </aside>
    </div>
  );
}
