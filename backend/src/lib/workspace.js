import { z } from 'zod';
import { ApiError } from './errors.js';

const record = z.record(z.string(), z.unknown());

export const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  CEO: {
    pg: ['exec', 'projects', 'tasks', 'calendar', 'analytics', 'resources', 'dept', 'reports', 'users'],
    cp: ['export', 'approve'],
  },
  Manager: {
    pg: ['projects', 'tasks', 'calendar', 'analytics', 'resources', 'dept', 'reports', 'users'],
    cp: ['newproj', 'assign', 'export', 'approve'],
  },
  Employee: {
    pg: ['projects', 'tasks', 'calendar', 'users'],
    cp: [],
  },
});

export function normalizePermissions(perm = {}) {
  const current = perm && typeof perm === 'object' ? perm : {};
  return {
    CEO: {
      pg: Array.isArray(current.CEO?.pg) ? current.CEO.pg : [...DEFAULT_ROLE_PERMISSIONS.CEO.pg],
      cp: Array.isArray(current.CEO?.cp) ? current.CEO.cp : [...DEFAULT_ROLE_PERMISSIONS.CEO.cp],
    },
    Manager: {
      pg: Array.isArray(current.Manager?.pg) ? current.Manager.pg : [...DEFAULT_ROLE_PERMISSIONS.Manager.pg],
      cp: Array.isArray(current.Manager?.cp) ? current.Manager.cp : [...DEFAULT_ROLE_PERMISSIONS.Manager.cp],
    },
    Employee: {
      pg: Array.isArray(current.Employee?.pg) ? current.Employee.pg : [...DEFAULT_ROLE_PERMISSIONS.Employee.pg],
      cp: Array.isArray(current.Employee?.cp) ? current.Employee.cp : [...DEFAULT_ROLE_PERMISSIONS.Employee.cp],
    },
    ...current,
  };
}
export const workspaceSchema = z.object({
  cfg: record.default({}),
  users: z.array(record).max(1000).default([]),
  projects: z.array(record).max(5000).default([]),
  tasks: z.array(record).max(20000).default([]),
  alog: z.array(record).max(20000).default([]),
  notif: z.array(record).max(10000).default([]),
  arc: z.union([record, z.array(record)]).default({ p: [], t: [] }),
  req: z.array(record).max(10000).default([]),
  sf: z.array(record).max(1000).default([]),
  perm: record.default({}),
}).passthrough();

export function sanitizeWorkspace(input) {
  const parsed = workspaceSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Workspace data is invalid.', parsed.error.flatten().fieldErrors);
  }
  const state = structuredClone(parsed.data);
  state.users = state.users.map((user) => {
    const clean = { ...user };
    for (const key of ['pw', 'password', 'password_hash', 'fails', 'lock', 'reset_token', 'temporary_password']) delete clean[key];
    return clean;
  });
  state.tasks = (state.tasks || []).map((task) => ({
    ...task,
    sub: Array.isArray(task.sub) ? task.sub : [],
    c: Array.isArray(task.c) ? task.c : [],
    ext: Array.isArray(task.ext) ? task.ext : [],
    att: Array.isArray(task.att) ? task.att : [],
    hs: Array.isArray(task.hs) ? task.hs : [],
    p: Number.isFinite(Number(task.p)) ? Number(task.p) : 0,
  }));
  state.projects = (state.projects || []).map((project) => ({
    ...project,
    team: Array.isArray(project.team) ? project.team : [],
    ms: Array.isArray(project.ms) ? project.ms : [],
    ext: Array.isArray(project.ext) ? project.ext : [],
    p: Number.isFinite(Number(project.p)) ? Number(project.p) : 0,
  }));
  state.perm = normalizePermissions(state.perm);
  return state;
}

