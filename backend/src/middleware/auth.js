import { createUserClient } from '../config/supabase.js';

export function authentication({ url, anonKey }) {
  return async function authenticate(req, res, next) {
    const header = req.get('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) return res.status(401).json({ error: 'A Supabase access token is required.' });

    try {
      const supabase = createUserClient(url, anonKey, match[1]);
      const { data: { user }, error: authError } = await supabase.auth.getUser(match[1]);
      if (authError || !user) return res.status(401).json({ error: 'The access token is invalid or expired.' });

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, full_name, role, department_id, is_active')
        .eq('id', user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile || !profile.is_active) return res.status(403).json({ error: 'An active EduTrack profile is required.' });

      req.user = { ...profile, email: user.email };
      req.supabase = supabase;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}
