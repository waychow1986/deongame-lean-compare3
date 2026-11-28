import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { RoomView } from '../../../shared/types';
import { api, ApiFailure, useLive } from '../api';
import { useSession } from '../App';
import { TopBar } from './TopBar';
import { XiangqiRoom } from './XiangqiRoom';
import { PokerRoom } from './PokerRoom';

export function RoomPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { setUser, refresh } = useSession();
  const [state, setState] = useState<RoomView | null>(null);
  const [gone, setGone] = useState('');
  const [toast, setToast] = useState('');

  const accept = useCallback((s: RoomView) => setState((cur) => (!cur || s.version >= cur.version ? s : cur)), []);

  const transport = useLive({
    roomId: id,
    onMsg: (m) => {
      if (m.type === 'room' && m.state.id === id) accept(m.state);
      if (m.type === 'me') setUser(m.user);
      if (m.type === 'room-closed' && m.roomId === id) setGone(m.reason === 'settle-failed' ? '结算失败，本局作废，房间已解散（积分与筹码未变）' : '房间已解散');
    },
  });

  useEffect(() => {
    api<{ state: RoomView }>('GET', `/api/rooms/${id}/state`).then((r) => accept(r.state)).catch((e) => {
      setGone(e instanceof ApiFailure ? e.message : '无法进入房间');
    });
  }, [id, accept]);

  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(''), 3000); return () => window.clearTimeout(t); }, [toast]);

  const act = useCallback(async (path: string, body?: unknown) => {
    try {
      const r = await api<{ state: RoomView | null }>('POST', `/api/rooms/${id}/${path}`, body);
      if (r?.state) accept(r.state);
      return true;
    } catch (e) {
      setToast(e instanceof ApiFailure ? e.message : '操作失败');
      return false;
    }
  }, [id, accept]);

  const backToLobby = useCallback(async () => {
    try { await api('POST', `/api/rooms/${id}/leave`); } catch { /* 已不在房间 */ }
    await refresh();
    nav('/lobby');
  }, [id, nav, refresh]);

  if (gone) {
    return (
      <div className="app">
        <TopBar />
        <main className="center-card">
          <div className="notice-card">
            <h2>{gone}</h2>
            <p className="muted">这个房间已经结束或不存在了。</p>
            <button className="btn primary" onClick={() => void backToLobby()}>返回大厅</button>
          </div>
        </main>
      </div>
    );
  }
  if (!state) return <div className="app"><TopBar /><div className="page-loading"><span className="spinner" />正在进入房间…</div></div>;

  const me = state.members.find((m) => !m.isBot && m.userId !== null);
  void me;
  const xv = state.xiangqi;
  const pv = state.poker;
  const opp = xv ? (xv.mySide === 'red' ? xv.black : xv.red) : null;
  const attrs: Record<string, string> = {
    'data-room-status': state.status,
    'data-version': String(state.version),
    'data-transport': transport,
  };
  if (xv) {
    attrs['data-turn'] = xv.turn;
    attrs['data-bot-thinking'] = String(xv.botThinking);
    attrs['data-draw-offer'] = xv.drawOffer?.by ?? 'none';
    attrs['data-opponent-connected'] = String(opp ? opp.connected : true);
  }
  if (pv) {
    attrs['data-phase'] = pv.phase;
    attrs['data-to-act-seat'] = pv.toActSeat === null ? '' : String(pv.toActSeat);
    attrs['data-hand-no'] = String(pv.handNo);
  }

  return (
    <div className="app">
      <TopBar>
        <span className="room-title">{state.game === 'xiangqi' ? '中国象棋（盲棋）' : '德州扑克'}<span className="muted"> · 房间 {state.id.slice(0, 8)}</span></span>
      </TopBar>
      <main className="room" {...attrs}>
        {xv && <XiangqiRoom state={state} view={xv} act={act} onLeave={backToLobby} />}
        {pv && <PokerRoom state={state} view={pv} act={act} onLeave={backToLobby} />}
      </main>
      {toast && <div className="toast" role="alert">{toast}</div>}
    </div>
  );
}