export function validateWorkspaceReferences(state) {
  const list = (name, rows) => {
    const ids = new Set();
    for (const row of rows || []) {
      const id = Number(row.id);
      if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) {
        throw new ApiError(422, 'INVALID_RECORD_ID', `The ${name} list has a missing, duplicate, or invalid ID.`);
      }
      ids.add(id);
    }
    return ids;
  };
  const userIds = list('member', state.users);
  const projectIds = list('project', state.projects);
  const taskIds = list('task', state.tasks);
  list('archived project', state.arc?.p || []);
  const archivedTaskIds = list('archived task', state.arc?.t || []);
  const users = new Map((state.users || []).map((user) => [Number(user.id), user]));
  const emails = new Set();
  for (const user of state.users || []) {
    const email = String(user.e || '').trim().toLowerCase();
    if (!email || emails.has(email) || !z.string().email().safeParse(email).success) {
      throw new ApiError(422, 'INVALID_MEMBER', 'Every member needs a unique, valid email address.');
    }
    emails.add(email);
    const managerId = Number(user.rt ?? 0);
    if (!Number.isSafeInteger(managerId) || managerId < 0) {
      throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Reports to must be a valid member ID.');
    }
    if (managerId && (!userIds.has(managerId) || managerId === Number(user.id))) {
      throw new ApiError(422, 'INVALID_REPORTING_LINE', 'A reporting line must point to a different workspace member.');
    }
    const seen = new Set([Number(user.id)]);
    let current = managerId;
    while (current) {
      if (seen.has(current)) throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Reporting lines cannot contain a loop.');
      seen.add(current);
      current = Number(users.get(current)?.rt) || 0;
    }
  }
  const departments = new Set(state.cfg.dep || []);
  for (const user of state.users || []) {
    if (user.d && !departments.has(user.d)) throw new ApiError(422, 'INVALID_DEPARTMENT', 'A member uses a department that is not configured.');
  }
  for (const [department, idValue] of Object.entries(state.cfg.dh || {})) {
    const manager = users.get(Number(idValue));
    if (Number(idValue) && (!manager || !['Admin', 'Manager'].includes(manager.r) || Number(manager.on) === 0)) {
      throw new ApiError(422, 'INVALID_DEPARTMENT_HEAD', `Choose an active admin or manager for ${department}.`);
    }
  }
  const projectStatuses = new Set(['Not started', 'On going', 'On hold', 'In review', 'Completed']);
  for (const project of state.projects || []) {
    const manager = users.get(Number(project.pm));
    if (!manager || !['Admin', 'Manager'].includes(manager.r)) throw new ApiError(422, 'INVALID_PROJECT_MANAGER', 'Choose an admin or manager for each project.');
    if (typeof project.n !== 'string' || !project.n.trim() || project.n.length > 200
      || !z.iso.date().safeParse(project.start).success || !z.iso.date().safeParse(project.due).success
      || project.due < project.start) {
      throw new ApiError(422, 'INVALID_PROJECT', 'Projects need a name and valid start and deadline dates.');
    }
    if (!projectStatuses.has(project.s)) throw new ApiError(422, 'INVALID_PROJECT_STATUS', 'A project has an unsupported status.');
    if (project.desc != null && (typeof project.desc !== 'string' || project.desc.length > 10000)) {
      throw new ApiError(422, 'INVALID_PROJECT', 'Project descriptions must be 10,000 characters or fewer.');
    }
    if (project.p != null && (!Number.isFinite(Number(project.p)) || Number(project.p) < 0 || Number(project.p) > 100)) {
      throw new ApiError(422, 'INVALID_PROJECT_PROGRESS', 'Project progress must be between 0 and 100.');
    }
    for (const extension of project.ext || []) {
      if (!z.iso.date().safeParse(extension.d).success || typeof extension.r !== 'string') {
        throw new ApiError(422, 'INVALID_PROJECT_EXTENSION', 'Project extension history contains an invalid date or reason.');
      }
    }
    const projectTeam = new Set();
    for (const id of project.team || []) {
      if (!userIds.has(Number(id)) || projectTeam.has(Number(id))) throw new ApiError(422, 'INVALID_PROJECT_TEAM', 'A project team member is missing or duplicated.');
      projectTeam.add(Number(id));
    }
  }
  const taskStatuses = new Set(['To do', 'In progress', 'In review', 'Done']);
  for (const task of state.tasks || []) {
    if (!userIds.has(Number(task.a))) throw new ApiError(422, 'INVALID_TASK_ASSIGNEE', 'Choose an existing member for each task.');
    if (!projectIds.has(Number(task.pr))) throw new ApiError(422, 'INVALID_TASK_PROJECT', 'Every active task must belong to an active project.');
    if (!taskStatuses.has(task.s)) throw new ApiError(422, 'INVALID_TASK_STATUS', 'A task has an unsupported status.');
    if (typeof task.t !== 'string' || !task.t.trim() || task.t.length > 250
      || !z.iso.date().safeParse(task.start).success || !z.iso.date().safeParse(task.due).success
      || task.due < task.start) {
      throw new ApiError(422, 'INVALID_TASK', 'Tasks need a title and valid start and deadline dates.');
    }
    if (task.est != null && (!Number.isFinite(Number(task.est)) || Number(task.est) <= 0 || Number(task.est) > 10000)) {
      throw new ApiError(422, 'INVALID_TASK_ESTIMATE', 'Task estimates must be between 0 and 10,000 hours.');
    }
    if (task.p != null && (!Number.isFinite(Number(task.p)) || Number(task.p) < 0 || Number(task.p) > 100)) {
      throw new ApiError(422, 'INVALID_TASK_PROGRESS', 'Task progress must be between 0 and 100.');
    }
    if (task.desc != null && (typeof task.desc !== 'string' || task.desc.length > 10000)) {
      throw new ApiError(422, 'INVALID_TASK', 'Task descriptions must be 10,000 characters or fewer.');
    }
    const project = (state.projects || []).find((row) => Number(row.id) === Number(task.pr));
    const projectDeadline = project.ext?.length ? project.ext.at(-1).d : project.due;
    if (projectDeadline && task.due > projectDeadline) {
      throw new ApiError(422, 'TASK_DEADLINE_AFTER_PROJECT', 'A task deadline cannot be after its project deadline.');
    }
    for (const extension of task.ext || []) {
      if (!z.iso.date().safeParse(extension.d).success || typeof extension.r !== 'string') {
        throw new ApiError(422, 'INVALID_TASK_EXTENSION', 'Task extension history contains an invalid date or reason.');
      }
    }
    if (task.dep && !taskIds.has(Number(task.dep)) && !archivedTaskIds.has(Number(task.dep))) {
      throw new ApiError(422, 'INVALID_TASK_DEPENDENCY', 'A task dependency does not exist.');
    }
  }
  const tasksById = new Map((state.tasks || []).map((task) => [Number(task.id), task]));
  for (const task of state.tasks || []) {
    const seen = new Set([Number(task.id)]);
    let dependencyId = Number(task.dep) || 0;
    while (dependencyId && tasksById.has(dependencyId)) {
      if (seen.has(dependencyId)) throw new ApiError(422, 'INVALID_TASK_DEPENDENCY', 'Task dependencies cannot contain a loop.');
      seen.add(dependencyId);
      dependencyId = Number(tasksById.get(dependencyId).dep) || 0;
    }
  }
  for (const project of state.projects || []) {
    if (project.s === 'Completed' && (state.tasks || []).some((task) => Number(task.pr) === Number(project.id) && task.s !== 'Done')) {
      throw new ApiError(422, 'PROJECT_HAS_OPEN_TASKS', 'Finish or archive a project’s open tasks before completing it.');
    }
  }
  for (const project of state.arc?.p || []) {
    if (projectIds.has(Number(project.id))) throw new ApiError(422, 'DUPLICATE_ARCHIVE_RECORD', 'A project cannot be active and archived at the same time.');
  }
  for (const task of state.arc?.t || []) {
    if (taskIds.has(Number(task.id))) throw new ApiError(422, 'DUPLICATE_ARCHIVE_RECORD', 'A task cannot be active and archived at the same time.');
  }
  return state;
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function mapById(list = []) {
  return new Map(list.map((item) => [String(item.id), item]));
}

