-- Move frequently edited workspace records to row-versioned storage.
alter table public.workspace_members
  add column if not exists profile_data jsonb not null default '{}'::jsonb,
  add column if not exists row_version bigint not null default 1,
  add column if not exists archived_at timestamptz;

alter table public.workspace_projects
  add column if not exists row_version bigint not null default 1,
  add column if not exists archived_at timestamptz;

alter table public.workspace_tasks
  add column if not exists row_version bigint not null default 1,
  add column if not exists archived_at timestamptz;

create table if not exists public.workspace_counters (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  entity text not null check (entity in ('member', 'project', 'task')),
  next_id bigint not null check (next_id > 0),
  primary key (workspace_id, entity)
);

alter table public.workspace_counters enable row level security;
revoke all on public.workspace_counters from anon, authenticated;
grant all on public.workspace_counters to service_role;

create index if not exists workspace_projects_archived_idx
  on public.workspace_projects(workspace_id, archived_at, status, due_date);
create index if not exists workspace_tasks_archived_idx
  on public.workspace_tasks(workspace_id, archived_at, project_legacy_id, assignee_legacy_id);
create index if not exists workspace_members_archived_idx
  on public.workspace_members(workspace_id, archived_at, department, role);
create index if not exists audit_events_workspace_latest_idx
  on public.audit_events(workspace_id, id desc);

-- Backfill normalized record rows from documents created by the first schema.
insert into public.workspace_projects (
  workspace_id, legacy_id, manager_legacy_id, status, due_date, search_text, payload, archived_at
)
select d.workspace_id, (record->>'id')::bigint, nullif(record->>'pm', '')::bigint,
  coalesce(record->>'s', ''), coalesce(record->>'due', ''),
  lower(concat_ws(' ', record->>'n', record->>'client', record->>'desc')),
  record, null
from public.workspace_documents d
cross join lateral jsonb_array_elements(coalesce(d.document->'projects', '[]'::jsonb)) as source(record)
on conflict (workspace_id, legacy_id) do nothing;

insert into public.workspace_projects (
  workspace_id, legacy_id, manager_legacy_id, status, due_date, search_text, payload, archived_at
)
select d.workspace_id, (record->>'id')::bigint, nullif(record->>'pm', '')::bigint,
  coalesce(record->>'s', ''), coalesce(record->>'due', ''),
  lower(concat_ws(' ', record->>'n', record->>'client', record->>'desc')),
  record, now()
from public.workspace_documents d
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(d.document->'arc') = 'object'
    then coalesce(d.document #> '{arc,p}', '[]'::jsonb) else '[]'::jsonb end
) as source(record)
on conflict (workspace_id, legacy_id) do nothing;

insert into public.workspace_tasks (
  workspace_id, legacy_id, project_legacy_id, assignee_legacy_id, status, priority, due_date, search_text, payload, archived_at
)
select d.workspace_id, (record->>'id')::bigint, nullif(record->>'pr', '')::bigint,
  nullif(record->>'a', '')::bigint, coalesce(record->>'s', ''), coalesce(record->>'pri', ''),
  coalesce(record->>'due', ''), lower(concat_ws(' ', record->>'t', record->>'desc')), record, null
from public.workspace_documents d
cross join lateral jsonb_array_elements(coalesce(d.document->'tasks', '[]'::jsonb)) as source(record)
on conflict (workspace_id, legacy_id) do nothing;

insert into public.workspace_tasks (
  workspace_id, legacy_id, project_legacy_id, assignee_legacy_id, status, priority, due_date, search_text, payload, archived_at
)
select d.workspace_id, (record->>'id')::bigint, nullif(record->>'pr', '')::bigint,
  nullif(record->>'a', '')::bigint, coalesce(record->>'s', ''), coalesce(record->>'pri', ''),
  coalesce(record->>'due', ''), lower(concat_ws(' ', record->>'t', record->>'desc')), record, now()
