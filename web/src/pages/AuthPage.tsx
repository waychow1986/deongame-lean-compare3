import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiFailure } from '../api';
import { useSession } from '../App';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user, loading, refresh } = useSession();
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isLogin = mode === 'login';

  useEffect(() => { if (!loading && user) nav('/', { replace: true }); }, [loading, user, nav]);
  useEffect(() => { setError(''); }, [mode]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const missing = [!username.trim() && '用户名', !password && '密码'].filter(Boolean);
    if (missing.length) { setError(`请填写${missing.join('和')}`); return; }
    setBusy(true);
    setError('');
    try {
      await api('POST', isLogin ? '/api/auth/login' : '/api/auth/register', { username, password });
      await refresh();
      nav('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : '操作失败，请稍后再试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <section className="auth-hero" aria-hidden="true">
        <div className="brand-mark big">弈</div>
        <h2>DeonGame 对战游戏大厅</h2>
        <p>盲棋中国象棋 · 德州扑克</p>
        <ul className="hero-points">
          <li><span>♜</span>暗子随机打乱，走一步翻一子</li>
          <li><span>♠</span>无限注德州扑克，筹码可为负，一直玩下去</li>
          <li><span>⚔</span>联机对战或挑战电脑，赢棋得积分</li>
        </ul>
      </section>
      <main className="auth-card">
        <h1>{isLogin ? '登录' : '注册新账号'}</h1>
        <p className="muted">{isLogin ? '欢迎回来，登录后进入游戏大厅。' : '注册即送盲棋积分 1000 与德州扑克筹码 1000。'}</p>
        <form onSubmit={submit} noValidate>
          <label className="field">
            <span>用户名</span>
            <input type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="请输入用户名" autoFocus />
          </label>
          <label className="field">
            <span>密码</span>
            <input type="password" autoComplete={isLogin ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入密码" />
          </label>
          {error && <div className="alert" role="alert">{error}</div>}
          <button type="submit" className="btn primary block" disabled={busy}>{busy ? '请稍候…' : isLogin ? '登录' : '注册'}</button>
        </form>
        <p className="switch">
          {isLogin ? <>还没有账号？<Link to="/register">注册账号</Link></> : <Link to="/login">已有账号，去登录</Link>}
        </p>
      </main>
    </div>
  );
}
