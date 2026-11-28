import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useSession } from '../App';

export function TopBar({ children }: { children?: React.ReactNode }) {
  const { user, refresh } = useSession();
  const nav = useNavigate();
  const logout = async () => {
    try { await api('POST', '/api/auth/logout'); } finally {
      await refresh();
      nav('/login', { replace: true });
    }
  };
  return (
    <header className="topbar">
      <div className="brand"><span className="brand-mark">弈</span><span>DeonGame</span><span className="brand-sub">对战游戏大厅</span></div>
      <div className="topbar-mid">{children}</div>
      <div className="topbar-user">
        {user && <span className="who" title={user.username}>{user.username}</span>}
        <button className="btn ghost" onClick={() => void logout()}>退出登录</button>
      </div>
    </header>
  );
}
