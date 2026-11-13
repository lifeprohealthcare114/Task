import { Router } from 'express';
import { z } from 'zod';
import { ApiError, assertSupabaseConfigured, throwSupabaseError } from '../lib/errors.js';
import { createAdminClient } from '../lib/supabase.js';
import { requireActiveWorkspace, requireAuth } from '../middleware/auth.js';
import { authorizeWorkspaceUpdate, mergeScopedWorkspace, sanitizeWorkspace, scopeWorkspaceForMember, validateWorkspaceReferences } from '../lib/workspace.js';
import { persistWorkspaceChanges } from '../lib/workspace-store.js';
import { encryptSession } from '../lib/session-cookie.js';

const nameSchema = z.string().trim().min(1).max(120);
const roleSchema = z.enum(['Admin', 'CEO', 'Manager', 'Employee']);
const memberSchema = z.object({
  name: nameSchema,
  email: z.string().trim().email().max(254),
  role: roleSchema,
  department: z.string().trim().max(120).default(''),
  designation: z.string().trim().max(120).default(''),
  reportsTo: z.coerce.number().int().nonnegative().default(0),
});

function safeProfileData(profileData) {
  const clean = { ...(profileData || {}) };
  for (const key of ['pw', 'password', 'password_hash', 'fails', 'lock', 'reset_token', 'temporary_password']) delete clean[key];
  return clean;
}

export const userView = (member) => ({
  ...safeProfileData(member.profile_data),
  id: member.legacy_id,
  n: member.display_name,
  e: member.email,
  r: member.role,
  d: member.department || '',
  g: member.designation || '',
  rt: member.reports_to || 0,
  on: member.is_active ? 1 : 0,
  ...(member.archived_at ? { arch: 1 } : {}),
  _version: Number(member.row_version) || 1,
});