from public.workspace_documents d
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(d.document->'arc') = 'object'
    then coalesce(d.document #> '{arc,t}', '[]'::jsonb) else '[]'::jsonb end
) as source(record)
on conflict (workspace_id, legacy_id) do nothing;

update public.workspace_members wm set
  profile_data = coalesce(wm.profile_data, '{}'::jsonb) ||
    (source.record - array['id', 'n', 'e', 'r', 'd', 'g', 'rt', 'on', 'arch', '_version', 'pw', 'password', 'password_hash', 'fails', 'lock', 'reset_token', 'temporary_password']),
  archived_at = case when coalesce(source.record->>'arch', '0') in ('1', 'true') then now() else wm.archived_at end,
  is_active = case when coalesce(source.record->>'arch', '0') in ('1', 'true') then false else wm.is_active end
from public.workspace_documents d
cross join lateral jsonb_array_elements(coalesce(d.document->'users', '[]'::jsonb)) as source(record)
where wm.workspace_id = d.workspace_id and wm.legacy_id = (source.record->>'id')::bigint;

insert into public.workspace_counters(workspace_id, entity, next_id)
select w.id, counters.entity, counters.next_id
from public.workspaces w
cross join lateral (
  select 'member'::text as entity, coalesce(max(legacy_id), 0) + 1 as next_id
  from public.workspace_members wm where wm.workspace_id = w.id
  union all
  select 'project', coalesce(max(legacy_id), 0) + 1
  from public.workspace_projects wp where wp.workspace_id = w.id
  union all
  select 'task', coalesce(max(legacy_id), 0) + 1
  from public.workspace_tasks wt where wt.workspace_id = w.id
) counters
on conflict (workspace_id, entity) do nothing;

update public.workspace_documents
set document = document - 'users' - 'projects' - 'tasks' - 'arc';

create or replace function public.allocate_workspace_record_id(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_entity text
)
returns bigint
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  allocated_id bigint;
begin
  if p_entity not in ('project', 'task', 'member') then raise exception 'INVALID_ENTITY'; end if;
  if not exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace_id and auth_user_id = p_actor_id and is_active
  ) then raise exception 'NOT_AUTHORIZED'; end if;
  update public.workspace_counters
  set next_id = next_id + 1
  where workspace_id = p_workspace_id and entity = p_entity
  returning next_id - 1 into allocated_id;
  if allocated_id is null then raise exception 'COUNTER_NOT_FOUND'; end if;
  return allocated_id;
end;
$$;

create or replace function public.create_workspace(
  p_actor_id uuid,
  p_name text,
  p_email text,
  p_display_name text,
  p_document jsonb
)
returns table(workspace_id uuid, version bigint)
language plpgsql security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  new_workspace_id uuid;
  clean_document jsonb;
begin
  if p_actor_id is null or p_name is null or length(trim(p_name)) not between 1 and 120 then
    raise exception 'INVALID_WORKSPACE';
  end if;
  if exists (select 1 from public.workspace_members where auth_user_id = p_actor_id) then
    raise exception 'WORKSPACE_ALREADY_EXISTS';
  end if;
  clean_document := coalesce(p_document, '{}'::jsonb) - 'users' - 'projects' - 'tasks' - 'arc';
  insert into public.profiles (id, email, display_name)
  values (p_actor_id, lower(p_email), p_display_name)
  on conflict (id) do update set email = excluded.email, display_name = excluded.display_name, updated_at = now();
  insert into public.workspaces (name, owner_user_id) values (trim(p_name), p_actor_id) returning id into new_workspace_id;
  insert into public.workspace_members (workspace_id, auth_user_id, legacy_id, display_name, email, role, profile_data)
  values (
    new_workspace_id, p_actor_id, 1, p_display_name, lower(p_email), 'Admin',
    coalesce((p_document->'users'->0) - array['id', 'n', 'e', 'r', 'd', 'g', 'rt', 'on', 'arch', '_version', 'pw', 'password', 'password_hash', 'fails', 'lock', 'reset_token', 'temporary_password'], '{}'::jsonb)
  );
  insert into public.workspace_documents (workspace_id, document, version)
  values (new_workspace_id, clean_document, 1);
  insert into public.workspace_counters(workspace_id, entity, next_id) values
    (new_workspace_id, 'member', 2), (new_workspace_id, 'project', 1), (new_workspace_id, 'task', 1);
  insert into public.audit_events (workspace_id, actor_user_id, event_type, metadata)
  values (new_workspace_id, p_actor_id, 'workspace.created', jsonb_build_object('name', trim(p_name)));
  return query select new_workspace_id, 1::bigint;
