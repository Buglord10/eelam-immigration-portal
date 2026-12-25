import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';

export interface MeUser {
  id: string;
  discord_user_id: string;
  discord_username: string;
  discord_display_name: string | null;
  discord_avatar: string | null;
  role_level: number;
  created_at: string;
  last_login_at: string | null;
}

export interface MeProfile {
  minecraft_username: string | null;
  full_name: string | null;
  onboarding_complete: boolean;
}

export interface Me {
  authenticated: boolean;
  user?: MeUser;
  profile?: MeProfile;
  csrf_token?: string;
}

interface AuthContextValue {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<Me>;
  logout: () => Promise<void>;
  csrf: string | null;
  isOfficer: boolean;
  isSenior: boolean;
  isKing: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<Me>('/api/auth/me');
      setMe(data);
      return data;
    } catch {
      const anonymous: Me = { authenticated: false };
      setMe(anonymous);
      return anonymous;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', csrf: me?.csrf_token ?? null });
    } catch {
      // The session may already be gone; clearing local state is still correct.
    }
    setMe({ authenticated: false });
  }, [me?.csrf_token]);

  const value = useMemo<AuthContextValue>(
    () => ({
      me,
      loading,
      refresh,
      logout,
      csrf: me?.csrf_token ?? null,
      isOfficer: (me?.user?.role_level ?? 0) >= 2,
      isSenior: (me?.user?.role_level ?? 0) >= 3,
      isKing: (me?.user?.role_level ?? 0) >= 4,
    }),
    [me, loading, refresh, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