function effectiveDeadline(record) {
  return record.ext?.length ? record.ext.at(-1)?.d : record.due;
}

function validateExtensionChanges(before, after, member) {
  const canApprove = member.role === 'Admin'
    || (member.role === 'CEO' && (before.perm?.CEO?.cp || []).includes('approve'))
    || (member.role === 'Manager' && (before.perm?.Manager?.cp || []).includes('approve'));
  const validateCollection = (collection, kind) => {
    const beforeRows = mapById(before[collection]);
    const afterRows = mapById(after[collection]);
    for (const [id, previous] of beforeRows) {
      const next = afterRows.get(id);
      const oldRequest = previous.req || null;
      const nextRequest = next?.req || null;
      const oldExtensions = previous.ext || [];
      const nextExtensions = next?.ext || [];
      if (stable(oldRequest) === stable(nextRequest) && stable(oldExtensions) === stable(nextExtensions)) continue;

      if (!next) {
        if (oldRequest && member.role !== 'Admin') {
          throw new ApiError(403, 'FORBIDDEN', 'Only an admin can archive an item with a pending extension request.');
        }
        continue;
      }

      const project = kind === 'project'
        ? previous
        : before.projects.find((row) => Number(row.id) === Number(previous.pr));
      const managerCanApprove = member.role === 'Manager'
        && managerCanSeeProject(member, before, project)
        && oldRequest?.lv === 'm';
      if (!oldRequest && nextRequest) {
        const expectedLevel = member.role === 'Employee' ? 'm' : 'a';
        if (stable(nextExtensions) !== stable(oldExtensions)
          || !['Employee', 'Manager'].includes(member.role)
          || Number(nextRequest.uid) !== member.legacy_id
          || nextRequest.by !== member.display_name
          || nextRequest.lv !== expectedLevel
          || typeof nextRequest.r !== 'string' || !nextRequest.r.trim() || nextRequest.r.length > 2000
          || !z.iso.date().safeParse(nextRequest.d).success
          || nextRequest.d <= (effectiveDeadline(previous) || '')) {
          throw new ApiError(403, 'FORBIDDEN', 'Extension requests must be submitted by the requester with a valid later date and reason.');
        }
        continue;
      }

      if (oldRequest && nextRequest) {
        throw new ApiError(403, 'FORBIDDEN', 'A pending extension request cannot be edited.');
      }

      if (oldRequest && !nextRequest) {
        if (!canApprove || (member.role === 'Manager' && !managerCanApprove)) {
          throw new ApiError(403, 'FORBIDDEN', 'You cannot approve or reject this extension request.');
        }
        const rejected = stable(nextExtensions) === stable(oldExtensions);
        const approved = nextExtensions.length === oldExtensions.length + 1
          && stable(nextExtensions.slice(0, oldExtensions.length)) === stable(oldExtensions)
          && nextExtensions.at(-1)?.d === oldRequest.d
          && nextExtensions.at(-1)?.r === oldRequest.r
          && nextExtensions.at(-1)?.by === `${oldRequest.by}, approved by ${member.display_name}`;
        if (!rejected && !approved) throw new ApiError(403, 'FORBIDDEN', 'An approval must use the requested date and reason.');
        continue;
      }

      const directAdminExtension = member.role === 'Admin'
        && nextExtensions.length === oldExtensions.length + 1
        && stable(nextExtensions.slice(0, oldExtensions.length)) === stable(oldExtensions)
        && nextExtensions.at(-1)?.by === member.display_name
        && z.iso.date().safeParse(nextExtensions.at(-1)?.d).success
        && nextExtensions.at(-1).d > (effectiveDeadline(previous) || '');
      if (!directAdminExtension || nextRequest) {
        throw new ApiError(403, 'FORBIDDEN', 'Deadlines can only be extended by an admin or through an approved request.');
      }
    }
  };

  validateCollection('projects', 'project');
  validateCollection('tasks', 'task');
  for (const collection of ['projects', 'tasks']) {
    const beforeIds = new Set((before[collection] || []).map((row) => String(row.id)));
    const archived = collection === 'projects' ? before.arc?.p || [] : before.arc?.t || [];
    const archivedById = mapById(archived);
    for (const row of after[collection] || []) {
      const archivedVersion = archivedById.get(String(row.id));
      const restoredUnchanged = archivedVersion
        && stable(archivedVersion.req || null) === stable(row.req || null)
        && stable(archivedVersion.ext || []) === stable(row.ext || []);
      if (!beforeIds.has(String(row.id)) && !restoredUnchanged && (row.req || (row.ext || []).length)) {
        throw new ApiError(422, 'INVALID_EXTENSION_HISTORY', 'New records cannot include existing extension requests or history.');
      }
    }
  }
}