end;
$$;

create or replace function public.add_workspace_member(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_auth_user_id uuid,
  p_name text,
  p_email text,
  p_role text,
  p_department text,
  p_designation text,
  p_reports_to bigint
)
returns table(legacy_id bigint, version bigint)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  new_legacy_id bigint;
  current_version bigint;
begin
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace_id and auth_user_id = p_actor_id and role = 'Admin' and is_active) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_role not in ('Admin', 'CEO', 'Manager', 'Employee') then raise exception 'INVALID_ROLE'; end if;
  if coalesce(p_reports_to, 0) > 0 and not exists (
    select 1 from public.workspace_members where workspace_id = p_workspace_id and legacy_id = p_reports_to and is_active
  ) then raise exception 'INVALID_REPORTING_LINE'; end if;
  update public.workspace_counters set next_id = next_id + 1
  where workspace_id = p_workspace_id and entity = 'member'
  returning next_id - 1 into new_legacy_id;
  if new_legacy_id is null then raise exception 'COUNTER_NOT_FOUND'; end if;
  insert into public.profiles (id, email, display_name)
  values (p_auth_user_id, lower(p_email), p_name)
  on conflict (id) do update set email = excluded.email, display_name = excluded.display_name, updated_at = now();
  insert into public.workspace_members (workspace_id, auth_user_id, legacy_id, display_name, email, role, department, designation, reports_to)
  values (p_workspace_id, p_auth_user_id, new_legacy_id, p_name, lower(p_email), p_role, coalesce(p_department, ''), coalesce(p_designation, ''), coalesce(p_reports_to, 0));
  select d.version into current_version from public.workspace_documents d where d.workspace_id = p_workspace_id;
  insert into public.audit_events (workspace_id, actor_user_id, event_type, metadata)
  values (p_workspace_id, p_actor_id, 'workspace.member.invited', jsonb_build_object('member_id', new_legacy_id, 'role', p_role));
  return query select new_legacy_id, current_version;
end;
$$;

create or replace function public.apply_workspace_changes(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_expected_document_version bigint,
  p_write_document boolean,
  p_document jsonb,
  p_project_changes jsonb,
  p_task_changes jsonb,
  p_member_changes jsonb
)
returns table(document_version bigint, revision bigint)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  current_version bigint;
  current_document jsonb;
  change jsonb;
  payload jsonb;
  target_id bigint;
  expected_version bigint;
  is_archived boolean;
  is_deleted boolean;
  latest_revision bigint;
