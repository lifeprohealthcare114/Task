import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeWorkspaceUpdate, mergeScopedWorkspace, sanitizeWorkspace, scopeWorkspaceForMember, validateWorkspaceReferences } from '../src/lib/workspace.js';

const base = () => ({
  cfg: { co: 'Orvexa', dh: {}, dep: ['Product', 'Design', 'Sales'] },
  users: [
    { id: 1, n: 'Admin', e: 'admin@example.com', r: 'Admin', d: 'Product', on: 1, pw: 'unsafe' },
    { id: 2, n: 'Manager', e: 'manager@example.com', r: 'Manager', d: 'Design', on: 1 },
    { id: 3, n: 'Employee', e: 'employee@example.com', r: 'Employee', d: 'Design', on: 1 },
    { id: 4, n: 'Other', e: 'other@example.com', r: 'Employee', d: 'Sales', on: 1 },
  ],
  projects: [
    { id: 10, n: 'Design', pm: 2, team: [3], p: 0, s: 'On going', start: '2026-01-01', due: '2026-12-01' },
    { id: 20, n: 'Other', pm: 1, team: [4], p: 0, s: 'On going', start: '2026-01-01', due: '2026-12-01' },
  ],
  tasks: [
    { id: 100, t: 'Mine', pr: 10, a: 3, cr: 2, s: 'To do', p: 0, start: '2026-01-01', due: '2026-11-01', att: [] },
    { id: 200, t: 'Other', pr: 20, a: 4, cr: 1, s: 'To do', p: 0, start: '2026-01-01', due: '2026-11-01', att: [] },
  ],
  alog: [], notif: [], arc: { p: [], t: [] }, req: [], sf: [], perm: {},
});

const employee = { legacy_id: 3, role: 'Employee', display_name: 'Employee', department: 'Design' };
const manager = { legacy_id: 2, role: 'Manager', display_name: 'Manager', department: 'Design' };
const ceo = { legacy_id: 5, role: 'CEO', display_name: 'CEO', department: '' };

test('workspace sanitation removes credential and lockout fields', () => {
  const state = sanitizeWorkspace(base());
  assert.equal(state.users[0].pw, undefined);
  assert.equal(state.users[0].fails, undefined);
});

test('employee snapshot is scoped and server merges an own task change with hidden records', () => {
  const full = base();
  const scoped = scopeWorkspaceForMember(full, employee);
  assert.equal(scoped.tasks.length, 1);
  assert.equal(scoped.projects.length, 1);
  assert.ok(!scoped.users.some((user) => user.id === 4));
  const submitted = structuredClone(scoped);
  submitted.tasks[0].s = 'In progress';
  const merged = mergeScopedWorkspace(full, submitted, employee);
  assert.equal(merged.tasks.find((task) => task.id === 100).s, 'In progress');
  assert.equal(merged.tasks.find((task) => task.id === 200).s, 'To do');
  assert.equal(authorizeWorkspaceUpdate(full, merged, employee).tasks[0].s, 'In progress');
});

test('employee cannot update another person’s task or workspace settings', () => {
  const full = base();
  const scoped = scopeWorkspaceForMember(full, employee);
  scoped.tasks[0].a = 4;
  assert.throws(() => authorizeWorkspaceUpdate(full, mergeScopedWorkspace(full, scoped, employee), employee), { code: 'FORBIDDEN' });
  const changedCompany = structuredClone(full);
  changedCompany.cfg.co = 'Changed';
  assert.throws(() => authorizeWorkspaceUpdate(full, changedCompany, employee), { code: 'FORBIDDEN' });
});

test('manager sees department records but cannot change workspace settings', () => {
  const full = base();
  const scoped = scopeWorkspaceForMember(full, manager);
  assert.ok(scoped.projects.some((project) => project.id === 10));
  assert.ok(!scoped.projects.some((project) => project.id === 20));
  const changed = structuredClone(full);
  changed.cfg.co = 'Changed';
  assert.throws(() => authorizeWorkspaceUpdate(full, changed, manager), { code: 'FORBIDDEN' });
});