function validateTaskAssignmentChanges(before, after) {
  const previousTasks = mapById(before.tasks);
  const people = new Map((after.users || []).map((user) => [Number(user.id), user]));
  for (const task of after.tasks || []) {
    const previous = previousTasks.get(String(task.id));
    if (previous && Number(previous.a) === Number(task.a)) continue;
    const assignee = people.get(Number(task.a));
    if (!assignee || Number(assignee.on) === 0 || assignee.arch || assignee.r === 'CEO') {
      throw new ApiError(422, 'INVALID_TASK_ASSIGNEE', 'Assign new or reassigned tasks to an active, task-eligible member.');
    }
  }
}

function validateTaskCommentChanges(before, after, member) {
  if (member.role === 'Admin') return;
  const beforeTasks = mapById(before.tasks);
  const owns = (comment) => comment?.[4] != null
    ? Number(comment[4]) === member.legacy_id
    : comment?.[0] === member.display_name;
  for (const [id, task] of mapById(after.tasks)) {
    const previous = beforeTasks.get(id);
    if (!previous || stable(previous.c || []) === stable(task.c || [])) continue;
    const unmatched = [...(task.c || [])];
    for (const comment of (previous.c || []).filter((row) => !owns(row))) {
      const index = unmatched.findIndex((row) => stable(row) === stable(comment));
      if (index < 0) throw new ApiError(403, 'FORBIDDEN', 'You can only edit or delete your own comments.');
      unmatched.splice(index, 1);
    }
    for (const comment of unmatched) {
      if (!owns(comment) || typeof comment[1] !== 'string' || !comment[1].trim() || comment[1].length > 10000) {
        throw new ApiError(403, 'FORBIDDEN', 'New or edited comments must belong to the signed-in member and contain valid text.');
      }
    }
  }
}

export function managerCanSeeProject(member, workspace, project) {
  if (!project) return false;
  if (Number(project.pm) === member.legacy_id) return true;
  const departments = [member.department, ...Object.keys(workspace.cfg?.dh || {}).filter((department) => Number(workspace.cfg.dh[department]) === member.legacy_id)];
  const people = new Map((workspace.users || []).map((user) => [Number(user.id), user]));
  return [project.pm, ...(project.team || [])].some((id) => departments.includes(people.get(Number(id))?.d));
}

function mergeById(original = [], incoming = [], canEdit = () => false, deletions = new Set()) {
  const nextById = mapById(incoming);
  const merged = original.map((item) => {
    const updated = nextById.get(String(item.id));
    if (!updated) return deletions.has(String(item.id)) && canEdit(item) ? null : item;
    if (!canEdit(item)) return item;
    nextById.delete(String(item.id));
    return updated;
  }).filter(Boolean);
  for (const item of nextById.values()) if (canEdit(item, true)) merged.push(item);
  return merged;
}