begin
  if not exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace_id and auth_user_id = p_actor_id and is_active
  ) then raise exception 'NOT_AUTHORIZED'; end if;

  if p_write_document then
    select version, document into current_version, current_document
    from public.workspace_documents where workspace_id = p_workspace_id for update;
    if current_version is null then raise exception 'NOT_FOUND'; end if;
    if current_version <> p_expected_document_version then raise exception 'DOCUMENT_VERSION_CONFLICT'; end if;
    update public.workspace_documents
    set document = coalesce(p_document, '{}'::jsonb) - 'users' - 'projects' - 'tasks' - 'arc',
        version = current_version + 1, updated_at = now()
    where workspace_id = p_workspace_id;
    update public.workspaces
    set name = coalesce(nullif(p_document #>> '{cfg,co}', ''), name), updated_at = now()
    where id = p_workspace_id;
    current_version := current_version + 1;
  else
    select version into current_version from public.workspace_documents where workspace_id = p_workspace_id;
    if current_version is null then raise exception 'NOT_FOUND'; end if;
  end if;

  for change in select value from jsonb_array_elements(coalesce(p_project_changes, '[]'::jsonb))
  loop
    target_id := (change->>'id')::bigint;
    expected_version := nullif(change->>'expected_version', '')::bigint;
    payload := coalesce(change->'payload', '{}'::jsonb) - '_version';
    is_archived := coalesce((change->>'archived')::boolean, false);
    is_deleted := coalesce((change->>'deleted')::boolean, false);
    if is_deleted then
      delete from public.workspace_projects
      where workspace_id = p_workspace_id and legacy_id = target_id and row_version = expected_version;
      if not found then raise exception 'ROW_VERSION_CONFLICT'; end if;
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, 'workspace.project.deleted', jsonb_build_object('project_id', target_id));
    elsif expected_version is null then
      insert into public.workspace_projects(workspace_id, legacy_id, manager_legacy_id, status, due_date, search_text, payload, archived_at)
      values (p_workspace_id, target_id, nullif(payload->>'pm', '')::bigint, coalesce(payload->>'s', ''), coalesce(payload->>'due', ''),
        lower(concat_ws(' ', payload->>'n', payload->>'client', payload->>'desc')), payload, case when is_archived then now() else null end);
      update public.workspace_counters set next_id = greatest(next_id, target_id + 1)
      where workspace_id = p_workspace_id and entity = 'project';
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, 'workspace.project.created', jsonb_build_object('project_id', target_id));
    else
      update public.workspace_projects set
        manager_legacy_id = nullif(payload->>'pm', '')::bigint,
        status = coalesce(payload->>'s', ''), due_date = coalesce(payload->>'due', ''),
        search_text = lower(concat_ws(' ', payload->>'n', payload->>'client', payload->>'desc')),
        payload = payload, archived_at = case when is_archived then coalesce(archived_at, now()) else null end,
        row_version = row_version + 1, updated_at = now()
      where workspace_id = p_workspace_id and legacy_id = target_id and row_version = expected_version;
      if not found then raise exception 'ROW_VERSION_CONFLICT'; end if;
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, case when is_archived then 'workspace.project.archived' else 'workspace.project.updated' end,
        jsonb_build_object('project_id', target_id));
    end if;
  end loop;

  for change in select value from jsonb_array_elements(coalesce(p_task_changes, '[]'::jsonb))
  loop
    target_id := (change->>'id')::bigint;
    expected_version := nullif(change->>'expected_version', '')::bigint;
    payload := coalesce(change->'payload', '{}'::jsonb) - '_version';
    is_archived := coalesce((change->>'archived')::boolean, false);
    is_deleted := coalesce((change->>'deleted')::boolean, false);
    if is_deleted then
      delete from public.workspace_tasks
      where workspace_id = p_workspace_id and legacy_id = target_id and row_version = expected_version;
      if not found then raise exception 'ROW_VERSION_CONFLICT'; end if;
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, 'workspace.task.deleted', jsonb_build_object('task_id', target_id));
    elsif expected_version is null then
      insert into public.workspace_tasks(workspace_id, legacy_id, project_legacy_id, assignee_legacy_id, status, priority, due_date, search_text, payload, archived_at)
      values (p_workspace_id, target_id, nullif(payload->>'pr', '')::bigint, nullif(payload->>'a', '')::bigint,
        coalesce(payload->>'s', ''), coalesce(payload->>'pri', ''), coalesce(payload->>'due', ''),
        lower(concat_ws(' ', payload->>'t', payload->>'desc')), payload, case when is_archived then now() else null end);
      update public.workspace_counters set next_id = greatest(next_id, target_id + 1)
      where workspace_id = p_workspace_id and entity = 'task';
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, 'workspace.task.created', jsonb_build_object('task_id', target_id));
    else
      update public.workspace_tasks set
        project_legacy_id = nullif(payload->>'pr', '')::bigint,
        assignee_legacy_id = nullif(payload->>'a', '')::bigint,
        status = coalesce(payload->>'s', ''), priority = coalesce(payload->>'pri', ''), due_date = coalesce(payload->>'due', ''),
        search_text = lower(concat_ws(' ', payload->>'t', payload->>'desc')),
        payload = payload, archived_at = case when is_archived then coalesce(archived_at, now()) else null end,
        row_version = row_version + 1, updated_at = now()
      where workspace_id = p_workspace_id and legacy_id = target_id and row_version = expected_version;
      if not found then raise exception 'ROW_VERSION_CONFLICT'; end if;
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, case when is_archived then 'workspace.task.archived' else 'workspace.task.updated' end,
        jsonb_build_object('task_id', target_id));
    end if;
  end loop;

  for change in select value from jsonb_array_elements(coalesce(p_member_changes, '[]'::jsonb))
  loop
    target_id := (change->>'id')::bigint;
    expected_version := nullif(change->>'expected_version', '')::bigint;
    payload := coalesce(change->'payload', '{}'::jsonb);
    update public.workspace_members set
      display_name = left(coalesce(nullif(payload->>'n', ''), display_name), 120),
      role = coalesce(payload->>'r', role), department = left(coalesce(payload->>'d', ''), 120),
      designation = left(coalesce(payload->>'g', ''), 120), reports_to = coalesce(nullif(payload->>'rt', '')::bigint, 0),
      is_active = coalesce(nullif(payload->>'on', '')::int, 1) <> 0,
      archived_at = case when coalesce(payload->>'arch', '0') in ('1', 'true') then coalesce(archived_at, now()) else null end,
      profile_data = payload - array['id', 'n', 'e', 'r', 'd', 'g', 'rt', 'on', 'arch', '_version', 'pw', 'password', 'password_hash', 'fails', 'lock', 'reset_token', 'temporary_password'],
      row_version = row_version + 1, updated_at = now()
    where workspace_id = p_workspace_id and legacy_id = target_id and row_version = expected_version;
    if not found then raise exception 'ROW_VERSION_CONFLICT'; end if;
    update public.profiles profile set display_name = member.display_name, email = member.email, updated_at = now()
    from public.workspace_members member
    where member.workspace_id = p_workspace_id and member.legacy_id = target_id and profile.id = member.auth_user_id;
    insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
    values (p_workspace_id, p_actor_id, 'workspace.member.updated', jsonb_build_object('member_id', target_id));
  end loop;

  if p_write_document then
    insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
    values (p_workspace_id, p_actor_id, 'workspace.settings.updated', jsonb_build_object(
      'version', current_version,
      'changed_sections', (select coalesce(jsonb_agg(keys.key), '[]'::jsonb)
        from jsonb_object_keys(coalesce(p_document, '{}'::jsonb) - 'users' - 'projects' - 'tasks' - 'arc') as keys(key)
        where (coalesce(p_document, '{}'::jsonb) - 'users' - 'projects' - 'tasks' - 'arc')->keys.key is distinct from current_document->keys.key)
    ));
  end if;
  if not p_write_document and jsonb_array_length(coalesce(p_project_changes, '[]'::jsonb)) = 0
    and jsonb_array_length(coalesce(p_task_changes, '[]'::jsonb)) = 0
    and jsonb_array_length(coalesce(p_member_changes, '[]'::jsonb)) = 0 then
    return query select current_version, coalesce((select max(id) from public.audit_events where workspace_id = p_workspace_id), 0);
    return;
  end if;
  select max(id) into latest_revision from public.audit_events where workspace_id = p_workspace_id;
  return query select current_version, coalesce(latest_revision, 0);
