import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Game, LobbyRoom } from '../../../shared/types';
import { api, ApiFailure, useLive } from '../api';
import { useSession } from '../App';
import { TopBar } from './TopBar';

const GAMES: { id: Game; name: string; desc: string; icon: string }[] = [
  { id: 'xiangqi', name: '中国象棋（盲棋）', desc: '除将帅外棋子随机盖放，按位置走第一步后翻开。2 人对局，也可挑战电脑。', icon: '♜' },
  { id: 'poker', name: '德州扑克', desc: '无限注，盲注 10/20，每手最多投入 1000。2–9 人，可加入电脑补位。', icon: '♠' },
];

export function LobbyPage() {
  const { user, setUser, refresh } = useSession();
  const nav = useNavigate();
  const [game, setGame] = useState<Game>('xiangqi');
  const [rooms, setRooms] = useState<LobbyRoom[] | null>(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(false);
  const [opponent, setOpponent] = useState<'human' | 'bot'>('human');
  const [busy, setBusy] = useState(false);

  useLive({
    lobbyGame: game,
    onMsg: (m) => {
      if (m.type === 'lobby' && m.game === game) setRooms(m.rooms);
      if (m.type === 'me') setUser(m.user);
    },
  });

  const pick = (g: Game) => { if (g !== game) { setGame(g); setRooms(null); setError(''); } };

  const goRoom = async (id: string) => { await refresh(); nav(`/rooms/${id}`); };

  const create = async () => {
    setBusy(true); setError('');
    try {
      const r = await api<{ roomId: string }>('POST', '/api/rooms', game === 'xiangqi' ? { game, opponent } : { game });
      setDialog(false);
      await goRoom(r.roomId);
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'ALREADY_IN_ROOM' && typeof e.body.currentRoomId === 'string') { await goRoom(e.body.currentRoomId); return; }
      setError(e instanceof ApiFailure ? e.message : '创建失败');
      setDialog(false);
    } finally { setBusy(false); }
  };

  const join = async (id: string) => {
    setError('');
    try {
      await api('POST', `/api/rooms/${id}/join`);
      await goRoom(id);
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'ALREADY_IN_ROOM' && typeof e.body.currentRoomId === 'string') { await goRoom(e.body.currentRoomId); return; }
      setError(e instanceof ApiFailure ? e.message : '加入失败');
    }
  };

  const current = GAMES.find((g) => g.id === game)!;

  return (
    <div className="app">
      <TopBar />
      <main className="lobby">
        <section className="stats" aria-label="我的数据">
          <div className="stat-card">
            <div className="avatar" aria-hidden="true">{user?.username.slice(0, 1).toUpperCase()}</div>
            <div className="stat-body">
              <div className="stat-label">当前玩家</div>
              <div className="stat-value name" role="status" aria-label="当前玩家" title={user?.username}>{user?.username}</div>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon red" aria-hidden="true">帥</div>
            <div className="stat-body">
              <div className="stat-label">盲棋积分</div>
              <div className="stat-value" role="status" aria-label="盲棋积分">{user?.score}</div>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon chip" aria-hidden="true">$</div>
            <div className="stat-body">
              <div className="stat-label">德州扑克筹码</div>
              <div className={`stat-value ${user && user.chips < 0 ? 'neg' : ''}`} role="status" aria-label="德州扑克筹码">{user?.chips}</div>
            </div>
          </div>
        </section>

        <div className="tabs" role="tablist" aria-label="选择游戏">
          {GAMES.map((g) => (
            <button key={g.id} role="tab" aria-selected={g.id === game} className={`tab ${g.id === game ? 'active' : ''}`} onClick={() => pick(g.id)}>
              <span className="tab-icon" aria-hidden="true">{g.icon}</span>{g.name}
            </button>
          ))}
        </div>

        <section className="panel">
          <header className="panel-head">
            <div>
              <h2>{current.name}</h2>
              <p className="muted">{current.desc}</p>
            </div>
            <button className="btn primary" onClick={() => (game === 'xiangqi' ? setDialog(true) : void create())} disabled={busy}>创建房间</button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}
          {rooms === null ? (
            <div className="empty"><span className="spinner" />正在加载房间…</div>
          ) : rooms.length === 0 ? (
            <div className="empty">
              <div className="empty-icon" aria-hidden="true">{current.icon}</div>
              <div>暂时没有可加入的房间</div>
              <div className="muted">创建一个房间，等待其他玩家加入吧。</div>
            </div>
          ) : (
            <ul className="room-list" aria-label="房间列表">
              {rooms.map((r) => (
                <li key={r.id} className="room-item">
                  <div className="room-icon" aria-hidden="true">{current.icon}</div>
                  <div className="room-main">
                    <div className="room-host" title={r.hostUsername}>{r.hostUsername} 的房间</div>
                    <div className="room-meta">房主 <span className="ellipsis">{r.hostUsername}</span> · 人数 {r.playerCount}/{r.capacity}</div>
                  </div>
                  <span className={`badge ${r.status}`}>{r.status === 'waiting' ? '等待中' : '对局中'}</span>
                  <button className="btn" aria-label={`加入 ${r.hostUsername} 的房间`} onClick={() => void join(r.id)}>加入</button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="guide" aria-label="玩法说明">
          <div className="guide-card">
            <h3><span aria-hidden="true">♜</span> 盲棋怎么下</h3>
            <ul>
              <li>开局时将帅正面朝上，其余 15 枚棋子在本方开局位置上随机盖放。</li>
              <li>暗子第一次按所在位置原本的棋子走法移动，走完即翻开。</li>
              <li>翻开后按真实身份走；象、士可以过河，士不受九宫限制。</li>
              <li>将死、困毙、认输、离开或双方同意和棋时结束：胜 +10，负 −10（最低 0）。</li>
            </ul>
          </div>
          <div className="guide-card">
            <h3><span aria-hidden="true">♠</span> 德州扑克规则</h3>
            <ul>
              <li>无限注，小盲 10 / 大盲 20，每桌 2–9 人，房主可加入电脑玩家补位。</li>
              <li>每手牌每人最多投入 1000，超过按全下处理。</li>
              <li>筹码可以为负数，负数照样发牌、下注，一直玩下去。</li>
              <li>筹码与盲棋积分相互独立，跟随账号保存。</li>
            </ul>
          </div>
        </section>
      </main>

      {dialog && (
        <div className="modal-backdrop" onClick={() => setDialog(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="create-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="create-title">创建房间</h2>
            <p className="muted">中国象棋（盲棋）· 选择对手</p>
            <div className="choices" role="radiogroup" aria-label="对手">
              <label className={`choice ${opponent === 'human' ? 'on' : ''}`}>
                <input type="radio" name="opp" checked={opponent === 'human'} onChange={() => setOpponent('human')} />
                <span className="choice-title">联机玩家</span>
                <span className="muted">房间出现在大厅，等待其他玩家加入。你执红先走。</span>
              </label>
              <label className={`choice ${opponent === 'bot' ? 'on' : ''}`}>
                <input type="radio" name="opp" checked={opponent === 'bot'} onChange={() => setOpponent('bot')} />
                <span className="choice-title">电脑</span>
                <span className="muted">立即开始与电脑对局，同样计分。你执红先走。</span>
              </label>
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={() => setDialog(false)}>取消</button>
              <button className="btn primary" onClick={() => void create()} disabled={busy}>确定</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