function mergePersonalRows(before = [], incoming = [], member, kind) {
  const isOwn = (row) => kind === 'sf'
    ? Number(row.u) === member.legacy_id
    : row.to && [].concat(row.to).some((id) => Number(id) === member.legacy_id);
  if (kind === 'notif') {
    const key = (row) => {
      const copy = { ...row };
      delete copy.r;
      return stable(copy);
    };
    const oldKeys = new Set(before.map(key));
    const incomingByKey = new Map(incoming.map((row) => [key(row), row]));
    const keep = before.flatMap((row) => {
      const current = incomingByKey.get(key(row));
      if (!isOwn(row)) return [row];
      return current ? [current] : [];
    });
    const additions = incoming.filter((row) => !oldKeys.has(key(row)));
    return [...additions, ...keep];
  }
  const oldOwnIds = new Set(before.filter(isOwn).map(stable));
  const newOwnRows = incoming.filter(isOwn);
  const updatedOwnIds = new Set(newOwnRows.map(stable));
  const preserve = before.filter((row) => !isOwn(row) || updatedOwnIds.has(stable(row)));
  const additions = newOwnRows.filter((row) => !oldOwnIds.has(stable(row)));
  return [...additions, ...preserve.filter((row) => !isOwn(row) || newOwnRows.some((next) => stable(next) === stable(row)))];
}

export function scopeWorkspaceForMember(input, member) {
  const full = sanitizeWorkspace(input);
  if (member.role === 'Admin' || member.role === 'CEO') return full;

  const people = new Map(full.users.map((user) => [Number(user.id), user]));
  const managedDepartments = [member.department, ...Object.keys(full.cfg.dh || {}).filter((department) => Number(full.cfg.dh[department]) === member.legacy_id)];
  const projectVisible = (project) => {
    if (!project) return false;
    if (member.role === 'Employee') return (project.team || []).some((id) => Number(id) === member.legacy_id);
    if (Number(project.pm) === member.legacy_id) return true;
    return [project.pm, ...(project.team || [])].some((id) => managedDepartments.includes(people.get(Number(id))?.d));
  };
  const taskVisible = (task) => Number(task.a) === member.legacy_id || (member.role === 'Manager' && projectVisible(full.projects.find((project) => Number(project.id) === Number(task.pr))));
  full.projects = full.projects.filter((project) => projectVisible(project) || full.tasks.some((task) => Number(task.a) === member.legacy_id && Number(task.pr) === Number(project.id)));
  const visibleProjectIds = new Set(full.projects.map((project) => Number(project.id)));
  full.tasks = full.tasks.filter((task) => taskVisible(task) || (member.role === 'Employee' && visibleProjectIds.has(Number(task.pr)) && Number(task.a) === member.legacy_id));

  const visibleUserIds = new Set([member.legacy_id]);
  if (member.role === 'Manager') {
    for (const user of full.users) if (managedDepartments.includes(user.d)) visibleUserIds.add(Number(user.id));
  } else {
    for (const user of full.users) if (user.d === member.department) visibleUserIds.add(Number(user.id));
  }
  for (const project of full.projects) {
    visibleUserIds.add(Number(project.pm));
    for (const userId of project.team || []) visibleUserIds.add(Number(userId));
  }
  for (const task of full.tasks) {
    visibleUserIds.add(Number(task.a));
    visibleUserIds.add(Number(task.cr));
    visibleUserIds.add(Number(task.ab));
    visibleUserIds.add(Number(task.cb));
    for (const follower of task.fo || []) visibleUserIds.add(Number(follower));
    for (const comment of task.c || []) if (comment[4]) visibleUserIds.add(Number(comment[4]));
  }
  full.users = full.users.filter((user) => visibleUserIds.has(Number(user.id)));
  full.cfg.dep = (full.cfg.dep || []).filter((department) => managedDepartments.includes(department));
  full.cfg.des = [...new Set(full.users.map((user) => user.g).filter(Boolean))];
  full.cfg.dh = Object.fromEntries(Object.entries(full.cfg.dh || {}).filter(([department]) => full.cfg.dep.includes(department)));
  full.alog = full.alog.filter((entry) => member.role === 'Manager'
    ? full.users.some((user) => user.n === entry.u)
    : entry.u === member.display_name);
  full.notif = full.notif.filter((item) => item.to && [].concat(item.to).some((id) => Number(id) === member.legacy_id));
  full.sf = full.sf.filter((item) => Number(item.u) === member.legacy_id);
  full.req = full.req.filter((item) => Number(item.u) === member.legacy_id);
  full.arc = {
    p: (full.arc?.p || []).filter((project) => projectVisible(project)),
    t: (full.arc?.t || []).filter((task) => Number(task.a) === member.legacy_id || visibleProjectIds.has(Number(task.pr))),
  };
  return full;
}