end;
$$;

-- Keep the old function safe for compatibility callers: it only writes ancillary document data.
create or replace function public.save_workspace_document(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_expected_version bigint,
  p_document jsonb
)
returns table(version bigint)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  current_version bigint;
begin
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace_id and auth_user_id = p_actor_id and is_active) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  select version into current_version from public.workspace_documents where workspace_id = p_workspace_id for update;
  if current_version is null then raise exception 'NOT_FOUND'; end if;
  if current_version <> p_expected_version then raise exception 'VERSION_CONFLICT'; end if;
  update public.workspace_documents set document = coalesce(p_document, '{}'::jsonb) - 'users' - 'projects' - 'tasks' - 'arc',
    version = current_version + 1, updated_at = now() where workspace_id = p_workspace_id;
  insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
  values (p_workspace_id, p_actor_id, 'workspace.settings.updated', jsonb_build_object('version', current_version + 1));
  return query select current_version + 1;
end;
$$;

drop function if exists public.finalize_task_attachment(uuid, uuid, bigint, jsonb, uuid, bigint);
create or replace function public.finalize_task_attachment(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_expected_version bigint,
  p_task_payload jsonb,
  p_attachment_id uuid,
  p_task_legacy_id bigint
)
returns table(version bigint, revision bigint)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  current_status text;
  attachment_uploader uuid;
  next_version bigint;
  latest_revision bigint;
  payload jsonb;
