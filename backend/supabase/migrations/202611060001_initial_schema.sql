create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  owner_user_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id bigint not null check (legacy_id > 0),
  display_name text not null check (length(display_name) between 1 and 120),
  email text not null,
  role text not null check (role in ('Admin', 'CEO', 'Manager', 'Employee')),
  department text not null default '',
  designation text not null default '',
  reports_to bigint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, auth_user_id),
  unique (workspace_id, legacy_id)
);

create table if not exists public.workspace_documents (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  document jsonb not null default '{}'::jsonb,
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_projects (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  legacy_id bigint not null,
  manager_legacy_id bigint,
  status text not null default '',
  due_date text not null default '',
  search_text text not null default '',
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, legacy_id)
);

create table if not exists public.workspace_tasks (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  legacy_id bigint not null,
  project_legacy_id bigint,
  assignee_legacy_id bigint,
  status text not null default '',
  priority text not null default '',
  due_date text not null default '',
  search_text text not null default '',
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, legacy_id)
);

create table if not exists public.audit_events (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (length(event_type) between 1 and 120),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  task_legacy_id bigint not null,
  uploaded_by uuid not null references auth.users(id),
  storage_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 255),
  content_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 20971520),
  status text not null default 'pending' check (status in ('pending', 'ready')),
  created_at timestamptz not null default now()
);

set search_path = public, extensions;
create index if not exists workspace_members_user_idx on public.workspace_members(auth_user_id, is_active, created_at);
create unique index if not exists workspace_members_single_workspace_user_idx on public.workspace_members(auth_user_id);
create index if not exists workspace_members_workspace_role_idx on public.workspace_members(workspace_id, role, is_active);
create index if not exists workspace_members_workspace_legacy_idx on public.workspace_members(workspace_id, legacy_id);
create index if not exists workspace_members_workspace_reports_to_idx on public.workspace_members(workspace_id, reports_to) where reports_to > 0;
create index if not exists workspace_members_active_directory_idx on public.workspace_members(workspace_id, department, role) where is_active;
create unique index if not exists workspace_members_workspace_email_idx on public.workspace_members(workspace_id, lower(email));
create index if not exists workspace_documents_document_gin_idx on public.workspace_documents using gin (document jsonb_path_ops);
create index if not exists workspace_documents_updated_idx on public.workspace_documents(updated_at desc);
create index if not exists workspace_projects_workspace_status_idx on public.workspace_projects(workspace_id, status, due_date);
create index if not exists workspace_projects_manager_idx on public.workspace_projects(workspace_id, manager_legacy_id, status);
create index if not exists workspace_projects_payload_gin_idx on public.workspace_projects using gin (payload jsonb_path_ops);
create index if not exists workspace_projects_search_idx on public.workspace_projects using gin (search_text gin_trgm_ops);
create index if not exists workspace_tasks_workspace_status_due_idx on public.workspace_tasks(workspace_id, status, due_date);
create index if not exists workspace_tasks_assignee_status_idx on public.workspace_tasks(workspace_id, assignee_legacy_id, status);
create index if not exists workspace_tasks_project_status_idx on public.workspace_tasks(workspace_id, project_legacy_id, status);
create index if not exists workspace_tasks_payload_gin_idx on public.workspace_tasks using gin (payload jsonb_path_ops);
create index if not exists workspace_tasks_search_idx on public.workspace_tasks using gin (search_text gin_trgm_ops);
create index if not exists audit_events_workspace_created_idx on public.audit_events(workspace_id, created_at desc, id desc);
create index if not exists audit_events_actor_created_idx on public.audit_events(actor_user_id, created_at desc);
create index if not exists task_attachments_task_created_idx on public.task_attachments(workspace_id, task_legacy_id, created_at desc);
create index if not exists task_attachments_uploader_created_idx on public.task_attachments(uploaded_by, created_at desc);
reset search_path;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-attachments', 'task-attachments', false, 20971520, array[
  'application/pdf', 'text/plain', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace
      and wm.auth_user_id = (select auth.uid())
      and wm.is_active
  );
$$;

create or replace function public.is_workspace_admin(target_workspace uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace
      and wm.auth_user_id = (select auth.uid())
      and wm.is_active and wm.role = 'Admin'
  );
