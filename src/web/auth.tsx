import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { api, ApiError, UserSummary } from './api';

interface AuthState {
  user: UserSummary | null;
  currentRoomId: string | null;
  loaded: boolean;
  refresh(): Promise<void>;
  setMe(user: UserSummary | null, currentRoomId: string | null): void;
}
const Ctx = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [currentRoomId, setRoom] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const me = await api<{ user: UserSummary; currentRoomId: string | null }>('GET', '/api/me');
      setUser(me!.user);
      setRoom(me!.currentRoomId);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setUser(null);
        setRoom(null);
      }
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const setMe = (u: UserSummary | null, r: string | null) => {
    setUser(u);
    setRoom(r);
    setLoaded(true);
  };
  return <Ctx.Provider value={{ user, currentRoomId, loaded, refresh, setMe }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
