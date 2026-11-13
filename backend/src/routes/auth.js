import { Router } from 'express';
import { z } from 'zod';
import { ApiError, assertSupabaseConfigured, throwSupabaseError } from '../lib/errors.js';
import { createAdminClient, createAnonymousClient } from '../lib/supabase.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../middleware/auth.js';
import { decryptSession, encryptSession, readCookie } from '../lib/session-cookie.js';

const credentialsSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
});
const registrationSchema = credentialsSchema.extend({
  password: z.string().min(12).max(128),
  fullName: z.string().trim().min(2).max(120),
});

function sessionView(user, member, token = null, workspace = null) {
  return {
    authenticated: true,
    user: member ? {
      id: member.legacy_id,
      authUserId: user.id,
      n: member.display_name,
      e: member.email,
      r: member.role,
      d: member.department || '',
      g: member.designation || '',
      rt: member.reports_to || 0,
      on: member.is_active ? 1 : 0,
    } : {
      id: 1,
      authUserId: user.id,
      n: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Workspace admin',
      e: user.email,
      r: 'Admin',
      d: '',
      g: 'Administrator',
      rt: 0,
      on: 1,
    },
    workspaceId: member?.workspace_id || null,
    workspaceName: workspace?.name || null,
    needsWorkspace: !member,
    ...(token ? { token } : {}),
  };
}

