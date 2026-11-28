import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import type { UserSelf } from '../../shared/types';
import { api, ApiFailure } from './api';
import { AuthPage } from './pages/AuthPage';
import { LobbyPage } from './pages/LobbyPage';
import { RoomPage } from './pages/RoomPage';

interface Session { user: UserSelf | null; currentRoomId: string | null; loading: boolean; refresh: () => Promise<void>; setUser: (u: UserSelf | null) => void }
const Ctx = createContext<Session>({ user: null, currentRoomId: null, loading: true, refresh: async () => undefined, setUser: () => undefined });
export const useSession = () => useContext(Ctx);

function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSelf | null>(null);
  const [currentRoomId, setRoom] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const me = await api<{ user: UserSelf; currentRoomId: string | null }>('GET', '/api/me');
      setUser(me.user);
      setRoom(me.currentRoomId);
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) { setUser(null); setRoom(null); }
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return <Ctx.Provider value={{ user, currentRoomId, loading, refresh, setUser }}>{children}</Ctx.Provider>;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useSession();
  if (loading) return <div className="page-loading" role="status" aria-label="加载中"><span className="spinner" />正在加载…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Home() {
  const { user, loading, currentRoomId } = useSession();
  const nav = useNavigate();
  useEffect(() => {
    if (loading) return;
    if (!user) nav('/login', { replace: true });
    else if (currentRoomId) nav(`/rooms/${currentRoomId}`, { replace: true });
    else nav('/lobby', { replace: true });
  }, [loading, user, currentRoomId, nav]);
  return null;
}

export function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/lobby" element={<RequireAuth><LobbyPage /></RequireAuth>} />
          <Route path="/rooms/:id" element={<RequireAuth><RoomPage /></RequireAuth>} />
          <Route path="*" element={<Home />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  );
}
