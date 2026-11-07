-- Fix PL/pgSQL variable ambiguity with column "payload"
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
  v_payload jsonb;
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
    v_payload := coalesce(change->'payload', '{}'::jsonb) - '_version';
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
      values (p_workspace_id, target_id, nullif(v_payload->>'pm', '')::bigint, coalesce(v_payload->>'s', ''), coalesce(v_payload->>'due', ''),
        lower(concat_ws(' ', v_payload->>'n', v_payload->>'client', v_payload->>'desc')), v_payload, case when is_archived then now() else null end);
      update public.workspace_counters set next_id = greatest(next_id, target_id + 1)
      where workspace_id = p_workspace_id and entity = 'project';
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, 'workspace.project.created', jsonb_build_object('project_id', target_id));
    else
      update public.workspace_projects set
        manager_legacy_id = nullif(v_payload->>'pm', '')::bigint,
        status = coalesce(v_payload->>'s', ''), due_date = coalesce(v_payload->>'due', ''),
        search_text = lower(concat_ws(' ', v_payload->>'n', v_payload->>'client', v_payload->>'desc')),
        payload = v_payload, archived_at = case when is_archived then coalesce(archived_at, now()) else null end,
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
    v_payload := coalesce(change->'payload', '{}'::jsonb) - '_version';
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
      values (p_workspace_id, target_id, nullif(v_payload->>'pr', '')::bigint, nullif(v_payload->>'a', '')::bigint,
        coalesce(v_payload->>'s', ''), coalesce(v_payload->>'pri', ''), coalesce(v_payload->>'due', ''),
        lower(concat_ws(' ', v_payload->>'t', v_payload->>'desc')), v_payload, case when is_archived then now() else null end);
      update public.workspace_counters set next_id = greatest(next_id, target_id + 1)
      where workspace_id = p_workspace_id and entity = 'task';
      insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
      values (p_workspace_id, p_actor_id, 'workspace.task.created', jsonb_build_object('task_id', target_id));
    else
      update public.workspace_tasks set
        project_legacy_id = nullif(v_payload->>'pr', '')::bigint,
        assignee_legacy_id = nullif(v_payload->>'a', '')::bigint,
        status = coalesce(v_payload->>'s', ''), priority = coalesce(v_payload->>'pri', ''), due_date = coalesce(v_payload->>'due', ''),
        search_text = lower(concat_ws(' ', v_payload->>'t', v_payload->>'desc')),
        payload = v_payload, archived_at = case when is_archived then coalesce(archived_at, now()) else null end,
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
    v_payload := coalesce(change->'payload', '{}'::jsonb);
    update public.workspace_members set
      display_name = left(coalesce(nullif(v_payload->>'n', ''), display_name), 120),
      role = coalesce(v_payload->>'r', role), department = left(coalesce(v_payload->>'d', ''), 120),
      designation = left(coalesce(v_payload->>'g', ''), 120), reports_to = coalesce(nullif(v_payload->>'rt', '')::bigint, 0),
      profile_data = v_payload,
      is_active = case when v_payload ? 'on' then coalesce(nullif(v_payload->>'on', '')::int, 0) = 1 else is_active end,
      row_version = row_version + 1,
      archived_at = case
        when coalesce(nullif(v_payload->>'arch', '')::int, 0) = 1 then coalesce(archived_at, now())
        when v_payload ? 'arch' then null
        else archived_at
      end,
      updated_at = now()
    where workspace_id = p_workspace_id and legacy_id = target_id and row_version = expected_version;
    if not found then raise exception 'ROW_VERSION_CONFLICT'; end if;
    insert into public.audit_events(workspace_id, actor_user_id, event_type, metadata)
    values (p_workspace_id, p_actor_id, 'workspace.member.updated', jsonb_build_object('member_id', target_id));
  end loop;

  select max(id) into latest_revision from public.audit_events where workspace_id = p_workspace_id;
  return query select current_version, coalesce(latest_revision, 0);
end;
$$;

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
  v_payload jsonb;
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
  v_payload := coalesce(p_task_payload, '{}'::jsonb) - '_version';
  update public.workspace_tasks set
    status = coalesce(v_payload->>'s', ''), priority = coalesce(v_payload->>'pri', ''), due_date = coalesce(v_payload->>'due', ''),
    search_text = lower(concat_ws(' ', v_payload->>'t', v_payload->>'desc')), payload = v_payload,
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