export async function resolveMemberForUser(adminClient, user) {
  const userEmail = (user.email || '').toLowerCase().trim();
  const invitedWorkspaceId = user.user_metadata?.invited_to_workspace;

  // 1. Prioritize workspace specified in invitation metadata
  if (invitedWorkspaceId) {
    const { data: m1 } = await adminClient
      .from('workspace_members')
      .select('id, workspace_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active, auth_user_id')
      .eq('workspace_id', invitedWorkspaceId)
      .eq('auth_user_id', user.id)
      .maybeSingle();

    if (m1) return m1;

    if (userEmail) {
      const { data: m2 } = await adminClient
        .from('workspace_members')
        .select('id, workspace_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active, auth_user_id')
        .eq('workspace_id', invitedWorkspaceId)
        .ilike('email', userEmail)
        .maybeSingle();

      if (m2) {
        if (!m2.auth_user_id || m2.auth_user_id !== user.id) {
          await adminClient
            .from('workspace_members')
            .update({ auth_user_id: user.id, updated_at: new Date().toISOString() })
            .eq('id', m2.id);
          m2.auth_user_id = user.id;
        }
        return m2;
      }
    }
  }

  // 2. Lookup across any workspace by auth_user_id
  const { data: m3 } = await adminClient
    .from('workspace_members')
    .select('id, workspace_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active, auth_user_id')
    .eq('auth_user_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (m3) return m3;

  // 3. Fallback across any workspace by email if auth_user_id was not linked yet
  if (userEmail) {
    const { data: m4 } = await adminClient
      .from('workspace_members')
      .select('id, workspace_id, legacy_id, display_name, email, role, department, designation, reports_to, is_active, auth_user_id')
      .ilike('email', userEmail)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (m4) {
      if (!m4.auth_user_id || m4.auth_user_id !== user.id) {
        await adminClient
          .from('workspace_members')
          .update({ auth_user_id: user.id, updated_at: new Date().toISOString() })
          .eq('id', m4.id);
        m4.auth_user_id = user.id;
      }
      return m4;
    }
  }

  return null;
}

export async function getWorkspaceDetails(adminClient, workspaceId) {
  if (!workspaceId) return null;
  const { data } = await adminClient
    .from('workspaces')
    .select('id, name')
    .eq('id', workspaceId)
    .maybeSingle();
  return data || null;
}

export function authRouter(config) {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const input = registrationSchema.parse(req.body);
      const client = createAnonymousClient(config);
      const { data, error } = await client.auth.signUp({
        email: input.email.toLowerCase(),
        password: input.password,
        options: { data: { full_name: input.fullName }, emailRedirectTo: config.origins[0] },
      });
      if (error) throwSupabaseError(error, 'Could not create the account.');
      if (!data.session || !data.user) {
        return res.status(202).json({
          confirmationRequired: true,
          message: 'Check your email to confirm the account, then sign in to set up your workspace.',
        });
      }
      const token = setSessionCookie(res, config, data.session);
      return res.status(201).json({ ...sessionView(data.user, null, token), message: 'Account created.' });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Enter a name, valid email, and password of at least 12 characters.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.post('/accept-invite', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const input = z.object({
        accessToken: z.string().min(20).max(8192),
        refreshToken: z.string().min(20).max(8192),
        password: z.string().min(12).max(128),
      }).parse(req.body);
      const client = createAnonymousClient(config);
      const { data: sessionData, error: sessionError } = await client.auth.setSession({
        access_token: input.accessToken,
        refresh_token: input.refreshToken,
      });
      if (sessionError || !sessionData.session || !sessionData.user) {
        throw new ApiError(401, 'INVITE_LINK_EXPIRED', 'This invitation or reset link has expired. Request a new email link.');
      }
      const { error: passwordError } = await client.auth.updateUser({ password: input.password });
      if (passwordError) throw new ApiError(422, 'PASSWORD_UPDATE_FAILED', 'The new password could not be saved. Check the password rules and try again.');
      const token = setSessionCookie(res, config, sessionData.session);
      const adminClient = createAdminClient(config);
      const member = await resolveMemberForUser(adminClient, sessionData.user);
      if (member && !member.is_active) {
        clearSessionCookie(res, config);
        throw new ApiError(403, 'ACCOUNT_DEACTIVATED', 'This account is deactivated. Contact your workspace admin.');
      }
      const workspaceDetails = member?.workspace_id ? await getWorkspaceDetails(adminClient, member.workspace_id) : null;
      return res.json(sessionView(sessionData.user, member, token, workspaceDetails));
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Use a valid invitation link and choose a password with at least 12 characters.'));
      return next(error);
    }
  });

  router.get('/invite-info', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      if (!token) throw new ApiError(400, 'TOKEN_REQUIRED', 'An invitation token is required.');
      const anonymous = createAnonymousClient(config);
      const { data: userResult, error: userError } = await anonymous.auth.getUser(token);
      const user = userResult?.user;
      if (userError || !user) throw new ApiError(401, 'INVALID_TOKEN', 'The invitation token is invalid or expired.');
      const adminClient = createAdminClient(config);
      const member = await resolveMemberForUser(adminClient, user);
      let companyName = user.user_metadata?.company_name || '';
      if (!companyName && member?.workspace_id) {
        const { data: ws } = await adminClient.from('workspaces').select('name').eq('id', member.workspace_id).maybeSingle();
        if (ws?.name) companyName = ws.name;
      }
      return res.json({
        email: user.email,
        fullName: member?.display_name || user.user_metadata?.full_name || '',
        companyName: companyName || '',
        role: member?.role || 'Employee',
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/confirm-email', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const input = z.object({
        accessToken: z.string().min(20).max(8192),
        refreshToken: z.string().min(20).max(8192),
      }).parse(req.body);
      const client = createAnonymousClient(config);
      const { data, error } = await client.auth.setSession({
        access_token: input.accessToken,
        refresh_token: input.refreshToken,
      });
      if (error || !data.session || !data.user) {
        throw new ApiError(401, 'CONFIRMATION_LINK_EXPIRED', 'This confirmation link has expired. Request a new email link.');
      }
      const adminClient = createAdminClient(config);
      const member = await resolveMemberForUser(adminClient, data.user);
      if (member && !member.is_active) throw new ApiError(403, 'ACCOUNT_DEACTIVATED', 'This account is deactivated. Contact your workspace admin.');
      const token = setSessionCookie(res, config, data.session);
      const workspaceDetails = member?.workspace_id ? await getWorkspaceDetails(adminClient, member.workspace_id) : null;
      return res.json(sessionView(data.user, member, token, workspaceDetails));
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Use a valid account confirmation link.'));
      return next(error);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const input = credentialsSchema.parse(req.body);
      const client = createAnonymousClient(config);
      const { data, error } = await client.auth.signInWithPassword({ email: input.email.toLowerCase(), password: input.password });
      if (error || !data.session || !data.user) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      const token = setSessionCookie(res, config, data.session);
      const adminClient = createAdminClient(config);
      const member = await resolveMemberForUser(adminClient, data.user);
      if (member && !member.is_active) {
        clearSessionCookie(res, config);
        throw new ApiError(403, 'ACCOUNT_DEACTIVATED', 'This account is deactivated. Contact your workspace admin.');
      }
      const workspaceDetails = member?.workspace_id ? await getWorkspaceDetails(adminClient, member.workspace_id) : null;
      return res.json(sessionView(data.user, member, token, workspaceDetails));
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Enter a valid email and password.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.post('/logout', async (req, res) => {
    let token = readCookie(req.headers.cookie, config.cookieName);
    if (!token && typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }
    if (token && config.authReady) {
      try {
        const session = decryptSession(token, config.encryptionKey);
        const client = createAnonymousClient(config);
        const { error: sessionError } = await client.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        });
        if (sessionError) throw sessionError;
        const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
        if (signOutError) req.log?.warn({ err: signOutError }, 'Failed to revoke the signed-out session');
      } catch (error) {
        req.log?.warn({ err: error }, 'Failed to revoke the signed-out session');
      }
    }
    clearSessionCookie(res, config);
    return res.status(204).end();
  });

  router.get('/session', requireAuth(config), async (req, res, next) => {
    try {
      const adminClient = createAdminClient(config);
      const member = await resolveMemberForUser(adminClient, req.user);
      if (member && !member.is_active) {
        clearSessionCookie(res, config);
        throw new ApiError(403, 'ACCOUNT_DEACTIVATED', 'This account is deactivated. Contact your workspace admin.');
      }
      const token = req.authSession ? encryptSession(req.authSession, config.encryptionKey) : null;
      if (token) res.setHeader('X-Session-Token', token);
      const workspaceDetails = member?.workspace_id ? await getWorkspaceDetails(adminClient, member.workspace_id) : null;
      return res.json(sessionView(req.user, member, token, workspaceDetails));
    } catch (error) {
      return next(error);
    }
  });

  router.post('/password-reset', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const input = z.object({ email: z.string().trim().email().max(254) }).parse(req.body);
      const client = createAnonymousClient(config);
      const { error } = await client.auth.resetPasswordForEmail(input.email.toLowerCase(), { redirectTo: config.origins[0] });
      if (error) throwSupabaseError(error, 'Could not send the password reset email.');
      return res.status(202).json({ message: 'If the account exists, a password reset email has been sent.' });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Enter a valid email address.'));
      return next(error);
    }
  });

  router.put('/password', requireAuth(config), async (req, res, next) => {
    try {
      const { password } = z.object({ password: z.string().min(12).max(128) }).parse(req.body);
      const { error } = await req.supabase.auth.updateUser({ password });
      if (error) throwSupabaseError(error, 'Could not update the password.');
      const { error: auditError } = await createAdminClient(config).from('audit_events').insert({
        actor_user_id: req.user.id,
        event_type: 'auth.password.changed',
        metadata: {},
      });
      if (auditError) req.log?.warn({ err: auditError }, 'Failed to write password audit event');
      return res.status(204).end();
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Use a password between 12 and 128 characters.'));
      return next(error);
    }
  });

  return router;
}