export function mergeScopedWorkspace(beforeInput, incomingInput, member) {
  const before = sanitizeWorkspace(beforeInput);
  const incoming = sanitizeWorkspace(incomingInput);
  if (member.role === 'Admin') return incoming;
  const merged = structuredClone(before);
  const personalFields = ['n', 'th', 'ac', 'n1', 'n2', 'notes', 'links'];
  const incomingSelf = incoming.users.find((user) => Number(user.id) === member.legacy_id);
  if (incomingSelf) {
    merged.users = before.users.map((user) => Number(user.id) === member.legacy_id
      ? { ...user, ...Object.fromEntries(personalFields.filter((key) => key in incomingSelf).map((key) => [key, incomingSelf[key]])) }
      : user);
  }
  const priorLogs = new Set((before.alog || []).map(stable));
  const newLogs = (incoming.alog || []).filter((entry) => !priorLogs.has(stable(entry)) && entry.u === member.display_name);
  merged.alog = [...newLogs, ...(before.alog || [])];
  if (member.role === 'Manager') {
    const managedProject = (project) => Number(project.pm) === member.legacy_id;
    const visibleProject = (project) => managerCanSeeProject(member, before, project);
    const managedTask = (task) => visibleProject(before.projects.find((project) => Number(project.id) === Number(task.pr)) || {});
    const archiveProjectIds = new Set((incoming.arc?.p || []).map((row) => String(row.id)));
    const archiveTaskIds = new Set((incoming.arc?.t || []).map((row) => String(row.id)));
    const restoreProjectIds = new Set((incoming.projects || []).map((row) => String(row.id)));
    const restoreTaskIds = new Set((incoming.tasks || []).map((row) => String(row.id)));
    merged.projects = mergeById(before.projects, incoming.projects, (project) => managedProject(project), archiveProjectIds);
    merged.tasks = mergeById(before.tasks, incoming.tasks, (task) => managedTask(task) || Number(task.a) === member.legacy_id, archiveTaskIds);
    merged.arc = {
      p: mergeById(before.arc?.p || [], incoming.arc?.p || [], (project) => managedProject(project), restoreProjectIds),
      t: mergeById(before.arc?.t || [], incoming.arc?.t || [], (task) => {
        const project = before.projects.find((row) => Number(row.id) === Number(task.pr)) || before.arc?.p?.find((row) => Number(row.id) === Number(task.pr));
        return Number(task.a) === member.legacy_id || visibleProject(project || {});
      }, restoreTaskIds),
    };
    merged.sf = mergePersonalRows(before.sf, incoming.sf, member, 'sf');
    merged.notif = mergePersonalRows(before.notif, incoming.notif, member, 'notif');
    return merged;
  }

  if (member.role === 'CEO') {
    const mergeApprovals = (collection) => before[collection].map((record) => {
      const next = mapById(incoming[collection]).get(String(record.id));
      if (!record.req || !next || next.req) return record;
      return { ...record, req: null, ...(next.ext !== undefined ? { ext: next.ext } : {}) };
    });
    merged.projects = mergeApprovals('projects');
    merged.tasks = mergeApprovals('tasks');
    merged.sf = mergePersonalRows(before.sf, incoming.sf, member, 'sf');
    merged.notif = mergePersonalRows(before.notif, incoming.notif, member, 'notif');
    return merged;
  }

  if (member.role === 'Employee') {
    const archiveTaskIds = new Set((incoming.arc?.t || []).map((row) => String(row.id)));
    const restoreTaskIds = new Set((incoming.tasks || []).map((row) => String(row.id)));
    merged.tasks = mergeById(before.tasks, incoming.tasks, (task) => Number(task.a) === member.legacy_id, archiveTaskIds);
    merged.arc = {
      p: before.arc?.p || [],
      t: mergeById(before.arc?.t || [], incoming.arc?.t || [], (task) => Number(task.a) === member.legacy_id, restoreTaskIds),
    };
    merged.sf = mergePersonalRows(before.sf, incoming.sf, member, 'sf');
    merged.notif = mergePersonalRows(before.notif, incoming.notif, member, 'notif');
    return merged;
  }
  return merged;
}

function onlyOwnTaskChanges(before, after, memberId) {
  const oldTasks = mapById(before.tasks);
  const newTasks = mapById(after.tasks);
  const archivedNow = new Set((after.arc?.t || []).map((task) => String(task.id)));
  const archivedBefore = new Map((before.arc?.t || []).map((task) => [String(task.id), task]));
  for (const [id, previous] of oldTasks) {
    if (!newTasks.has(id) && (Number(previous.a) !== memberId || !archivedNow.has(id))) return false;
  }
  for (const [id, next] of newTasks) {
    const prev = oldTasks.get(id);
    if (!prev) {
      const archived = archivedBefore.get(id);
      if (!archived || Number(archived.a) !== memberId) return false;
      continue;
    }
    if (stable(prev) === stable(next)) continue;
    if (Number(prev.a) !== memberId) return false;
    const permitted = new Set(['s', 'p', 'c', 'sub', 'fo', 'hs', 'att', 'acc', 'cm', 'req', 'updated_at']);
    if (Object.keys({ ...prev, ...next }).some((key) => !permitted.has(key) && stable(prev[key]) !== stable(next[key]))) return false;
  }
  return true;
}