$$;

revoke all on function public.is_workspace_member(uuid) from public, anon;
revoke all on function public.is_workspace_admin(uuid) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated, service_role;
grant execute on function public.is_workspace_admin(uuid) to authenticated, service_role;

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_documents enable row level security;
alter table public.workspace_projects enable row level security;
alter table public.workspace_tasks enable row level security;
alter table public.audit_events enable row level security;
alter table public.task_attachments enable row level security;

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists workspaces_select_member on public.workspaces;
create policy workspaces_select_member on public.workspaces for select to authenticated using (public.is_workspace_member(id));
drop policy if exists members_select_member on public.workspace_members;
create policy members_select_member on public.workspace_members for select to authenticated using (public.is_workspace_member(workspace_id));
drop policy if exists documents_select_member on public.workspace_documents;
create policy documents_select_member on public.workspace_documents for select to authenticated using (public.is_workspace_member(workspace_id));
drop policy if exists projects_select_member on public.workspace_projects;
create policy projects_select_member on public.workspace_projects for select to authenticated using (public.is_workspace_member(workspace_id));
drop policy if exists tasks_select_member on public.workspace_tasks;
create policy tasks_select_member on public.workspace_tasks for select to authenticated using (public.is_workspace_member(workspace_id));
drop policy if exists audit_select_member on public.audit_events;
create policy audit_select_member on public.audit_events for select to authenticated using (workspace_id is not null and public.is_workspace_member(workspace_id));
drop policy if exists attachments_select_member on public.task_attachments;
create policy attachments_select_member on public.task_attachments for select to authenticated using (public.is_workspace_member(workspace_id));

revoke all on public.profiles, public.workspaces, public.workspace_members, public.workspace_documents, public.workspace_projects, public.workspace_tasks, public.audit_events, public.task_attachments from anon, authenticated;
grant all on public.profiles, public.workspaces, public.workspace_members, public.workspace_documents, public.workspace_projects, public.workspace_tasks, public.audit_events, public.task_attachments to service_role;
grant usage, select on sequence public.audit_events_id_seq to service_role;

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
  clean_document := jsonb_set(coalesce(p_document, '{}'::jsonb), '{users}', jsonb_build_array(
    jsonb_build_object('id', 1, 'n', p_display_name, 'e', lower(p_email), 'r', 'Admin', 'd', '', 'g', 'Administrator', 'rt', 0, 'on', 1)
  ), true);
  insert into public.profiles (id, email, display_name)
  values (p_actor_id, lower(p_email), p_display_name)
  on conflict (id) do update set email = excluded.email, display_name = excluded.display_name, updated_at = now();
  insert into public.workspaces (name, owner_user_id) values (trim(p_name), p_actor_id) returning id into new_workspace_id;
  insert into public.workspace_members (workspace_id, auth_user_id, legacy_id, display_name, email, role)
  values (new_workspace_id, p_actor_id, 1, p_display_name, lower(p_email), 'Admin');
  insert into public.workspace_documents (workspace_id, document, version)
  values (new_workspace_id, clean_document, 1);
  insert into public.audit_events (workspace_id, actor_user_id, event_type, metadata)
  values (new_workspace_id, p_actor_id, 'workspace.created', jsonb_build_object('name', trim(p_name)));
  return query select new_workspace_id, 1::bigint;
end;
$$;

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
  old_document jsonb;
  member_count bigint;
  input_count bigint;
