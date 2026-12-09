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
        .select('id, full_name, email, mobile, is_active')
        .eq('id', user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile || !profile.is_active) return res.status(403).json({ error: 'An active EduTrack profile is required.' });

      const { data: memberships, error: membershipsError } = await supabase.rpc('list_my_role_assignments');
      if (membershipsError) throw membershipsError;
      if (!memberships?.length) return res.status(403).json({ error: 'An active university role assignment is required.' });

      req.user = { ...profile, email: profile.email ?? user.email };
      req.memberships = memberships;
      req.accessToken = match[1];
      req.supabase = supabase;
      req.createScopedSupabase = (headers) => createUserClient(url, anonKey, match[1], headers);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRoleAssignment() {
  return async function selectRoleAssignment(req, res, next) {
    const roleAssignmentId = req.get('x-edutrack-role-id');
    if (!roleAssignmentId) {
      return res.status(428).json({ error: 'Select an active university role assignment.' });
    }

    try {
      const { data: assignment, error } = await req.supabase
        .from('user_roles')
        .select('id, role, university_id, college_id, department_id, is_active')
        .eq('id', roleAssignmentId)
        .eq('user_id', req.user.id)
        .eq('is_active', true)
        .maybeSingle();
      if (error) throw error;
      if (!assignment) return res.status(403).json({ error: 'The selected role assignment is not available to this user.' });

      req.user = { ...req.user, ...assignment, role_assignment_id: assignment.id };
      req.supabase = req.createScopedSupabase({
        'X-EduTrack-Role-Id': assignment.id,
      });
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