function validateActivityLog(before, after, member) {
  const previousLog = before.alog || [];
  const nextLog = after.alog || [];
  if (nextLog.length < previousLog.length || stable(nextLog.slice(nextLog.length - previousLog.length)) !== stable(previousLog)) {
    throw new ApiError(403, 'FORBIDDEN', 'Activity history cannot be edited or removed.');
  }
  const addedLog = nextLog.slice(0, nextLog.length - previousLog.length);
  if (addedLog.length > 100 || addedLog.some((entry) => entry.u !== member.display_name)) {
    throw new ApiError(403, 'FORBIDDEN', 'Activity entries must be created by the signed-in member.');
  }
}

function validatePersonalData(before, after, member) {
  const previousNotifications = before.notif || [];
  const nextNotifications = after.notif || [];
  const nextNotificationSet = new Set(nextNotifications.map(stable));
  const owned = (item) => item.to && [].concat(item.to).some((id) => Number(id) === member.legacy_id);
  for (const notification of previousNotifications) {
    if (!owned(notification) && !nextNotificationSet.has(stable(notification))) {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot remove another member’s notifications.');
    }
  }
  if (nextNotifications.length > previousNotifications.length + 200) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Too many notifications were added in one update.');
  }

  const previousSaved = new Map((before.sf || []).map((row) => [String(row.id), row]));
  const nextSaved = new Map((after.sf || []).map((row) => [String(row.id), row]));
  for (const [id, row] of previousSaved) {
    if (stable(row) !== stable(nextSaved.get(id)) && Number(row.u) !== member.legacy_id) {
      throw new ApiError(403, 'FORBIDDEN', 'You can only edit your own saved filters.');
    }
  }
  for (const [id, row] of nextSaved) {
    if (!previousSaved.has(id) && Number(row.u) !== member.legacy_id) {
      throw new ApiError(403, 'FORBIDDEN', 'You can only create your own saved filters.');
    }
  }
}

