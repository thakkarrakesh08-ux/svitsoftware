import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { apiRequest } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(null);

  const loadProfile = useCallback(async () => {
    if (!supabase) return null;
    try {
      const result = await apiRequest('/me');
      setProfileError(null);
      setUser(result.user);
      return result.user;
    } catch (error) {
      setUser(null);
      setProfileError(error.message);
      return null;
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return undefined;
    }

    let active = true;
    const initialize = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!active) return;
        setSession(data.session);
        if (data.session) await loadProfile();
      } catch (error) {
        if (active) setProfileError(error.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    initialize();

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setUser(null);
        setProfileError(null);
        setLoading(false);
      } else if (event === 'TOKEN_REFRESHED') {
        setTimeout(() => loadProfile(), 0);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  async function signIn(email, password) {
    if (!supabase) throw new Error('Supabase settings are missing. Configure frontend/.env first.');
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    setSession(data.session);
    await loadProfile();
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setSession(null); setUser(null);
  }

  return <AuthContext.Provider value={{
    session,
    user,
    loading,
    profileError,
    signIn,
    signOut,
    refreshProfile: loadProfile,
  }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
