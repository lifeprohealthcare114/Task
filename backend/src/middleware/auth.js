import { ApiError, assertSupabaseConfigured } from '../lib/errors.js';
import { createAdminClient, createAnonymousClient, createUserClient } from '../lib/supabase.js';
import { decryptSession, encryptSession, readCookie, serializeCookie } from '../lib/session-cookie.js';

export function setSessionCookie(res, config, session) {
  const value = encryptSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at || Math.floor(Date.now() / 1000) + (session.expires_in || 3600),
  }, config.encryptionKey);
  res.setHeader('Set-Cookie', serializeCookie(config.cookieName, value, {
    sameSite: config.cookieSameSite,
    secure: config.env === 'production' || config.cookieSameSite === 'none',
    maxAge: config.sessionTtlSeconds,
  }));
  res.setHeader('X-Session-Token', value);
  return value;
}

export function clearSessionCookie(res, config) {
  res.setHeader('Set-Cookie', serializeCookie(config.cookieName, '', {
    sameSite: config.cookieSameSite,
    secure: config.env === 'production' || config.cookieSameSite === 'none',
    maxAge: 0,
  }));
  res.setHeader('X-Session-Token', '');
}

export async function authenticateRequest(req, res, next, config) {
  try {
    assertSupabaseConfigured(config);
    const authHeaderToken = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '';
    const customHeaderToken = typeof req.headers['x-session-token'] === 'string'
      ? req.headers['x-session-token'].trim()
      : '';
    const cookieToken = readCookie(req.headers.cookie, config.cookieName);
    const candidates = [authHeaderToken, customHeaderToken, cookieToken].filter(Boolean);
    if (!candidates.length) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
    let session = null;
    for (const candidate of candidates) {
      try {
        session = decryptSession(candidate, config.encryptionKey);
        if (session) break;
      } catch {
        // Continue trying next candidate
      }
    }
    if (!session) throw new ApiError(401, 'SESSION_INVALID', 'Your session has expired. Sign in again.');
    const anonymous = createAnonymousClient(config);
    if (session.expires_at < Math.floor(Date.now() / 1000) + 60) {
      const { data, error } = await anonymous.auth.refreshSession({ refresh_token: session.refresh_token });
      if (error || !data.session) throw new ApiError(401, 'SESSION_EXPIRED', 'Your session expired. Sign in again.');
      session = data.session;
      setSessionCookie(res, config, session);
    }
    const { data: userResult, error: userError } = await anonymous.auth.getUser(session.access_token);
    if (userError || !userResult.user) throw new ApiError(401, 'SESSION_EXPIRED', 'Your session expired. Sign in again.');
    req.user = userResult.user;
    req.authSession = session;
    req.supabase = createUserClient(config, session.access_token);
    next();
  } catch (error) {
    if (error.status === 401) clearSessionCookie(res, config);
    next(error);
  }
}

export function requireAuth(config) {
  return (req, res, next) => authenticateRequest(req, res, next, config);
}

export async function attachWorkspace(req, res, next, config) {
  try {
    const adminClient = createAdminClient(config);
    const userEmail = (req.user.email || '').toLowerCase().trim();
    const invitedWorkspaceId = req.user.user_metadata?.invited_to_workspace;

    let member = null;

    if (invitedWorkspaceId) {
      const { data: m1, error: err1 } = await adminClient
        .from('workspace_members')
        .select('id, workspace_id, auth_user_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active')
        .eq('workspace_id', invitedWorkspaceId)
        .eq('auth_user_id', req.user.id)
        .eq('is_active', true)
        .maybeSingle();

      if (err1) throw new ApiError(403, 'MEMBERSHIP_LOOKUP_FAILED', 'Could not verify workspace membership.');
      if (m1) {
        member = m1;
      } else if (userEmail) {
        const { data: m2, error: err2 } = await adminClient
          .from('workspace_members')
          .select('id, workspace_id, auth_user_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active')
          .eq('workspace_id', invitedWorkspaceId)
          .ilike('email', userEmail)
          .eq('is_active', true)
          .maybeSingle();

        if (err2) throw new ApiError(403, 'MEMBERSHIP_LOOKUP_FAILED', 'Could not verify workspace membership.');
        if (m2) {
          member = m2;
          if (!member.auth_user_id || member.auth_user_id !== req.user.id) {
            await adminClient
              .from('workspace_members')
              .update({ auth_user_id: req.user.id, updated_at: new Date().toISOString() })
              .eq('id', member.id);
            member.auth_user_id = req.user.id;
          }
        }
      }
    }

    if (!member) {
      const { data: m3, error: err3 } = await adminClient
        .from('workspace_members')
        .select('id, workspace_id, auth_user_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active')
        .eq('auth_user_id', req.user.id)
        .eq('is_active', true)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (err3) throw new ApiError(403, 'MEMBERSHIP_LOOKUP_FAILED', 'Could not verify workspace membership.');
      if (m3) member = m3;
    }

    if (!member && userEmail) {
      const { data: m4, error: err4 } = await adminClient
        .from('workspace_members')
        .select('id, workspace_id, auth_user_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active')
        .ilike('email', userEmail)
        .eq('is_active', true)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (err4) throw new ApiError(403, 'MEMBERSHIP_LOOKUP_FAILED', 'Could not verify workspace membership.');
      if (m4) {
        member = m4;
        if (!member.auth_user_id || member.auth_user_id !== req.user.id) {
          await adminClient
            .from('workspace_members')
            .update({ auth_user_id: req.user.id, updated_at: new Date().toISOString() })
            .eq('id', member.id);
          member.auth_user_id = req.user.id;
        }
      }
    }

    if (!member) throw new ApiError(403, 'WORKSPACE_ACCESS_REQUIRED', 'You do not have an active workspace membership.');
    req.member = member;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireActiveWorkspace(config) {
  return (req, res, next) => attachWorkspace(req, res, next, config);
}

export function requireWorkspace(config) {
  const auth = requireAuth(config);
  return [auth, (req, res, next) => attachWorkspace(req, res, next, config)];
}

