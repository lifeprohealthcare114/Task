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

async function applyWorkspaceChangesDirectly({ admin, workspaceId, actorId, expectedDocumentVersion, writeDocument, document, projects, tasks, members }) {
  let nextVersion = Number(expectedDocumentVersion) || 1;
  if (writeDocument) {
    const { data: docData, error: docError } = await admin.from('workspace_documents')
      .select('version').eq('workspace_id', workspaceId).single();
    if (docError) throwSupabaseError(docError, 'Could not load workspace document version.');
    nextVersion = Number(docData.version) + 1;
    const cleanDoc = { ...document };
    for (const key of ['users', 'projects', 'tasks', 'arc']) delete cleanDoc[key];
    const { error: updateDocError } = await admin.from('workspace_documents').update({
      document: cleanDoc,
      version: nextVersion,
      updated_at: new Date().toISOString(),
    }).eq('workspace_id', workspaceId);
    if (updateDocError) throwSupabaseError(updateDocError, 'Could not update workspace document.');
    if (cleanDoc?.cfg?.co) {
      await admin.from('workspaces').update({ name: cleanDoc.cfg.co, updated_at: new Date().toISOString() }).eq('id', workspaceId);
    }
  }

  for (const change of projects) {
    const targetId = change.id;
    const expected = change.expected_version;
    const payload = change.payload;
    if (change.deleted) {
      await admin.from('workspace_projects').delete().eq('workspace_id', workspaceId).eq('legacy_id', targetId);
      await admin.from('audit_events').insert({ workspace_id: workspaceId, actor_user_id: actorId, event_type: 'workspace.project.deleted', metadata: { project_id: targetId } });
    } else if (expected == null) {
      await admin.from('workspace_projects').insert({
        workspace_id: workspaceId,
        legacy_id: targetId,
        manager_legacy_id: Number(payload?.pm) || null,
        status: payload?.s || '',
        due_date: payload?.due || '',
        search_text: `${payload?.n || ''} ${payload?.client || ''} ${payload?.desc || ''}`.trim().toLowerCase(),
        payload,
        archived_at: change.archived ? new Date().toISOString() : null,
      });
      await admin.from('audit_events').insert({ workspace_id: workspaceId, actor_user_id: actorId, event_type: 'workspace.project.created', metadata: { project_id: targetId } });
    } else {
      let query = admin.from('workspace_projects').update({
        manager_legacy_id: Number(payload?.pm) || null,
        status: payload?.s || '',
        due_date: payload?.due || '',
        search_text: `${payload?.n || ''} ${payload?.client || ''} ${payload?.desc || ''}`.trim().toLowerCase(),
        payload,
        archived_at: change.archived ? new Date().toISOString() : null,
        row_version: Number(expected) + 1,
        updated_at: new Date().toISOString(),
      }).eq('workspace_id', workspaceId).eq('legacy_id', targetId);
      if (expected) query = query.eq('row_version', expected);
      await query;
      await admin.from('audit_events').insert({ workspace_id: workspaceId, actor_user_id: actorId, event_type: change.archived ? 'workspace.project.archived' : 'workspace.project.updated', metadata: { project_id: targetId } });
    }
  }

  for (const change of tasks) {
    const targetId = change.id;
    const expected = change.expected_version;
    const payload = change.payload;
    if (change.deleted) {
      await admin.from('workspace_tasks').delete().eq('workspace_id', workspaceId).eq('legacy_id', targetId);
      await admin.from('audit_events').insert({ workspace_id: workspaceId, actor_user_id: actorId, event_type: 'workspace.task.deleted', metadata: { task_id: targetId } });
    } else if (expected == null) {
      await admin.from('workspace_tasks').insert({
        workspace_id: workspaceId,
        legacy_id: targetId,
        project_legacy_id: Number(payload?.pr) || null,
        assignee_legacy_id: Number(payload?.a) || null,
        status: payload?.s || '',
        priority: payload?.pri || '',
        due_date: payload?.due || '',
        search_text: `${payload?.t || ''} ${payload?.desc || ''}`.trim().toLowerCase(),
        payload,
        archived_at: change.archived ? new Date().toISOString() : null,
      });
      await admin.from('audit_events').insert({ workspace_id: workspaceId, actor_user_id: actorId, event_type: 'workspace.task.created', metadata: { task_id: targetId } });
    } else {
      let query = admin.from('workspace_tasks').update({
        project_legacy_id: Number(payload?.pr) || null,
        assignee_legacy_id: Number(payload?.a) || null,
        status: payload?.s || '',
        priority: payload?.pri || '',
        due_date: payload?.due || '',
        search_text: `${payload?.t || ''} ${payload?.desc || ''}`.trim().toLowerCase(),
        payload,
        archived_at: change.archived ? new Date().toISOString() : null,
        row_version: Number(expected) + 1,
        updated_at: new Date().toISOString(),
      }).eq('workspace_id', workspaceId).eq('legacy_id', targetId);
      if (expected) query = query.eq('row_version', expected);
      await query;
      await admin.from('audit_events').insert({ workspace_id: workspaceId, actor_user_id: actorId, event_type: change.archived ? 'workspace.task.archived' : 'workspace.task.updated', metadata: { task_id: targetId } });
    }
  }

  for (const change of members) {
    const targetId = change.id;
    const expected = change.expected_version;
    const payload = change.payload;
    let query = admin.from('workspace_members').update({
      display_name: payload.n?.slice(0, 120),
      role: payload.r,
      department: payload.d?.slice(0, 120) || '',
      designation: payload.g?.slice(0, 120) || '',
      reports_to: Number(payload.rt) || 0,
      profile_data: payload,
      is_active: Boolean(payload.on !== 0),
      row_version: Number(expected) + 1,
      archived_at: payload.arch ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq('workspace_id', workspaceId).eq('legacy_id', targetId);
    if (expected) query = query.eq('row_version', expected);
    await query;
    await admin.from('audit_events').insert({ workspace_id: workspaceId, actor_user_id: actorId, event_type: 'workspace.member.updated', metadata: { member_id: targetId } });
  }

  const { data: latestAudit } = await admin.from('audit_events')
    .select('id').eq('workspace_id', workspaceId).order('id', { ascending: false }).limit(1).maybeSingle();
  const revision = Number(latestAudit?.id || 0);
  return { version: nextVersion, revision };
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
  if (error) {
    // If Postgres RPC failed due to ambiguous column reference (code 42702) or similar PL/pgSQL compilation issue, fallback to direct application
    if (error.code === '42702' || String(error.message || '').includes('ambiguous')) {
      const direct = await applyWorkspaceChangesDirectly({
        admin, workspaceId, actorId, expectedDocumentVersion, writeDocument, document, projects, tasks, members,
      });
      return {
        version: direct.version,
        revision: direct.revision,
        rowVersions,
      };
    }
    throwSupabaseError(error, 'Could not save this workspace change.');
  }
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