test('workspace references reject missing assignees and project links', () => {
  assert.doesNotThrow(() => validateWorkspaceReferences(base()));
  const invalid = base();
  invalid.tasks[0].a = 999;
  assert.throws(() => validateWorkspaceReferences(invalid), { code: 'INVALID_TASK_ASSIGNEE' });
});

test('admins cannot rewrite prior activity entries or impersonate another member', () => {
  const before = base();
  before.alog = [{ t: '2026-01-01', ym: '2026-01', u: 'Admin', m: 'Created project' }];
  const member = { legacy_id: 1, role: 'Admin', display_name: 'Admin' };
  const deleted = structuredClone(before);
  deleted.alog = [];
  assert.throws(() => authorizeWorkspaceUpdate(before, deleted, member), { code: 'FORBIDDEN' });
  const impersonated = structuredClone(before);
  impersonated.alog.unshift({ t: '2026-01-02', ym: '2026-01', u: 'Manager', m: 'Changed access' });
  assert.throws(() => authorizeWorkspaceUpdate(before, impersonated, member), { code: 'FORBIDDEN' });
});

test('employees can submit an extension request for their own task', () => {
  const before = base();
  before.tasks[0].due = '2026-11-01';
  const submitted = scopeWorkspaceForMember(before, employee);
  submitted.tasks[0].req = { d: '2026-11-10', r: 'Waiting for client review', by: 'Employee', uid: 3, lv: 'm' };
  const merged = mergeScopedWorkspace(before, submitted, employee);
  assert.equal(authorizeWorkspaceUpdate(before, merged, employee).tasks[0].req.d, '2026-11-10');
});

test('employees cannot alter another member’s task comments', () => {
  const before = base();
  before.tasks[0].c = [['Manager', 'A review note', '2026-10-01T09:00:00.000Z', 0, 2]];
  const submitted = scopeWorkspaceForMember(before, employee);
  submitted.tasks[0].c = [];
  assert.throws(() => authorizeWorkspaceUpdate(before, mergeScopedWorkspace(before, submitted, employee), employee), { code: 'FORBIDDEN' });

  submitted.tasks[0].c = [before.tasks[0].c[0], ['Employee', 'My update', '2026-10-02T09:00:00.000Z', 0, 3]];
  assert.doesNotThrow(() => authorizeWorkspaceUpdate(before, mergeScopedWorkspace(before, submitted, employee), employee));
});

test('CEO can approve an extension when the role capability is enabled, while unrelated task changes are ignored', () => {
  const before = base();
  before.perm.CEO = { cp: ['approve'] };
  before.tasks[0] = {
    ...before.tasks[0],
    due: '2026-11-01',
    req: { d: '2026-11-10', r: 'Waiting for client review', by: 'Employee', uid: 3, lv: 'm' },
  };
  const submitted = scopeWorkspaceForMember(before, ceo);
  submitted.tasks[0].req = null;
  submitted.tasks[0].ext = [{ d: '2026-11-10', r: 'Waiting for client review', by: 'Employee, approved by CEO' }];
  submitted.tasks[0].s = 'Done';
  const merged = mergeScopedWorkspace(before, submitted, ceo);
  const saved = authorizeWorkspaceUpdate(before, merged, ceo);
  assert.equal(saved.tasks[0].req, null);
  assert.equal(saved.tasks[0].ext[0].d, '2026-11-10');
  assert.equal(saved.tasks[0].s, 'To do');
});

test('manager project creation and task assignment require their configured capabilities', () => {
  const before = base();
  before.perm.Manager = { cp: [] };
  const created = structuredClone(before);
  created.projects.push({ id: 30, n: 'New', pm: 2, team: [], s: 'Not started' });
  assert.throws(() => authorizeWorkspaceUpdate(before, created, manager), { code: 'FORBIDDEN' });

  const reassigned = structuredClone(before);
  reassigned.tasks[0].a = 4;
  assert.throws(() => authorizeWorkspaceUpdate(before, reassigned, manager), { code: 'FORBIDDEN' });

  before.perm.Manager.cp = ['assign'];
  const permittedReassignment = structuredClone(before);
  permittedReassignment.tasks[0].a = 4;
  assert.doesNotThrow(() => authorizeWorkspaceUpdate(before, permittedReassignment, manager));
});
