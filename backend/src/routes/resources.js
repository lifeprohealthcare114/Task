import { Router } from 'express';
import { z } from 'zod';
import { ApiError, assertSupabaseConfigured, throwSupabaseError } from '../lib/errors.js';
import { createAdminClient, createAnonymousClient } from '../lib/supabase.js';
import { authorizeWorkspaceUpdate, managerCanSeeProject, mergeScopedWorkspace, sanitizeWorkspace, scopeWorkspaceForMember, validateWorkspaceReferences } from '../lib/workspace.js';
import { allocateWorkspaceId, persistWorkspaceChanges } from '../lib/workspace-store.js';
import { requireWorkspace } from '../middleware/auth.js';
import { parseExpectedVersion, readWorkspace, setVersion, userView, validateMemberChanges } from './workspace.js';

const recordSchema = z.record(z.string(), z.unknown());
const idSchema = z.coerce.number().int().positive();
const roleSchema = z.enum(['Admin', 'CEO', 'Manager', 'Employee']);
const inviteSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  role: roleSchema.default('Employee'),
  department: z.string().trim().max(120).default(''),
  designation: z.string().trim().max(120).default(''),
  reportsTo: z.coerce.number().int().nonnegative().default(0),
});
const memberPatchSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  role: roleSchema.optional(),
  department: z.string().trim().max(120).optional(),
  designation: z.string().trim().max(120).optional(),
  reportsTo: z.coerce.number().int().nonnegative().optional(),
  active: z.boolean().optional(),
}).strict();
const selfPatchSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  theme: z.enum(['light', 'dark']).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  notifyAssigned: z.boolean().optional(),
  notifyDue: z.boolean().optional(),
}).strict();
const settingsPatchSchema = z.object({
  companyName: z.string().trim().min(1).max(120).optional(),
  logo: z.string().max(410000).refine((value) => !value || /^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(value), 'Use a valid base64 image.').optional(),
  reminderDays: z.coerce.number().int().min(1).max(14).optional(),
  departments: z.array(z.string().trim()).transform((arr) => arr.filter(Boolean)).optional(),
  designations: z.array(z.string().trim()).transform((arr) => arr.filter(Boolean)).optional(),
  departmentHeads: z.record(z.string(), z.coerce.number().int().nonnegative()).optional(),
}).strict();
const rolePermissionSchema = z.object({
  pg: z.array(z.enum(['exec', 'overview', 'projects', 'tasks', 'calendar', 'analytics', 'resources', 'dept', 'org', 'reports', 'users', 'people', 'roles', 'archive', 'activity', 'prefs'])).max(100),
  cp: z.array(z.enum(['newproj', 'assign', 'export', 'approve'])).max(30),
}).strict();

