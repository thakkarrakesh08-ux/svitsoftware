import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { apiRequest, setRoleAssignmentId } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(null);

  const loadProfile = useCallback(async () => {
    if (!supabase) return null;
    try {
      const result = await apiRequest('/me');
      const available = result.memberships || [];
      const savedId = localStorage.getItem('edutrack-role-assignment-id');
      const selected = available.find((membership) => membership.id === savedId)
        || (available.length === 1 ? available[0] : null);
      setProfile(result.user);
      setMemberships(available);
      setProfileError(null);
      setRoleAssignmentId(selected?.id || null);
      setUser(selected ? { ...result.user, ...selected, role_assignment_id: selected.id } : null);
      return result.user;
    } catch (error) {
      setUser(null);
      setProfile(null);
      setMemberships([]);
      setRoleAssignmentId(null);
      setProfileError(error.message);
      return null;
    }
  }, []);

  const selectMembership = useCallback((membershipId) => {
    const membership = memberships.find((item) => item.id === membershipId);
    if (!membership || !profile) return;
    localStorage.setItem('edutrack-role-assignment-id', membership.id);
    setRoleAssignmentId(membership.id);
    setUser({ ...profile, ...membership, role_assignment_id: membership.id });
  }, [memberships, profile]);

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
        setProfile(null);
        setMemberships([]);
        setRoleAssignmentId(null);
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
    localStorage.removeItem('edutrack-role-assignment-id');
    setRoleAssignmentId(null);
    setSession(null); setUser(null); setProfile(null); setMemberships([]);
  }

  return <AuthContext.Provider value={{
    session,
    user,
    memberships,
    selectMembership,
    loading,
    profileError,
    signIn,
    signOut,
    refreshProfile: loadProfile,
  }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
