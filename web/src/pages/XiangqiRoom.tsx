import { useMemo, useState } from 'react';
import type { Member, PieceType, RoomView, Side, XiangqiView } from '../../../shared/types';
import { Board, parseSq, sq, type XPiece } from '../../../server/games/xiangqi/engine';
import { useSession } from '../App';

const NAMES: Record<Side, Record<PieceType, string>> = {
  red: { K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵' },
  black: { K: '将', A: '士', B: '象', N: '马', R: '车', C: '炮', P: '卒' },
};
const SIDE_CN: Record<Side, string> = { red: '红方', black: '黑方' };
const REASON: Record<string, string> = { checkmate: '将死', stalemate: '困毙', resign: '认输', leave: '离开', draw: '和棋' };
const CELL = 50;
const PAD = 32;

interface Props { state: RoomView; view: XiangqiView; act: (path: string, body?: unknown) => Promise<boolean>; onLeave: () => Promise<void> }

export function statusText(state: RoomView, v: XiangqiView): string {
  if (v.result) return v.result.winner ? `${SIDE_CN[v.result.winner]}胜（${REASON[v.result.reason]}）` : '和棋';
  if (state.status === 'waiting') return '等待对手加入';
  const opp = v.mySide === 'red' ? v.black : v.red;
  if (opp && !opp.connected) return '对方已断线';
  if (v.botThinking) return '电脑思考中';
  return `轮到${SIDE_CN[v.turn]}`;
}

function PlayerCard({ m, side, active, me }: { m: Member | null; side: Side; active: boolean; me: boolean }) {
  return (
    <div className={`player-card ${active ? 'active' : ''}`}>
      <div className={`piece-badge ${side}`} aria-hidden="true">{side === 'red' ? '帅' : '将'}</div>
      <div className="player-info">
        <div className="player-name" title={m?.username}>{m ? m.username : '等待加入…'}{me && <span className="tag">你</span>}{m?.isBot && m.username !== "电脑" && <span className="tag bot">电脑</span>}</div>
        <div className="muted small">{SIDE_CN[side]}{m && !m.isBot && <> · <span className={m.connected ? 'online' : 'offline'}>{m.connected ? '在线' : '已断线'}</span></>}</div>
      </div>
      {active && <span className="turn-dot" aria-hidden="true" />}
    </div>
  );
}

export function XiangqiRoom({ state, view, act, onLeave }: Props) {
  const { user } = useSession();
  const [sel, setSel] = useState<string | null>(null);
  const flip = view.mySide === 'black';
  const playing = state.status === 'playing' && !view.result;
  const myTurn = playing && view.turn === view.mySide && !view.botThinking;

  const board = useMemo(() => new Board(view.pieces.map((p): XPiece => { const [x, y] = parseSq(p.square); return { side: p.side, type: p.type, revealed: p.revealed, x, y }; })), [view.pieces]);
  const targets = useMemo(() => {
    if (!sel || !myTurn) return new Set<string>();
    return new Set(board.legalMoves(view.mySide).filter((m) => m.from === sel).map((m) => m.to));
  }, [sel, myTurn, board, view.mySide]);
  const pieceAt = (s: string) => view.pieces.find((p) => p.square === s);

  const click = async (s: string) => {
    if (!myTurn) return;
    const p = pieceAt(s);
    if (p && p.side === view.mySide) { setSel(sel === s ? null : s); return; }
    if (sel) {
      const from = sel;
      setSel(null);
      await act('xiangqi/move', { from, to: s });
    }
  };

  const rows = [];
  for (let r = 0; r < 10; r++) {
    const cells = [];
    for (let c = 0; c < 9; c++) {
      const x = flip ? 8 - c : c;
      const y = flip ? r : 9 - r;
      const s = sq(x, y);
      const p = pieceAt(s);
      const label = p ? `${s} ${SIDE_CN[p.side]} ${p.revealed && p.type ? NAMES[p.side][p.type] : '暗子'}` : `${s} 空`;
      const last = view.lastMove && (view.lastMove.from === s || view.lastMove.to === s);
      cells.push(
        <div key={s} role="gridcell" aria-label={label} aria-selected={sel === s} tabIndex={-1}
          className={`cell ${targets.has(s) ? 'target' : ''} ${last ? 'last' : ''}`}
          style={{ left: PAD + c * CELL - CELL / 2, top: PAD + r * CELL - CELL / 2, width: CELL, height: CELL }}
          onClick={() => void click(s)}>
          {p && (
            <span className={`piece ${p.side} ${p.revealed ? '' : 'hidden'} ${sel === s ? 'sel' : ''} ${p.type === 'K' && view.inCheck === p.side ? 'check' : ''}`}>
              {p.revealed && p.type ? NAMES[p.side][p.type] : ''}
            </span>
          )}
          {!p && targets.has(s) && <span className="dot" />}
          {p && targets.has(s) && <span className="ring" />}
        </div>,
      );
    }
    rows.push(<div role="row" key={r} className="grid-row">{cells}</div>);
  }

  const W = PAD * 2 + CELL * 8;
  const H = PAD * 2 + CELL * 9;
  const lines = [];
  for (let i = 0; i < 10; i++) lines.push(<line key={`h${i}`} x1={PAD} y1={PAD + i * CELL} x2={PAD + 8 * CELL} y2={PAD + i * CELL} />);
  for (let i = 0; i < 9; i++) {
    if (i === 0 || i === 8) lines.push(<line key={`v${i}`} x1={PAD + i * CELL} y1={PAD} x2={PAD + i * CELL} y2={PAD + 9 * CELL} />);
    else {
      lines.push(<line key={`v${i}a`} x1={PAD + i * CELL} y1={PAD} x2={PAD + i * CELL} y2={PAD + 4 * CELL} />);
      lines.push(<line key={`v${i}b`} x1={PAD + i * CELL} y1={PAD + 5 * CELL} x2={PAD + i * CELL} y2={PAD + 9 * CELL} />);
    }
  }
  const palace = (top: number) => [
    <line key={`p${top}a`} x1={PAD + 3 * CELL} y1={PAD + top * CELL} x2={PAD + 5 * CELL} y2={PAD + (top + 2) * CELL} />,
    <line key={`p${top}b`} x1={PAD + 5 * CELL} y1={PAD + top * CELL} x2={PAD + 3 * CELL} y2={PAD + (top + 2) * CELL} />,
  ];

  const status = statusText(state, view);
  const myChange = view.result?.scoreChanges.find((c) => c.userId === user?.id);
  const delta = myChange ? myChange.after - myChange.before : null;
  const iWon = view.result && view.result.winner === view.mySide;
  const top = flip ? view.red : view.black;
  const bottom = flip ? view.black : view.red;

  return (
    <div className="xq-layout">
      <section className="board-wrap">
        <PlayerCard m={top} side={flip ? 'red' : 'black'} active={playing && view.turn === (flip ? 'red' : 'black')} me={false} />
        <div className="board" role="grid" aria-label="棋盘" style={{ width: W, height: H }}>
          <svg width={W} height={H} className="board-svg" aria-hidden="true">
            <rect x={PAD - 10} y={PAD - 10} width={CELL * 8 + 20} height={CELL * 9 + 20} className="frame" />
            <g className="lines">{lines}{palace(0)}{palace(7)}</g>
            <text x={PAD + 2 * CELL} y={PAD + 4.5 * CELL + 8} className="river">楚 河</text>
            <text x={PAD + 6 * CELL} y={PAD + 4.5 * CELL + 8} className="river">汉 界</text>
          </svg>
          {rows}
        </div>
        <PlayerCard m={bottom} side={view.mySide} active={playing && view.turn === view.mySide} me />
      </section>

      <aside className="side-panel">
        <div className={`status-box ${view.inCheck && playing ? 'warn' : ''}`}>
          <div className="muted small">对局状态</div>
          <div className="status-text" role="status" aria-label="对局状态">{status}</div>
          <div className="muted small">你执{SIDE_CN[view.mySide]} · {view.mode === 'bot' ? '人机对局' : '联机对局'}{view.inCheck && playing ? ` · ${SIDE_CN[view.inCheck]}被将军` : ''}</div>
        </div>

        {view.drawOffer && playing && (
          view.drawOffer.by === view.mySide ? <div className="note">已向对方提和，等待答复…</div> : (
            <div className="note">
              <div>对方提出和棋</div>
              <div className="row-btns">
                <button className="btn primary" onClick={() => void act('xiangqi/respond-draw', { accept: true })}>同意和棋</button>
                <button className="btn" onClick={() => void act('xiangqi/respond-draw', { accept: false })}>拒绝和棋</button>
              </div>
            </div>
          )
        )}

        <div className="card-sub">
          <h3>最近一步</h3>
          {view.lastMove ? (
            <p>{SIDE_CN[view.lastMove.side]}：{view.lastMove.from} → {view.lastMove.to}
              {view.lastMove.revealedType && <>，翻开为「{NAMES[view.lastMove.side][view.lastMove.revealedType]}」</>}
              {view.lastMove.captured && <>，吃掉{SIDE_CN[view.lastMove.captured.side]}「{NAMES[view.lastMove.captured.side][view.lastMove.captured.type]}」</>}
            </p>
          ) : <p className="muted">尚未走子</p>}
        </div>

        <div className="card-sub">
          <h3>被吃的棋子</h3>
          {(['red', 'black'] as Side[]).map((s) => (
            <div key={s} className="captured-row">
              <span className="muted small">{SIDE_CN[s]}</span>
              <span className="captured">{view.captured.filter((c) => c.side === s).map((c, i) => <span key={i} className={`mini ${s}`} title={c.wasHidden ? '被吃时为暗子' : ''}>{NAMES[s][c.type]}</span>)}
                {view.captured.filter((c) => c.side === s).length === 0 && <span className="muted small">无</span>}</span>
            </div>
          ))}
        </div>

        <div className="card-sub rules">
          <h3>盲棋规则</h3>
          <ul>
            <li>暗子第一次按所在位置的棋子走法移动，走后翻开。</li>
            <li>翻开后按真实身份走，象、士可以过河，士不受九宫限制。</li>
            <li>胜 +10 分，负 −10 分（最低 0），和棋不变。</li>
          </ul>
        </div>

        <div className="actions">
          {playing && <button className="btn danger" title="认输将判负" onClick={() => void act('xiangqi/resign')}>认输</button>}
          {playing && view.mode === 'online' && !view.drawOffer && <button className="btn" onClick={() => void act('xiangqi/offer-draw')}>提和</button>}
          <button className="btn ghost" title="对局进行中离开按认输处理" onClick={() => void onLeave()}>离开房间</button>
        </div>
      </aside>

      {view.result && (
        <div className="modal-backdrop">
          <div className="modal result" role="dialog" aria-modal="true" aria-labelledby="result-title">
            <div className={`result-emblem ${view.result.winner === null ? 'draw' : iWon ? 'win' : 'lose'}`} aria-hidden="true">{view.result.winner === null ? '和' : iWon ? '胜' : '负'}</div>
            <h2 id="result-title">对局结束</h2>
            <p className="result-line">{status}</p>
            <p className="result-score">{delta === null ? '积分结算中…' : delta > 0 ? `积分 +${delta}` : delta < 0 ? `积分 ${delta}` : '积分 不变'}</p>
            {myChange && <p className="muted">当前积分 {myChange.after}</p>}
            <button className="btn primary" onClick={() => void onLeave()}>返回大厅</button>
          </div>
        </div>
      )}
    </div>
  );
}