function pageOptions(req) {
  const pageResult = z.coerce.number().int().min(1).max(1000000).default(1).safeParse(req.query.page);
  const sizeResult = z.coerce.number().int().min(1).max(100).default(50).safeParse(req.query.pageSize);
  if (!pageResult.success || !sizeResult.success) {
    throw new ApiError(422, 'INVALID_PAGINATION', 'Page must be 1 to 1,000,000 and page size must be 1 to 100.');
  }
  const page = pageResult.data;
  const pageSize = sizeResult.data;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function withArchiveBuckets(state) {
  const clone = structuredClone(state);
  if (Array.isArray(clone.arc)) clone.arc = { p: [], t: [] };
  clone.arc ||= { p: [], t: [] };
  clone.arc.p ||= [];
  clone.arc.t ||= [];
  return clone;
}

const effectiveDeadline = (item) => item.ext?.length ? item.ext.at(-1).d : item.due;

function requireRecordVersion(req, record) {
  const value = req.get('if-record-match')?.replace(/^W\//, '').replaceAll('"', '');
  const expected = Number(value);
  if (!Number.isSafeInteger(expected) || expected < 1) {
    throw new ApiError(428, 'RECORD_VERSION_REQUIRED', 'Send this record version in the If-Record-Match header.');
  }
  if (expected !== Number(record?._version)) {
    throw new ApiError(409, 'VERSION_CONFLICT', 'This record changed elsewhere. Reload it and review the latest data.');
  }
  return expected;
}

async function persistState(req, current, candidate, routerConfig) {
  const expectedVersion = parseExpectedVersion(req);
  const beforeState = structuredClone(current.state);
  const candidateState = structuredClone(candidate);
  const merged = mergeScopedWorkspace(beforeState, sanitizeWorkspace(candidateState), req.member);
  validateWorkspaceReferences(merged);
  validateMemberChanges(beforeState, merged, req.member);
  const authorized = authorizeWorkspaceUpdate(beforeState, merged, req.member);
  const resolvedConfig = routerConfig || req.app?.locals?.config;
  const admin = createAdminClient(resolvedConfig);
  const saved = await persistWorkspaceChanges({
    admin,
    workspaceId: req.member.workspace_id,
    actorId: req.user.id,
    expectedDocumentVersion: expectedVersion,
    before: beforeState,
    after: authorized,
  });
  const result = await readWorkspace(admin, req.member.workspace_id);
  result.state = scopeWorkspaceForMember(result.state, req.member);
  result.version = Number(saved.version || result.version);
  result.revision = Number(saved.revision || result.revision);
  return { ...result, rowVersions: saved.rowVersions, member: userView(req.member) };
}

function resourceList(req, state, active, archived) {
  const query = String(req.query.q || '').trim().toLowerCase();
  const includeArchived = req.query.includeArchived === 'true';
  const rows = includeArchived ? [...active, ...archived] : active;
  const filtered = query
    ? rows.filter((item) => JSON.stringify(item).toLowerCase().includes(query))
    : rows;
  const { page, pageSize, offset } = pageOptions(req);
  return {
    items: filtered.slice(offset, offset + pageSize),
    page,
    pageSize,
    total: filtered.length,
    version: state.version,
  };
}

function sendUpdatedResource(res, result, collection, id, archivedCollection) {
  setVersion(res, result.version);
  const idText = String(id);
  const item = result.state[collection].find((row) => String(row.id) === idText)
    || result.state.arc?.[archivedCollection]?.find((row) => String(row.id) === idText)
    || null;
  return res.json({ ...result, item });
}

export function validateTaskDependencies(state) {
  const tasks = new Map(state.tasks.map((task) => [Number(task.id), task]));
  for (const task of state.tasks) {
    const seen = new Set([Number(task.id)]);
    let dependencyId = Number(task.dep) || 0;
    while (dependencyId && tasks.has(dependencyId)) {
      if (seen.has(dependencyId)) throw new ApiError(422, 'INVALID_TASK_DEPENDENCY', 'Task dependencies cannot contain a loop.');
      seen.add(dependencyId);
      dependencyId = Number(tasks.get(dependencyId).dep) || 0;
    }
  }
}

export function validateProjectRecord(project) {
  if (typeof project.n !== 'string' || !project.n.trim() || project.n.length > 200) {
    throw new ApiError(422, 'INVALID_PROJECT', 'Project name is required and must be 200 characters or fewer.');
  }
  if (typeof project.start !== 'string' || !z.iso.date().safeParse(project.start).success
    || typeof project.due !== 'string' || !z.iso.date().safeParse(project.due).success) {
    throw new ApiError(422, 'INVALID_PROJECT_DATES', 'Enter valid project start and deadline dates.');
  }
  if (project.due < project.start) throw new ApiError(422, 'INVALID_PROJECT_DATES', 'Project deadline must be on or after its start date.');
  if (project.desc != null && (typeof project.desc !== 'string' || project.desc.length > 10000)) {
    throw new ApiError(422, 'INVALID_PROJECT', 'Project description must be 10,000 characters or fewer.');
  }
}

export function validateTaskRecord(task) {
  if (typeof task.t !== 'string' || !task.t.trim() || task.t.length > 250) {
    throw new ApiError(422, 'INVALID_TASK', 'Task title is required and must be 250 characters or fewer.');
  }
  if (typeof task.start !== 'string' || !z.iso.date().safeParse(task.start).success
    || typeof task.due !== 'string' || !z.iso.date().safeParse(task.due).success) {
    throw new ApiError(422, 'INVALID_TASK_DATES', 'Enter valid task start and deadline dates.');
  }
  if (task.due < task.start) throw new ApiError(422, 'INVALID_TASK_DATES', 'Task deadline must be on or after its start date.');
  if (task.est != null && (!Number.isFinite(Number(task.est)) || Number(task.est) <= 0 || Number(task.est) > 10000)) {
    throw new ApiError(422, 'INVALID_TASK_ESTIMATE', 'Task estimate must be between 0 and 10,000 hours.');
  }
  if (task.desc != null && (typeof task.desc !== 'string' || task.desc.length > 10000)) {
    throw new ApiError(422, 'INVALID_TASK', 'Task description must be 10,000 characters or fewer.');
  }
}

function applyMemberPatch(state, id, patch, archive = false) {
  const next = structuredClone(state);
  const user = next.users.find((row) => Number(row.id) === id);
  if (!user) throw new ApiError(404, 'NOT_FOUND', 'Workspace member not found.');
  const changes = {
    ...(patch.displayName !== undefined ? { n: patch.displayName } : {}),
    ...(patch.role !== undefined ? { r: patch.role } : {}),
    ...(patch.department !== undefined ? { d: patch.department } : {}),
    ...(patch.designation !== undefined ? { g: patch.designation } : {}),
    ...(patch.reportsTo !== undefined ? { rt: patch.reportsTo } : {}),
    ...(patch.active !== undefined ? { on: patch.active ? 1 : 0, ...(patch.active ? { arch: 0 } : {}) } : {}),
    ...(archive ? { on: 0, arch: 1 } : {}),
  };
  next.users = next.users.map((row) => Number(row.id) === id ? { ...row, ...changes } : row);
  if (patch.department !== undefined || patch.active === false || patch.role && !['Admin', 'Manager'].includes(patch.role) || archive) {
    next.cfg.dh = { ...(next.cfg?.dh || {}) };
    for (const department of Object.keys(next.cfg.dh)) {
      if (Number(next.cfg.dh[department]) !== id) continue;
      if (archive || patch.active === false || patch.role && !['Admin', 'Manager'].includes(patch.role)
        || patch.department !== undefined && department !== patch.department) next.cfg.dh[department] = 0;
    }
  }
  return next;
}

export function resourceRouter(config) {
  const router = Router();
  const loadCurrent = async (req) => {
    assertSupabaseConfigured(config);
    return readWorkspace(createAdminClient(config), req.member.workspace_id);
  };
  const saveState = (req, current, candidate) => persistState(req, current, candidate, config);
  router.use('/projects', ...requireWorkspace(config));
  router.use('/tasks', ...requireWorkspace(config));
  router.use(['/users', '/employees'], ...requireWorkspace(config));
  router.use('/activity', ...requireWorkspace(config));
  router.use('/reports', ...requireWorkspace(config));
  router.use('/settings', ...requireWorkspace(config));
  router.use('/roles', ...requireWorkspace(config));

  router.get('/settings', async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      const state = scopeWorkspaceForMember(current.state, req.member);
      const cfg = state.cfg || {};
      setVersion(res, current.version);
      return res.json({
        settings: {
          companyName: cfg.co || '',
          logo: cfg.logo || '',
          reminderDays: Number(cfg.rd) || 3,
          departments: Array.isArray(cfg.dep) ? cfg.dep.filter(Boolean) : [],
          designations: Array.isArray(cfg.des) ? cfg.des.filter(Boolean) : [],
          departmentHeads: cfg.dh || {},
        },
        version: current.version,
      });
    } catch (error) { return next(error); }
  });

  router.patch('/settings', async (req, res, next) => {
    try {
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can update workspace settings.');
      const patch = settingsPatchSchema.parse(req.body);
      const current = await loadCurrent(req);
      const cfg = current.state.cfg || {};
      const changes = {
        ...(patch.companyName !== undefined ? { co: patch.companyName } : {}),
        ...(patch.logo !== undefined ? { logo: patch.logo } : {}),
        ...(patch.reminderDays !== undefined ? { rd: patch.reminderDays } : {}),
        ...(patch.departments !== undefined ? { dep: [...new Set(patch.departments.filter(Boolean))] } : {}),
        ...(patch.designations !== undefined ? { des: [...new Set(patch.designations.filter(Boolean))] } : {}),
        ...(patch.departmentHeads !== undefined ? { dh: patch.departmentHeads } : {}),
      };
      const state = { ...current.state, cfg: { ...cfg, ...changes } };
      const result = await saveState(req, current, state);
      setVersion(res, result.version);
      return res.json({ ...result, settings: result.state.cfg });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Check the workspace settings and try again.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.get('/roles', async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      const state = scopeWorkspaceForMember(current.state, req.member);
      setVersion(res, current.version);
      return res.json({ roles: state.perm || {}, version: current.version });
    } catch (error) { return next(error); }
  });

  router.patch('/roles/:role', async (req, res, next) => {
    try {
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can change role permissions.');
      const role = z.enum(['CEO', 'Manager', 'Employee']).parse(req.params.role);
      const { permission } = z.object({ permission: rolePermissionSchema }).parse(req.body);
      const current = await loadCurrent(req);
      const state = { ...current.state, perm: { ...current.state.perm, [role]: permission } };
      const result = await saveState(req, current, state);
      setVersion(res, result.version);
      return res.json({ ...result, role, permission: result.state.perm[role] });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid role or permission settings.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.get('/activity', async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      const state = scopeWorkspaceForMember(current.state, req.member);
      const { page, pageSize, offset } = pageOptions(req);
      setVersion(res, current.version);
      return res.json({ items: state.alog.slice(offset, offset + pageSize), page, pageSize, total: state.alog.length, version: current.version });
    } catch (error) { return next(error); }
  });

  router.get('/reports/summary', async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      const state = scopeWorkspaceForMember(current.state, req.member);
      const now = new Date().toISOString().slice(0, 10);
      const byStatus = (rows, key) => rows.reduce((counts, row) => {
        const status = row[key] || 'Unknown';
        counts[status] = (counts[status] || 0) + 1;
        return counts;
      }, {});
      const openTasks = state.tasks.filter((task) => task.s !== 'Done');
      const workload = state.users.filter((user) => Number(user.on) !== 0 && !user.arch).map((user) => {
        const assigned = openTasks.filter((task) => Number(task.a) === Number(user.id));
        const estimatedHours = assigned.reduce((total, task) => total + (Number(task.est) || 8), 0);
        const capacityHours = Number(user.cap) || 40;
        return {
          userId: user.id,
          name: user.n,
          openTasks: assigned.length,
          estimatedHours,
          capacityHours,
          utilizationPercent: Math.round((estimatedHours / capacityHours) * 100),
        };
      });
      const summary = {
        projects: { total: state.projects.length, byStatus: byStatus(state.projects, 's') },
        tasks: {
          total: state.tasks.length,
          open: openTasks.length,
          overdue: openTasks.filter((task) => task.due && task.due < now).length,
          byStatus: byStatus(state.tasks, 's'),
          byPriority: byStatus(state.tasks, 'pri'),
        },
        members: { total: state.users.length, active: state.users.filter((user) => Number(user.on) !== 0 && !user.arch).length },
        workload,
      };
      setVersion(res, current.version);
      return res.json({ summary, version: current.version, updatedAt: current.updatedAt });
    } catch (error) { return next(error); }
  });

  router.get('/projects', async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      current.state = scopeWorkspaceForMember(current.state, req.member);
      const response = resourceList(req, current, current.state.projects, current.state.arc?.p || []);
      setVersion(res, current.version);
      return res.json(response);
    } catch (error) { return next(error); }
  });

  router.get('/projects/:id', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      const current = await loadCurrent(req);
      const state = scopeWorkspaceForMember(current.state, req.member);
      const item = state.projects.find((row) => Number(row.id) === id)
        || state.arc?.p?.find((row) => Number(row.id) === id);
      if (!item) throw new ApiError(404, 'NOT_FOUND', 'Project not found.');
      setVersion(res, current.version);
      return res.json({ item, version: current.version });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid project ID.'));
      return next(error);
    }
  });

  router.post('/projects', async (req, res, next) => {
    try {
      const input = z.object({ project: recordSchema }).parse(req.body);
      const current = await loadCurrent(req);
      const state = withArchiveBuckets(current.state);
      const id = await allocateWorkspaceId(createAdminClient(config), req.member.workspace_id, req.user.id, 'project');
      const project = { ...input.project, id };
      validateProjectRecord(project);
      state.projects = [...state.projects, project];
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'projects', project.id, 'p');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Provide a valid project record.'));
      return next(error);
    }
  });

  router.patch('/projects/:id', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      const input = z.object({ project: recordSchema }).parse(req.body);
      const current = await loadCurrent(req);
      const existing = current.state.projects.find((row) => Number(row.id) === id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Project not found.');
      const expectedVersion = requireRecordVersion(req, existing);
      const updated = { ...existing, ...input.project, id, _version: expectedVersion };
      validateProjectRecord(updated);
      const state = { ...current.state, projects: current.state.projects.map((row) => Number(row.id) === id ? updated : row) };
      if (updated.s === 'Completed' && state.tasks.some((task) => Number(task.pr) === id && task.s !== 'Done')) {
        throw new ApiError(422, 'PROJECT_HAS_OPEN_TASKS', 'Finish or archive this project’s open tasks before completing it.');
      }
      const openTaskDue = state.tasks
        .filter((task) => Number(task.pr) === id && task.s !== 'Done')
        .map((task) => task.due)
        .filter(Boolean)
        .sort()
        .at(-1);
      if (openTaskDue && effectiveDeadline(updated) < openTaskDue) {
        throw new ApiError(422, 'PROJECT_DEADLINE_BEFORE_TASK', 'Extend the project deadline or move its open tasks before saving.');
      }
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'projects', id, 'p');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid project ID or record.'));
      return next(error);
    }
  });

  router.delete('/projects/:id', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      const current = await loadCurrent(req);
      const state = withArchiveBuckets(current.state);
      const project = state.projects.find((row) => Number(row.id) === id);
      if (!project) throw new ApiError(404, 'NOT_FOUND', 'Project not found.');
      requireRecordVersion(req, project);
      const archivedTasks = state.tasks.filter((task) => Number(task.pr) === id);
      state.projects = state.projects.filter((row) => Number(row.id) !== id);
      state.tasks = state.tasks.filter((task) => Number(task.pr) !== id);
      state.arc.p = [...state.arc.p, project];
      state.arc.t = [...state.arc.t, ...archivedTasks];
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'projects', id, 'p');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid project ID.'));
      return next(error);
    }
  });

  router.post('/projects/:id/restore', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can restore archived projects.');
      const current = await loadCurrent(req);
      const state = withArchiveBuckets(current.state);
      const project = state.arc.p.find((row) => Number(row.id) === id);
      if (!project) throw new ApiError(404, 'NOT_FOUND', 'Archived project not found.');
      requireRecordVersion(req, project);
      const tasks = state.arc.t.filter((task) => Number(task.pr) === id);
      state.projects = [...state.projects, project];
      state.tasks = [...state.tasks, ...tasks];
      state.arc.p = state.arc.p.filter((row) => Number(row.id) !== id);
      state.arc.t = state.arc.t.filter((task) => Number(task.pr) !== id);
      validateTaskDependencies(state);
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'projects', id, 'p');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid project ID.'));
      return next(error);
    }
  });

  router.get('/tasks', async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      current.state = scopeWorkspaceForMember(current.state, req.member);
      const response = resourceList(req, current, current.state.tasks, current.state.arc?.t || []);
      setVersion(res, current.version);
      return res.json(response);
    } catch (error) { return next(error); }
  });

  router.get('/tasks/:id', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      const current = await loadCurrent(req);
      const state = scopeWorkspaceForMember(current.state, req.member);
      const item = state.tasks.find((row) => Number(row.id) === id)
        || state.arc?.t?.find((row) => Number(row.id) === id);
      if (!item) throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      setVersion(res, current.version);
      return res.json({ item, version: current.version });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid task ID.'));
      return next(error);
    }
  });

  router.post('/tasks', async (req, res, next) => {
    try {
      const input = z.object({ task: recordSchema }).parse(req.body);
      const current = await loadCurrent(req);
      const state = withArchiveBuckets(current.state);
      const id = await allocateWorkspaceId(createAdminClient(config), req.member.workspace_id, req.user.id, 'task');
      const task = { ...input.task, id };
      validateTaskRecord(task);
      const project = state.projects.find((row) => Number(row.id) === Number(task.pr));
      if (!project) throw new ApiError(422, 'INVALID_TASK_PROJECT', 'Choose an active project for this task.');
      if (effectiveDeadline(project) && task.due > effectiveDeadline(project)) {
        throw new ApiError(422, 'TASK_DEADLINE_AFTER_PROJECT', 'Task deadline cannot be after its project deadline.');
      }
      const assignee = state.users.find((user) => Number(user.id) === Number(task.a));
      if (!assignee || Number(assignee.on) === 0 || assignee.arch) {
        throw new ApiError(422, 'INVALID_TASK_ASSIGNEE', 'Choose an active workspace member for this task.');
      }
      project.team ||= [];
      if (!project.team.some((id) => Number(id) === Number(task.a))) project.team = [...project.team, Number(task.a)];
      if (project.s === 'Completed') project.s = 'On going';
      state.tasks = [...state.tasks, task];
      validateTaskDependencies(state);
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'tasks', task.id, 't');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Provide a valid task record.'));
      return next(error);
    }
  });

  router.patch('/tasks/:id', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      const input = z.object({ task: recordSchema }).parse(req.body);
      const current = await loadCurrent(req);
      const existing = current.state.tasks.find((row) => Number(row.id) === id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      const expectedVersion = requireRecordVersion(req, existing);
      const updated = { ...existing, ...input.task, id, _version: expectedVersion };
      validateTaskRecord(updated);
      const targetProject = current.state.projects.find((project) => Number(project.id) === Number(updated.pr));
      if (!targetProject) throw new ApiError(422, 'INVALID_TASK_PROJECT', 'Choose an active project for this task.');
      if (effectiveDeadline(targetProject) && updated.due > effectiveDeadline(targetProject)) {
        throw new ApiError(422, 'TASK_DEADLINE_AFTER_PROJECT', 'Task deadline cannot be after its project deadline.');
      }
      if (Number(updated.a) !== Number(existing.a)) {
        const assignee = current.state.users.find((user) => Number(user.id) === Number(updated.a));
        if (!assignee || Number(assignee.on) === 0 || assignee.arch) {
          throw new ApiError(422, 'INVALID_TASK_ASSIGNEE', 'Choose an active workspace member for this task.');
        }
      }
      if (req.member.role === 'Manager' && Number(updated.pr) !== Number(existing.pr)) {
        const destination = current.state.projects.find((project) => Number(project.id) === Number(updated.pr));
        if (!managerCanSeeProject(req.member, current.state, destination)) {
          throw new ApiError(403, 'FORBIDDEN', 'Managers can only move tasks into projects they manage.');
        }
      }
      const state = { ...current.state, tasks: current.state.tasks.map((row) => Number(row.id) === id ? updated : row) };
      validateTaskDependencies(state);
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'tasks', id, 't');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid task ID or record.'));
      return next(error);
    }
  });

  router.delete('/tasks/:id', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      const current = await loadCurrent(req);
      const state = withArchiveBuckets(current.state);
      const task = state.tasks.find((row) => Number(row.id) === id);
      if (!task) throw new ApiError(404, 'NOT_FOUND', 'Task not found.');
      requireRecordVersion(req, task);
      state.tasks = state.tasks.filter((row) => Number(row.id) !== id);
      state.arc.t = [...state.arc.t, task];
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'tasks', id, 't');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid task ID.'));
      return next(error);
    }
  });

  router.post('/tasks/:id/restore', async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can restore archived tasks.');
      const current = await loadCurrent(req);
      const state = withArchiveBuckets(current.state);
      const task = state.arc.t.find((row) => Number(row.id) === id);
      if (!task) throw new ApiError(404, 'NOT_FOUND', 'Archived task not found.');
      requireRecordVersion(req, task);
      if (!state.projects.some((project) => Number(project.id) === Number(task.pr))) {
        throw new ApiError(409, 'PROJECT_MUST_BE_RESTORED', 'Restore the task’s project first.');
      }
      state.tasks = [...state.tasks, task];
      state.arc.t = state.arc.t.filter((row) => Number(row.id) !== id);
      validateTaskDependencies(state);
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'tasks', id, 't');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid task ID.'));
      return next(error);
    }
  });

  router.get(['/users', '/employees'], async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      current.state = scopeWorkspaceForMember(current.state, req.member);
      const rows = String(req.query.includeArchived) === 'true'
        ? current.state.users
        : current.state.users.filter((user) => !user.arch);
      const query = String(req.query.q || '').trim().toLowerCase();
      const filtered = query ? rows.filter((user) => `${user.n} ${user.e} ${user.d} ${user.g}`.toLowerCase().includes(query)) : rows;
      const { page, pageSize, offset } = pageOptions(req);
      setVersion(res, current.version);
      return res.json({ items: filtered.slice(offset, offset + pageSize), page, pageSize, total: filtered.length, version: current.version });
    } catch (error) { return next(error); }
  });

  router.get(['/users/me', '/employees/me'], async (req, res, next) => {
    try {
      const current = await loadCurrent(req);
      const item = current.state.users.find((user) => Number(user.id) === Number(req.member.legacy_id));
      if (!item) throw new ApiError(404, 'NOT_FOUND', 'Workspace member not found.');
      setVersion(res, current.version);
      return res.json({ item, version: current.version });
    } catch (error) { return next(error); }
  });

  router.get(['/users/:id', '/employees/:id'], async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      const current = await loadCurrent(req);
      const state = scopeWorkspaceForMember(current.state, req.member);
      const item = state.users.find((user) => Number(user.id) === id);
      if (!item) throw new ApiError(404, 'NOT_FOUND', 'Workspace member not found.');
      setVersion(res, current.version);
      return res.json({ item, version: current.version });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid user ID.'));
      return next(error);
    }
  });

  router.patch(['/users/me', '/employees/me'], async (req, res, next) => {
    try {
      const patch = selfPatchSchema.parse(req.body);
      const current = await loadCurrent(req);
      const self = current.state.users.find((user) => Number(user.id) === Number(req.member.legacy_id));
      if (!self) throw new ApiError(404, 'NOT_FOUND', 'Workspace member not found.');
      requireRecordVersion(req, self);
      const updated = {
        ...self,
        ...(patch.displayName !== undefined ? { n: patch.displayName } : {}),
        ...(patch.theme !== undefined ? { th: patch.theme } : {}),
        ...(patch.accentColor !== undefined ? { ac: patch.accentColor } : {}),
        ...(patch.notifyAssigned !== undefined ? { n1: patch.notifyAssigned ? 1 : 0 } : {}),
        ...(patch.notifyDue !== undefined ? { n2: patch.notifyDue ? 1 : 0 } : {}),
      };
      const state = { ...current.state, users: current.state.users.map((user) => Number(user.id) === Number(req.member.legacy_id) ? updated : user) };
      const result = await saveState(req, current, state);
      setVersion(res, result.version);
      return res.json({ ...result, item: result.state.users.find((user) => Number(user.id) === Number(req.member.legacy_id)) });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Check the profile fields and try again.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.patch(['/users/:id', '/employees/:id'], async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can manage workspace members.');
      const patch = memberPatchSchema.parse(req.body);
      const current = await loadCurrent(req);
      const state = applyMemberPatch(current.state, id, patch);
      requireRecordVersion(req, current.state.users.find((row) => Number(row.id) === id));
      validateMemberChanges(current.state, state, req.member);
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'users', id, 'users');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid member ID or fields.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.delete(['/users/:id', '/employees/:id'], async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can manage workspace members.');
      if (id === Number(req.member.legacy_id)) throw new ApiError(422, 'SELF_ROLE_CHANGE_BLOCKED', 'Ask another admin to archive your account.');
      const current = await loadCurrent(req);
      requireRecordVersion(req, current.state.users.find((row) => Number(row.id) === id));
      const state = applyMemberPatch(current.state, id, {}, true);
      const result = await saveState(req, current, state);
      return sendUpdatedResource(res, result, 'users', id, 'users');
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Invalid member ID.'));
      return next(error);
    }
  });

  router.post(['/users/invitations', '/employees/invitations'], async (req, res, next) => {
    try {
      assertSupabaseConfigured(config);
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can invite workspace members.');
      const input = inviteSchema.parse(req.body);
      const admin = createAdminClient(config);
      const current = await readWorkspace(admin, req.member.workspace_id);
      if (current.state.users.some((user) => user.e.toLowerCase() === input.email.toLowerCase())) {
        throw new ApiError(409, 'EMAIL_ALREADY_IN_WORKSPACE', 'That email already belongs to a workspace member.');
      }
      if (input.reportsTo && !current.state.users.some((user) => Number(user.id) === input.reportsTo && Number(user.on) !== 0 && !user.arch)) {
        throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Choose an active member for Reports to.');
      }
      const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(input.email.toLowerCase(), {
        data: { full_name: input.displayName, invited_to_workspace: req.member.workspace_id },
        redirectTo: config.origins[0],
      });
      if (inviteError || !invited.user) throwSupabaseError(inviteError || new Error('Invite user was not created.'), 'Could not send the member invitation.');
      const { data: added, error: addError } = await admin.rpc('add_workspace_member', {
        p_workspace_id: req.member.workspace_id,
        p_actor_id: req.user.id,
        p_auth_user_id: invited.user.id,
        p_name: input.displayName,
        p_email: input.email.toLowerCase(),
        p_role: input.role,
        p_department: input.department,
        p_designation: input.designation,
        p_reports_to: input.reportsTo,
      });
      if (addError) {
        const { error: cleanupError } = await admin.auth.admin.deleteUser(invited.user.id);
        if (cleanupError) req.log?.error({ err: cleanupError }, 'Could not remove invited user after member creation failed');
        throwSupabaseError(addError, 'The member could not be added. Please try again.');
      }
      const result = await readWorkspace(admin, req.member.workspace_id);
      result.state = scopeWorkspaceForMember(result.state, req.member);
      result.version = Number(added?.[0]?.version ?? result.version);
      setVersion(res, result.version);
      return res.status(201).json({ ...result, member: userView(req.member), item: result.state.users.find((user) => Number(user.id) === Number(added?.[0]?.legacy_id)) });
    } catch (error) {
      if (error instanceof z.ZodError) return next(new ApiError(422, 'VALIDATION_FAILED', 'Check the member name, email, role, and reporting line.', error.flatten().fieldErrors));
      return next(error);
    }
  });

  router.post(['/users/:id/password-reset', '/employees/:id/password-reset'], async (req, res, next) => {
    try {
      if (req.member.role !== 'Admin') throw new ApiError(403, 'FORBIDDEN', 'Only an admin can send a member password reset.');
      const id = idSchema.parse(req.params.id);
      const current = await loadCurrent(req);
      const target = current.state.users.find((user) => Number(user.id) === id);
      if (!target) throw new ApiError(404, 'NOT_FOUND', 'Workspace member not found.');
      const { error } = await createAnonymousClient(config).auth.resetPasswordForEmail(target.e, { redirectTo: config.origins[0] });
      if (error) throwSupabaseError(error, 'Could not send the password reset email.');
      const { error: auditError } = await createAdminClient(config).from('audit_events').insert({
        workspace_id: req.member.workspace_id,
        actor_user_id: req.user.id,
        event_type: 'workspace.member.password_reset_sent',
        metadata: { member_id: id },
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