export function authorizeWorkspaceUpdate(beforeInput, afterInput, member) {
  const before = sanitizeWorkspace(beforeInput);
  const after = sanitizeWorkspace(afterInput);
  validateActivityLog(before, after, member);
  validateExtensionChanges(before, after, member);
  validateTaskAssignmentChanges(before, after);
  validateTaskCommentChanges(before, after, member);
  if (member.role === 'Admin') return after;

  if (member.role === 'Manager') {
    const allowedSections = new Set(['projects', 'tasks', 'alog', 'notif', 'arc', 'req', 'sf']);
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      let beforeValue = before[key];
      let afterValue = after[key];
      if (key === 'users') {
        const allowedFields = new Set(['n', 'th', 'ac', 'n1', 'n2', 'notes', 'links']);
        const stripOwnProfile = (rows) => rows.map((user) => Number(user.id) === member.legacy_id
          ? Object.fromEntries(Object.entries(user).filter(([field]) => !allowedFields.has(field)))
          : user);
        beforeValue = stripOwnProfile(before.users);
        afterValue = stripOwnProfile(after.users);
      }
      if (!allowedSections.has(key) && stable(beforeValue) !== stable(afterValue)) {
        throw new ApiError(403, 'FORBIDDEN', 'Managers cannot change workspace settings, members, or role permissions.');
      }
    }
    validatePersonalData(before, after, member);
    const oldProjects = mapById(before.projects);
    const newProjects = mapById(after.projects);
    for (const [id, project] of newProjects) {
      const previous = oldProjects.get(id);
      if (!previous && !(before.perm?.Manager?.cp || []).includes('newproj')) {
        throw new ApiError(403, 'FORBIDDEN', 'Your manager role cannot create projects.');
      }
      if (!previous && Number(project.pm) !== member.legacy_id) {
        throw new ApiError(403, 'FORBIDDEN', 'Managers can only create projects they manage.');
      }
      if (previous && stable(previous) !== stable(project) && (Number(previous.pm) !== member.legacy_id || Number(previous.pm) !== Number(project.pm))) {
        throw new ApiError(403, 'FORBIDDEN', 'Managers can only change projects they manage.');
      }
    }
    const archivedProjectIds = new Set((after.arc?.p || []).map((project) => String(project.id)));
    for (const [id, previous] of oldProjects) {
      if (!newProjects.has(id) && (!archivedProjectIds.has(id) || Number(previous.pm) !== member.legacy_id)) {
        throw new ApiError(403, 'FORBIDDEN', 'Managers can only archive projects they manage.');
      }
    }
    if (stable(before.tasks) !== stable(after.tasks) && !onlyOwnTaskChanges(before, after, member.legacy_id)) {
      const oldTasks = mapById(before.tasks);
      const newTasks = mapById(after.tasks);
      const archivedTaskIds = new Set((after.arc?.t || []).map((task) => String(task.id)));
      for (const [id, previous] of oldTasks) {
        if (!newTasks.has(id)) {
          const project = before.projects.find((item) => Number(item.id) === Number(previous.pr));
          if (!archivedTaskIds.has(id) || !(Number(previous.a) === member.legacy_id || managerCanSeeProject(member, before, project))) {
            throw new ApiError(403, 'FORBIDDEN', 'Managers can only archive tasks in projects they manage.');
          }
        }
      }
      for (const [id, task] of newTasks) {
        const previous = oldTasks.get(id);
        if (!previous) {
          const project = before.projects.find((item) => item.id === task.pr) || newProjects.get(String(task.pr));
          if (!managerCanSeeProject(member, before, project)) throw new ApiError(403, 'FORBIDDEN', 'Managers can only add tasks to projects in their departments.');
          if (Number(task.a) !== member.legacy_id && !(before.perm?.Manager?.cp || []).includes('assign')) {
            throw new ApiError(403, 'FORBIDDEN', 'Your manager role cannot assign tasks to other people.');
          }
        } else if (stable(previous) !== stable(task)) {
          const project = before.projects.find((item) => item.id === previous.pr);
          const projectManaged = managerCanSeeProject(member, before, project);
          const destination = newProjects.get(String(task.pr));
          if (!projectManaged && Number(previous.a) !== member.legacy_id) {
            throw new ApiError(403, 'FORBIDDEN', 'Managers can only change tasks in projects they manage.');
          }
          if (Number(previous.pr) !== Number(task.pr) && !managerCanSeeProject(member, before, destination)) {
            throw new ApiError(403, 'FORBIDDEN', 'Managers can only move tasks into projects they manage.');
          }
          if (Number(previous.a) !== Number(task.a) && !(before.perm?.Manager?.cp || []).includes('assign')) {
            throw new ApiError(403, 'FORBIDDEN', 'Your manager role cannot assign tasks to other people.');
          }
        }
      }
    }
    return after;
  }

  if (member.role === 'Employee') {
    validatePersonalData(before, after, member);
    const beforeWithoutUserActivity = structuredClone(before);
    const afterWithoutUserActivity = structuredClone(after);
    beforeWithoutUserActivity.alog = [];
    afterWithoutUserActivity.alog = [];
    beforeWithoutUserActivity.notif = [];
    afterWithoutUserActivity.notif = [];
    beforeWithoutUserActivity.sf = [];
    afterWithoutUserActivity.sf = [];
    beforeWithoutUserActivity.arc = afterWithoutUserActivity.arc;
    beforeWithoutUserActivity.tasks = afterWithoutUserActivity.tasks;
    const allowedFields = new Set(['n', 'th', 'ac', 'n1', 'n2', 'notes', 'links']);
    const stripOwnProfile = (rows) => rows.map((user) => Number(user.id) === member.legacy_id
      ? Object.fromEntries(Object.entries(user).filter(([field]) => !allowedFields.has(field)))
      : user);
    beforeWithoutUserActivity.users = stripOwnProfile(before.users);
    afterWithoutUserActivity.users = stripOwnProfile(after.users);
    if (stable(beforeWithoutUserActivity) !== stable(afterWithoutUserActivity) || !onlyOwnTaskChanges(before, after, member.legacy_id)) {
      throw new ApiError(403, 'FORBIDDEN', 'Employees can only update their own assigned tasks and personal activity.');
    }
    return after;
  }

  if (member.role === 'CEO') {
    validatePersonalData(before, after, member);
    const beforeWithoutPersonalChanges = structuredClone(before);
    const afterWithoutPersonalChanges = structuredClone(after);
    beforeWithoutPersonalChanges.alog = [];
    afterWithoutPersonalChanges.alog = [];
    beforeWithoutPersonalChanges.notif = [];
    afterWithoutPersonalChanges.notif = [];
    beforeWithoutPersonalChanges.sf = [];
    afterWithoutPersonalChanges.sf = [];
    const allowedFields = new Set(['n', 'th', 'ac', 'n1', 'n2', 'notes', 'links']);
    const stripOwnProfile = (rows) => rows.map((user) => Number(user.id) === member.legacy_id
      ? Object.fromEntries(Object.entries(user).filter(([field]) => !allowedFields.has(field)))
      : user);
    beforeWithoutPersonalChanges.users = stripOwnProfile(before.users);
    afterWithoutPersonalChanges.users = stripOwnProfile(after.users);
    for (const state of [beforeWithoutPersonalChanges, afterWithoutPersonalChanges]) {
      for (const collection of ['projects', 'tasks']) {
        state[collection] = state[collection].map((record) => {
          const clean = { ...record };
          delete clean.req;
          delete clean.ext;
          return clean;
        });
      }
    }
    if (stable(beforeWithoutPersonalChanges) !== stable(afterWithoutPersonalChanges)) {
      throw new ApiError(403, 'FORBIDDEN', 'CEOs can only approve extension requests and update personal settings.');
    }
    return after;
  }

  if (stable(before) !== stable(after)) throw new ApiError(403, 'FORBIDDEN', 'This workspace is read-only for your role.');
  return after;
}