async function readAllRows(adminClient, table, select, workspaceId) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await adminClient.from(table).select(select)
      .eq('workspace_id', workspaceId).order('legacy_id').range(from, from + pageSize - 1);
    if (error) throwSupabaseError(error, `Could not load workspace ${table.replaceAll('_', ' ')}.`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function readWorkspace(adminClient, workspaceId) {
  const { data, error } = await adminClient
    .from('workspace_documents')
    .select('document, version, updated_at')
    .eq('workspace_id', workspaceId)
    .single();
  if (error) throwSupabaseError(error, 'Could not load this workspace.');
  const state = sanitizeWorkspace(data.document);
  const [members, projects, tasks, revisionResult] = await Promise.all([
    readAllRows(adminClient, 'workspace_members', 'legacy_id, display_name, email, role, department, designation, reports_to, is_active, profile_data, row_version, archived_at', workspaceId),
    readAllRows(adminClient, 'workspace_projects', 'legacy_id, payload, row_version, archived_at', workspaceId),
    readAllRows(adminClient, 'workspace_tasks', 'legacy_id, payload, row_version, archived_at', workspaceId),
    adminClient.from('audit_events').select('id').eq('workspace_id', workspaceId).order('id', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (revisionResult.error) throwSupabaseError(revisionResult.error, 'Could not read the workspace revision.');
  state.users = members.map(userView);
  const projectRows = projects.map((row) => ({ ...row.payload, id: Number(row.legacy_id), _version: Number(row.row_version) }));
  const taskRows = tasks.map((row) => ({ ...row.payload, id: Number(row.legacy_id), _version: Number(row.row_version) }));
  const archivedProjectIds = new Set(projects.filter((row) => row.archived_at).map((row) => Number(row.legacy_id)));
  const archivedTaskIds = new Set(tasks.filter((row) => row.archived_at).map((row) => Number(row.legacy_id)));
  state.projects = projectRows.filter((row) => !archivedProjectIds.has(row.id));
  state.tasks = taskRows.filter((row) => !archivedTaskIds.has(row.id));
  state.arc = {
    p: projectRows.filter((row) => archivedProjectIds.has(row.id)).map((row) => ({ ...row, arch: 1 })),
    t: taskRows.filter((row) => archivedTaskIds.has(row.id)).map((row) => ({ ...row, arch: 1 })),
  };
  return {
    state,
    version: Number(data.version),
    revision: Number(revisionResult.data?.id || 0),
    workspaceId,
    updatedAt: data.updated_at,
  };
}

export function setVersion(res, version) {
  res.setHeader('ETag', `"${version}"`);
  res.setHeader('Cache-Control', 'private, no-store');
}

export function parseExpectedVersion(req) {
  const value = req.get('if-match')?.replace(/^W\//, '').replaceAll('"', '');
  const version = Number(value);
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new ApiError(428, 'VERSION_REQUIRED', 'Send the workspace version in the If-Match header.');
  }
  return version;
}

export function validateMemberChanges(before, after, currentMember) {
  const oldUsers = new Map((before.users || []).map((user) => [Number(user.id), user]));
  const newUsers = new Map((after.users || []).map((user) => [Number(user.id), user]));
  if (oldUsers.size !== newUsers.size || [...oldUsers.keys()].some((id) => !newUsers.has(id))) {
    throw new ApiError(422, 'USE_INVITE_FLOW', 'Add people using the invite form so their sign-in identity is created securely.');
  }
  const activeAdmins = [...newUsers.values()].filter((user) => user.r === 'Admin' && Number(user.on) !== 0 && !user.arch);
  if (!activeAdmins.length) throw new ApiError(422, 'LAST_ADMIN_REQUIRED', 'Keep at least one active workspace admin.');
  const self = newUsers.get(currentMember.legacy_id);
  const previousSelf = oldUsers.get(currentMember.legacy_id);
  if (self?.r !== previousSelf?.r || Number(self?.on) !== Number(previousSelf?.on)) {
    throw new ApiError(422, 'SELF_ROLE_CHANGE_BLOCKED', 'Ask another workspace admin to change your role or active status.');
  }
  for (const [id, user] of newUsers) {
    if (!Number.isSafeInteger(id) || id < 1 || !roleSchema.safeParse(user.r).success) {
      throw new ApiError(422, 'INVALID_MEMBER', 'A workspace member has an invalid ID or role.');
    }
    if (!user.e || !z.string().email().safeParse(user.e).success) {
      throw new ApiError(422, 'INVALID_MEMBER', 'A workspace member has an invalid email address.');
    }
    if (user.e.toLowerCase() !== String(oldUsers.get(id)?.e || '').toLowerCase()) {
      throw new ApiError(422, 'EMAIL_CHANGE_REQUIRES_AUTH', 'Change member email addresses through the identity provider.');
    }
    const reportsTo = Number(user.rt) || 0;
    if (reportsTo && (!newUsers.has(reportsTo) || reportsTo === id)) {
      throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Reports to must reference another workspace member.');
    }
    if (reportsTo && reportsTo !== Number(oldUsers.get(id)?.rt || 0)) {
      const manager = newUsers.get(reportsTo);
      if (!manager || Number(manager.on) === 0 || manager.arch) {
        throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Reports to must reference an active workspace member.');
      }
    }
  }
  for (const id of newUsers.keys()) {
    const visited = new Set([id]);
    let current = Number(newUsers.get(id).rt) || 0;
    while (current) {
      if (visited.has(current)) throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Reporting lines cannot contain a loop.');
      visited.add(current);
      current = Number(newUsers.get(current)?.rt) || 0;
    }
  }
}

export function workspaceRouter(config) {
  const router = Router();

  router.post('/', requireAuth(config), async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const { data: existingMembership, error: membershipError } = await createAdminClient(config)
        .from('workspace_members').select('id').eq('auth_user_id', req.user.id).limit(1);
      if (membershipError) throwSupabaseError(membershipError, 'Could not verify workspace membership.');
      if (existingMembership?.length) throw new ApiError(409, 'WORKSPACE_ALREADY_EXISTS', 'This account already belongs to a workspace.');
      return next();
    } catch (error) {
      return next(error);
    }
  }, async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const input = z.object({ name: nameSchema, state: z.record(z.string(), z.unknown()).optional() }).parse(req.body);
      const document = sanitizeWorkspace(input.state || {});
      if (document.projects.length || document.tasks.length) {
        throw new ApiError(422, 'INITIAL_DATA_NOT_ALLOWED', 'A new production workspace starts empty.');
      }
      const displayName = String(req.user.user_metadata?.full_name || req.user.email?.split('@')[0] || 'Workspace admin').trim().slice(0, 120);
      const cfg = {
        n1: 1, n2: 1, n3: 0, rd: 3, logo: '', ac: '', dh: {}, dep: [], des: [],
        ...(document.cfg || {}), co: input.name, demo: 0, setup: 1,
      };
      const initial = validateWorkspaceReferences(sanitizeWorkspace({
        ...document,
        cfg,
        users: [{ id: 1, n: displayName, e: req.user.email, r: 'Admin', d: '', g: 'Administrator', rt: 0, on: 1, cap: 40, notes: [], links: [] }],
        projects: [], tasks: [], alog: [], notif: [], arc: [], req: [], sf: [], perm: {},
      }));
      const admin = createAdminClient(config);
      const { data, error } = await admin.rpc('create_workspace', {
        p_actor_id: req.user.id,
        p_name: input.name,
        p_email: req.user.email,
        p_display_name: displayName,
        p_document: initial,
      });
      if (error) throwSupabaseError(error, 'Could not create the workspace.');
      const workspaceId = data?.[0]?.workspace_id;
      if (!workspaceId) throw new ApiError(500, 'WORKSPACE_CREATE_FAILED', 'The workspace could not be initialized.');
      const { data: member, error: readMemberError } = await admin.from('workspace_members')
        .select('legacy_id, workspace_id, display_name, email, role, department, designation, reports_to, is_active')
        .eq('workspace_id', workspaceId).eq('auth_user_id', req.user.id).single();
      if (readMemberError || !member) throwSupabaseError(readMemberError || new Error('Workspace member is unavailable.'), 'Workspace created, but its first member could not be loaded.');
      const result = await readWorkspace(admin, workspaceId);
      setVersion(res, result.version);
      let token = null;
      if (req.authSession) {
        token = encryptSession(req.authSession, config.encryptionKey);
        res.setHeader('X-Session-Token', token);
      }
      return res.status(201).json({ ...result, member: userView(member), ...(token ? { token } : {}) });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Enter a valid workspace name.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.use(requireAuth(config), requireActiveWorkspace(config));

  router.get('/version', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const { data, error } = await createAdminClient(config)
        .from('audit_events').select('id, created_at').eq('workspace_id', req.member.workspace_id)
        .order('id', { ascending: false }).limit(1).maybeSingle();
      if (error) throwSupabaseError(error, 'Could not check for workspace updates.');
      const revision = Number(data?.id || 0);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ revision, updatedAt: data?.created_at || null });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const result = await readWorkspace(createAdminClient(config), req.member.workspace_id);
      result.state = scopeWorkspaceForMember(result.state, req.member);
      setVersion(res, result.version);
      return res.json({ ...result, member: userView(req.member) });
    } catch (error) {
      return next(error);
    }
  });

  router.put('/', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      const expectedVersion = parseExpectedVersion(req);
      const current = await readWorkspace(createAdminClient(config), req.member.workspace_id);
      const beforeState = structuredClone(current.state);
      const submittedState = sanitizeWorkspace(req.body?.state);
      const nextState = mergeScopedWorkspace(beforeState, submittedState, req.member);
      validateWorkspaceReferences(nextState);
      validateMemberChanges(beforeState, nextState, req.member);
      const authorized = authorizeWorkspaceUpdate(beforeState, nextState, req.member);
      const admin = createAdminClient(config);
      const result = await persistWorkspaceChanges({
        admin,
        workspaceId: req.member.workspace_id,
        actorId: req.user.id,
        expectedDocumentVersion: expectedVersion,
        before: beforeState,
        after: authorized,
      });
      const version = Number(result.version || current.version);
      const revision = Number(result.revision || current.revision);
      setVersion(res, version);
      return res.json({ ...result, version, revision, updatedAt: new Date().toISOString() });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/audit', async (req, res, next) => {
    try {
      const cursor = z.coerce.number().int().positive().optional().safeParse(req.query.cursor);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      if (!cursor.success) throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid audit cursor.');
      if (req.member.role !== 'Admin' && req.member.role !== 'CEO') {
        return res.json({ items: [], nextCursor: null });
      }
      let query = createAdminClient(config)
        .from('audit_events')
        .select('id, actor_user_id, event_type, metadata, created_at')
        .eq('workspace_id', req.member.workspace_id)
        .order('id', { ascending: false })
        .limit(limit);
      if (cursor.data) query = query.lt('id', cursor.data);
      const { data, error } = await query;
      if (error) throwSupabaseError(error, 'Could not load workspace audit history.');
      return res.json({ items: data || [], nextCursor: data?.length === limit ? data.at(-1).id : null });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/members/invite', async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can invite workspace members.');
      const input = memberSchema.parse(req.body);
      const admin = createAdminClient(config);
      const current = await readWorkspace(admin, req.member.workspace_id);
      if (current.state.users.some((user) => user.e.toLowerCase() === input.email.toLowerCase())) {
        throw new ApiError(409, 'EMAIL_ALREADY_IN_WORKSPACE', 'That email already belongs to a workspace member.');
      }
      if (input.reportsTo && !current.state.users.some((user) => Number(user.id) === input.reportsTo && Number(user.on) !== 0 && !user.arch)) {
        throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Choose an active member for Reports to.');
      }
      const { data: invite, error: inviteError } = await admin.auth.admin.inviteUserByEmail(input.email.toLowerCase(), {
        data: { full_name: input.name, invited_to_workspace: req.member.workspace_id },
        redirectTo: config.origins[0],
      });
      if (inviteError || !invite.user) throwSupabaseError(inviteError || new Error('Invite user was not created.'), 'Could not send the member invitation.');
      const { data: added, error: addError } = await admin.rpc('add_workspace_member', {
        p_workspace_id: req.member.workspace_id,
        p_actor_id: req.user.id,
        p_auth_user_id: invite.user.id,
        p_name: input.name,
        p_email: input.email.toLowerCase(),
        p_role: input.role,
        p_department: input.department,
        p_designation: input.designation,
        p_reports_to: input.reportsTo,
      });
      if (addError) {
        const { error: cleanupError } = await admin.auth.admin.deleteUser(invite.user.id);
        if (cleanupError) req.log?.error({ err: cleanupError }, 'Could not remove an invited auth user after member creation failed');
        throwSupabaseError(addError, 'The member could not be added, so the invitation was cancelled. Please try again.');
      }
      const result = await readWorkspace(admin, req.member.workspace_id);
      result.state = scopeWorkspaceForMember(result.state, req.member);
      setVersion(res, result.version);
      return res.status(201).json({
        ...result,
        member: userView(req.member),
        item: result.state.users.find((user) => Number(user.id) === Number(added?.[0]?.legacy_id)),
      });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Check the name, email, role, department, and manager fields.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.post('/members/:legacyId/password-reset', async (req, res, next) => {
    try {
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can send a member password reset.');
      const legacyId = z.coerce.number().int().positive().parse(req.params.legacyId);
      const current = await readWorkspace(createAdminClient(config), req.member.workspace_id);
      const target = current.state.users.find((user) => Number(user.id) === legacyId);
      if (!target) throw new ApiError(404, 'NOT_FOUND', 'Workspace member not found.');
      const { createAnonymousClient } = await import('../lib/supabase.js');
      const { error } = await createAnonymousClient(config).auth.resetPasswordForEmail(target.e, { redirectTo: config.origins[0] });
      if (error) throwSupabaseError(error, 'Could not send the password reset email.');
      const { error: auditError } = await createAdminClient(config).from('audit_events').insert({
        workspace_id: req.member.workspace_id,
        actor_user_id: req.user.id,
        event_type: 'workspace.member.password_reset_sent',
        metadata: { member_id: legacyId },
      });
      if (auditError) req.log?.warn({ err: auditError }, 'Failed to record password reset audit event');
      return res.status(202).json({ message: `Password reset email sent to ${target.e}.` });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid member ID.'));
      return next(error);
    }
  });

  return router;
}