begin
  select status, uploaded_by into current_status, attachment_uploader
  from public.task_attachments where id = p_attachment_id and workspace_id = p_workspace_id and task_legacy_id = p_task_legacy_id for update;
  if attachment_uploader is distinct from p_actor_id then raise exception 'ATTACHMENT_NOT_OWNER'; end if;
  if current_status = 'ready' then
    select row_version into next_version from public.workspace_tasks where workspace_id = p_workspace_id and legacy_id = p_task_legacy_id;
    select max(id) into latest_revision from public.audit_events where workspace_id = p_workspace_id;
    return query select next_version, coalesce(latest_revision, 0);
    return;
  end if;
  if current_status is distinct from 'pending' then raise exception 'ATTACHMENT_NOT_PENDING'; end if;
  payload := coalesce(p_task_payload, '{}'::jsonb) - '_version';
  update public.workspace_tasks set
    status = coalesce(payload->>'s', ''), priority = coalesce(payload->>'pri', ''), due_date = coalesce(payload->>'due', ''),
    search_text = lower(concat_ws(' ', payload->>'t', payload->>'desc')), payload = payload,
    row_version = row_version + 1, updated_at = now()
  where workspace_id = p_workspace_id and legacy_id = p_task_legacy_id and archived_at is null and row_version = p_expected_version
  returning row_version into next_version;
  if next_version is null then raise exception 'ROW_VERSION_CONFLICT'; end if;
  update public.task_attachments set status = 'ready'
  where id = p_attachment_id and workspace_id = p_workspace_id and task_legacy_id = p_task_legacy_id and uploaded_by = p_actor_id;
  if not found then raise exception 'ATTACHMENT_NOT_PENDING'; end if;
  insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
  values (p_workspace_id, p_actor_id, 'workspace.task.attachment_added', jsonb_build_object('task_id', p_task_legacy_id, 'attachment_id', p_attachment_id));
  select max(id) into latest_revision from public.audit_events where workspace_id = p_workspace_id;
  return query select next_version, coalesce(latest_revision, 0);
end;
$$;

revoke all on function public.allocate_workspace_record_id(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.apply_workspace_changes(uuid, uuid, bigint, boolean, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.create_workspace(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.add_workspace_member(uuid, uuid, uuid, text, text, text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.save_workspace_document(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.finalize_task_attachment(uuid, uuid, bigint, jsonb, uuid, bigint) from public, anon, authenticated;
grant execute on function public.allocate_workspace_record_id(uuid, uuid, text) to service_role;
grant execute on function public.apply_workspace_changes(uuid, uuid, bigint, boolean, jsonb, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.create_workspace(uuid, text, text, text, jsonb) to service_role;
grant execute on function public.add_workspace_member(uuid, uuid, uuid, text, text, text, text, text, bigint) to service_role;
grant execute on function public.save_workspace_document(uuid, uuid, bigint, jsonb) to service_role;
grant execute on function public.finalize_task_attachment(uuid, uuid, bigint, jsonb, uuid, bigint) to service_role;
