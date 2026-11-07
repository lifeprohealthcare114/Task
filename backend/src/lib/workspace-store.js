import { ApiError, throwSupabaseError } from './errors.js';

const stable = (value) => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

const comparable = (record, fields = []) => {
  const clean = { ...(record || {}) };
  for (const field of ['_version', ...fields]) delete clean[field];
  return clean;
};

function recordsById(active = [], archived = []) {
  const records = new Map();
  for (const record of active) records.set(String(record.id), { record, archived: false });
  for (const record of archived) records.set(String(record.id), { record, archived: true });
  return records;
}

function recordChanges(before, after, collection, archiveCollection) {
  const previous = recordsById(before[collection], before.arc?.[archiveCollection]);
  const next = recordsById(after[collection], after.arc?.[archiveCollection]);
  const changes = [];
  for (const [id, oldEntry] of previous) {
    const newEntry = next.get(id);
    const targetId = Number(id);
    if (!newEntry) {
      changes.push({ id: targetId, expected_version: Number(oldEntry.record._version) || 1, deleted: true });
      continue;
    }
    if (oldEntry.archived === newEntry.archived
      && stable(comparable(oldEntry.record, ['arch'])) === stable(comparable(newEntry.record, ['arch']))) continue;
    const payload = comparable(newEntry.record, ['arch']);
    changes.push({
      id: targetId,
      expected_version: Number(newEntry.record._version ?? oldEntry.record._version) || null,
      archived: newEntry.archived,
      payload,
    });
  }
  for (const [id, newEntry] of next) {
    if (previous.has(id)) continue;
    changes.push({
      id: Number(id),
      expected_version: null,
      archived: newEntry.archived,
      payload: comparable(newEntry.record, ['arch']),
    });
  }
  return changes;
}

function memberChanges(before, after) {
  const previous = new Map((before.users || []).map((user) => [String(user.id), user]));
  const next = new Map((after.users || []).map((user) => [String(user.id), user]));
  if (previous.size !== next.size || [...previous.keys()].some((id) => !next.has(id))) {
    throw new ApiError(422, 'USE_INVITE_FLOW', 'Add people using the invitation flow so sign-in identities are created securely.');
  }
  const changes = [];
  for (const [id, user] of next) {
    const oldUser = previous.get(id);
    if (stable(comparable(oldUser)) === stable(comparable(user))) continue;
    changes.push({
      id: Number(id),
      expected_version: Number(user._version ?? oldUser._version) || 1,
      payload: comparable(user),
    });
  }
  return changes;
}

function documentState(state) {
  const document = { ...state };
  for (const key of ['users', 'projects', 'tasks', 'arc']) delete document[key];
  return document;
}

export async function persistWorkspaceChanges({ admin, workspaceId, actorId, expectedDocumentVersion, before, after }) {
  const projects = recordChanges(before, after, 'projects', 'p');
  const tasks = recordChanges(before, after, 'tasks', 't');
  const members = memberChanges(before, after);
  const document = documentState(after);
  const writeDocument = stable(documentState(before)) !== stable(document);
  const rowVersions = {
    projects: Object.fromEntries(projects.filter((change) => !change.deleted).map((change) => [change.id, Number(change.expected_version || 0) + 1])),
    tasks: Object.fromEntries(tasks.filter((change) => !change.deleted).map((change) => [change.id, Number(change.expected_version || 0) + 1])),
    users: Object.fromEntries(members.map((change) => [change.id, Number(change.expected_version || 0) + 1])),
  };
  if (!writeDocument && projects.length === 0 && tasks.length === 0 && members.length === 0) {
    return { version: Number(expectedDocumentVersion) || 0, revision: 0, rowVersions };
  }
  const { data, error } = await admin.rpc('apply_workspace_changes', {
    p_workspace_id: workspaceId,
    p_actor_id: actorId,
    p_expected_document_version: expectedDocumentVersion,
    p_write_document: writeDocument,
    p_document: document,
    p_project_changes: projects,
    p_task_changes: tasks,
    p_member_changes: members,
  });
  if (error) throwSupabaseError(error, 'Could not save this workspace change.');
  const result = Array.isArray(data) ? data[0] : data;
  return {
    version: Number(result?.document_version ?? expectedDocumentVersion) || 0,
    revision: Number(result?.revision) || 0,
    rowVersions,
  };
}

export async function allocateWorkspaceId(admin, workspaceId, actorId, entity) {
  const { data, error } = await admin.rpc('allocate_workspace_record_id', {
    p_workspace_id: workspaceId,
    p_actor_id: actorId,
    p_entity: entity,
  });
  if (error) throwSupabaseError(error, 'Could not allocate a record ID.');
  const id = Number(data);
  if (!Number.isSafeInteger(id) || id < 1) throw new ApiError(500, 'ID_ALLOCATION_FAILED', 'Could not allocate a record ID.');
  return id;
}