begin
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace_id and auth_user_id = p_actor_id and is_active) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  select d.version, d.document into current_version, old_document
  from public.workspace_documents d where d.workspace_id = p_workspace_id for update;
  if current_version is null then raise exception 'NOT_FOUND'; end if;
  if current_version <> p_expected_version then raise exception 'VERSION_CONFLICT'; end if;
  select count(*) into member_count from public.workspace_members where workspace_id = p_workspace_id;
  select count(*) into input_count from jsonb_array_elements(coalesce(p_document->'users', '[]'::jsonb));
  if member_count <> input_count then raise exception 'MEMBERSHIP_LIST_MISMATCH'; end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_document->'users', '[]'::jsonb)) as rows(user_row)
    where not exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = p_workspace_id and wm.legacy_id = (user_row->>'id')::bigint
    )
  ) then raise exception 'UNKNOWN_MEMBER'; end if;
  update public.workspace_members wm set
    display_name = left(coalesce(nullif(user_row->>'n', ''), wm.display_name), 120),
    role = coalesce(user_row->>'r', wm.role),
    department = left(coalesce(user_row->>'d', ''), 120),
    designation = left(coalesce(user_row->>'g', ''), 120),
    reports_to = coalesce(nullif(user_row->>'rt', '')::bigint, 0),
    is_active = coalesce(nullif(user_row->>'on', '')::int, 1) <> 0,
    updated_at = now()
  from jsonb_array_elements(coalesce(p_document->'users', '[]'::jsonb)) as rows(user_row)
  where wm.workspace_id = p_workspace_id and wm.legacy_id = (user_row->>'id')::bigint;
  update public.profiles profile set
    display_name = member.display_name,
    email = member.email,
    updated_at = now()
  from public.workspace_members member
  where member.workspace_id = p_workspace_id
    and profile.id = member.auth_user_id;
  update public.workspace_documents set document = p_document, version = current_version + 1, updated_at = now()
  where workspace_id = p_workspace_id;
  delete from public.workspace_projects wp where wp.workspace_id = p_workspace_id and not exists (
    select 1 from jsonb_array_elements(coalesce(p_document->'projects', '[]'::jsonb)) as rows(project_row)
    where (project_row->>'id')::bigint = wp.legacy_id
  );
  insert into public.workspace_projects (workspace_id, legacy_id, manager_legacy_id, status, due_date, search_text, payload, updated_at)
  select p_workspace_id, (project_row->>'id')::bigint, nullif(project_row->>'pm', '')::bigint,
    coalesce(project_row->>'s', ''), coalesce(project_row->>'due', ''), lower(concat_ws(' ', project_row->>'n', project_row->>'client', project_row->>'desc')),
    project_row, now()
  from jsonb_array_elements(coalesce(p_document->'projects', '[]'::jsonb)) as rows(project_row)
  on conflict (workspace_id, legacy_id) do update set manager_legacy_id = excluded.manager_legacy_id, status = excluded.status,
    due_date = excluded.due_date, search_text = excluded.search_text, payload = excluded.payload, updated_at = now();
  delete from public.workspace_tasks wt where wt.workspace_id = p_workspace_id and not exists (
    select 1 from jsonb_array_elements(coalesce(p_document->'tasks', '[]'::jsonb)) as rows(task_row)
    where (task_row->>'id')::bigint = wt.legacy_id
  );
  insert into public.workspace_tasks (workspace_id, legacy_id, project_legacy_id, assignee_legacy_id, status, priority, due_date, search_text, payload, updated_at)
  select p_workspace_id, (task_row->>'id')::bigint, nullif(task_row->>'pr', '')::bigint, nullif(task_row->>'a', '')::bigint,
    coalesce(task_row->>'s', ''), coalesce(task_row->>'pri', ''), coalesce(task_row->>'due', ''), lower(concat_ws(' ', task_row->>'t', task_row->>'desc')),
    task_row, now()
  from jsonb_array_elements(coalesce(p_document->'tasks', '[]'::jsonb)) as rows(task_row)
  on conflict (workspace_id, legacy_id) do update set project_legacy_id = excluded.project_legacy_id, assignee_legacy_id = excluded.assignee_legacy_id,
    status = excluded.status, priority = excluded.priority, due_date = excluded.due_date, search_text = excluded.search_text, payload = excluded.payload, updated_at = now();
  update public.workspaces set name = coalesce(nullif(p_document #>> '{cfg,co}', ''), name), updated_at = now()
  where id = p_workspace_id;
  insert into public.audit_events (workspace_id, actor_user_id, event_type, metadata)
  values (p_workspace_id, p_actor_id, 'workspace.document.updated', jsonb_build_object(
    'version', current_version + 1,
    'changed_sections', (select coalesce(jsonb_agg(keys.key), '[]'::jsonb) from jsonb_object_keys(p_document) as keys(key) where p_document->keys.key is distinct from old_document->keys.key)
  ));
  return query select current_version + 1;
end;
$$;

create or replace function public.finalize_task_attachment(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_expected_version bigint,
  p_document jsonb,
  p_attachment_id uuid,
  p_task_legacy_id bigint
)
returns table(version bigint)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  current_status text;
  attachment_uploader uuid;
  saved_version bigint;
begin
  select status, uploaded_by into current_status, attachment_uploader
  from public.task_attachments
  where id = p_attachment_id
    and workspace_id = p_workspace_id
    and task_legacy_id = p_task_legacy_id
  for update;

  if attachment_uploader is distinct from p_actor_id then raise exception 'ATTACHMENT_NOT_OWNER'; end if;

  if current_status = 'ready' then
    select d.version into saved_version
    from public.workspace_documents d
    where d.workspace_id = p_workspace_id;
    return query select saved_version;
    return;
  end if;
  if current_status is distinct from 'pending' then
    raise exception 'ATTACHMENT_NOT_PENDING';
  end if;

  select saved.version into saved_version
  from public.save_workspace_document(p_workspace_id, p_actor_id, p_expected_version, p_document) as saved;

  update public.task_attachments
  set status = 'ready'
  where id = p_attachment_id
    and workspace_id = p_workspace_id
    and task_legacy_id = p_task_legacy_id
    and uploaded_by = p_actor_id;
  if not found then raise exception 'ATTACHMENT_NOT_PENDING'; end if;

  return query select saved_version;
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
  user_record jsonb;
begin
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace_id and auth_user_id = p_actor_id and role = 'Admin' and is_active) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_role not in ('Admin', 'CEO', 'Manager', 'Employee') then raise exception 'INVALID_ROLE'; end if;
  select version into current_version from public.workspace_documents where workspace_id = p_workspace_id for update;
  if current_version is null then raise exception 'NOT_FOUND'; end if;
  if coalesce(p_reports_to, 0) > 0 and not exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id and wm.legacy_id = p_reports_to and wm.is_active
  ) then raise exception 'INVALID_REPORTING_LINE'; end if;
  select coalesce(max(wm.legacy_id), 0) + 1 into new_legacy_id from public.workspace_members wm where wm.workspace_id = p_workspace_id;
  insert into public.profiles (id, email, display_name)
  values (p_auth_user_id, lower(p_email), p_name)
  on conflict (id) do update set email = excluded.email, display_name = excluded.display_name, updated_at = now();
  insert into public.workspace_members (workspace_id, auth_user_id, legacy_id, display_name, email, role, department, designation, reports_to)
  values (p_workspace_id, p_auth_user_id, new_legacy_id, p_name, lower(p_email), p_role, coalesce(p_department, ''), coalesce(p_designation, ''), coalesce(p_reports_to, 0));
  user_record := jsonb_build_object('id', new_legacy_id, 'n', p_name, 'e', lower(p_email), 'r', p_role, 'd', coalesce(p_department, ''), 'g', coalesce(p_designation, ''), 'rt', coalesce(p_reports_to, 0), 'on', 1, 'cap', 40, 'notes', '[]'::jsonb, 'links', '[]'::jsonb);
  update public.workspace_documents set document = jsonb_set(document, '{users}', coalesce(document->'users', '[]'::jsonb) || jsonb_build_array(user_record), true), version = current_version + 1, updated_at = now()
  where workspace_id = p_workspace_id;
  insert into public.audit_events (workspace_id, actor_user_id, event_type, metadata)
  values (p_workspace_id, p_actor_id, 'workspace.member.invited', jsonb_build_object('member_id', new_legacy_id, 'role', p_role));
  return query select new_legacy_id, current_version + 1;
end;
$$;

revoke all on function public.create_workspace(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.save_workspace_document(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.finalize_task_attachment(uuid, uuid, bigint, jsonb, uuid, bigint) from public, anon, authenticated;
revoke all on function public.add_workspace_member(uuid, uuid, uuid, text, text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.create_workspace(uuid, text, text, text, jsonb) to service_role;
grant execute on function public.save_workspace_document(uuid, uuid, bigint, jsonb) to service_role;
grant execute on function public.finalize_task_attachment(uuid, uuid, bigint, jsonb, uuid, bigint) to service_role;
grant execute on function public.add_workspace_member(uuid, uuid, uuid, text, text, text, text, text, bigint) to service_role;

