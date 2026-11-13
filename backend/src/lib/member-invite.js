import { ApiError, throwSupabaseError } from './errors.js';
import { readWorkspace } from '../routes/workspace.js';

export async function inviteMemberToWorkspace({ admin, config, workspaceId, actorId, input, current }) {
  if (current.state.users.some((user) => user.e.toLowerCase() === input.email.toLowerCase())) {
    throw new ApiError(409, 'EMAIL_ALREADY_IN_WORKSPACE', 'That email already belongs to a workspace member.');
  }
  if (input.reportsTo && !current.state.users.some((user) => Number(user.id) === input.reportsTo && Number(user.on) !== 0 && !user.arch)) {
    throw new ApiError(422, 'INVALID_REPORTING_LINE', 'Choose an active member for Reports to.');
  }

  let authUserId;
  let inviteLink = null;
  let emailSent = false;
  let isExistingAuth = false;

  const displayName = input.displayName || input.name;

  const companyName = current?.state?.cfg?.co || 'Workspace';

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(input.email.toLowerCase(), {
    data: { full_name: displayName, invited_to_workspace: workspaceId, company_name: companyName },
    redirectTo: config.origins[0],
  });

  if (invited?.user?.id) {
    authUserId = invited.user.id;
    emailSent = true;
  } else if (inviteError?.code === 'email_exists' || inviteError?.status === 422) {
    const { data: usersData } = await admin.auth.admin.listUsers();
    const existing = usersData?.users?.find((u) => u.email?.toLowerCase() === input.email.toLowerCase());
    if (!existing) throwSupabaseError(inviteError, 'An account with that email already exists.');
    authUserId = existing.id;
    isExistingAuth = true;
  } else {
    // Email rate limit or SMTP not configured: fallback to generateLink
    const linkRes = await admin.auth.admin.generateLink({
      type: 'invite',
      email: input.email.toLowerCase(),
      options: {
        data: { full_name: displayName, invited_to_workspace: workspaceId, company_name: companyName },
        redirectTo: config.origins[0],
      },
    });
    if (linkRes.error || !linkRes.data?.user?.id) {
      throwSupabaseError(linkRes.error || inviteError, 'Could not create the member invitation.');
    }
    authUserId = linkRes.data.user.id;
    inviteLink = linkRes.data?.properties?.action_link || null;
    emailSent = false;
  }

  let addedLegacyId;
  let addedVersion;

  // Try RPC first
  const { data: added, error: addError } = await admin.rpc('add_workspace_member', {
    p_workspace_id: workspaceId,
    p_actor_id: actorId,
    p_auth_user_id: authUserId,
    p_name: displayName,
    p_email: input.email.toLowerCase(),
    p_role: input.role,
    p_department: input.department || '',
    p_designation: input.designation || '',
    p_reports_to: input.reportsTo || 0,
  });

  if (!addError && added?.[0]?.legacy_id) {
    addedLegacyId = Number(added[0].legacy_id);
    addedVersion = Number(added[0].version);
  } else {
    // Direct table insert fallback if RPC failed (e.g. ambiguous legacy_id column)
    const { data: existingMembers } = await admin.from('workspace_members')
      .select('legacy_id')
      .eq('workspace_id', workspaceId)
      .order('legacy_id', { ascending: false })
      .limit(1);

    const nextLegacyId = (Number(existingMembers?.[0]?.legacy_id) || 0) + 1;

    await admin.from('profiles').upsert({
      id: authUserId,
      email: input.email.toLowerCase(),
      display_name: displayName,
    });

    const { error: memberInsertError } = await admin.from('workspace_members').insert({
      workspace_id: workspaceId,
      auth_user_id: authUserId,
      legacy_id: nextLegacyId,
      display_name: displayName,
      email: input.email.toLowerCase(),
      role: input.role,
      department: input.department || '',
      designation: input.designation || '',
      reports_to: input.reportsTo || 0,
    });

    if (memberInsertError) {
      if (!isExistingAuth) await admin.auth.admin.deleteUser(authUserId).catch(() => {});
      throwSupabaseError(memberInsertError, 'The member could not be added. Please try again.');
    }

    await admin.from('workspace_counters').upsert({
      workspace_id: workspaceId,
      entity: 'member',
      next_id: nextLegacyId + 1,
    }).catch(() => {});

    await admin.from('audit_events').insert({
      workspace_id: workspaceId,
      actor_user_id: actorId,
      event_type: 'workspace.member.invited',
      metadata: { member_id: nextLegacyId, role: input.role },
    }).catch(() => {});

    const { data: docData } = await admin.from('workspace_documents')
      .select('version')
      .eq('workspace_id', workspaceId)
      .single();

    const nextVersion = (Number(docData?.version) || 1) + 1;
    await admin.from('workspace_documents')
      .update({ version: nextVersion, updated_at: new Date().toISOString() })
      .eq('workspace_id', workspaceId)
      .catch(() => {});

    addedLegacyId = nextLegacyId;
    addedVersion = nextVersion;
  }

  const result = await readWorkspace(admin, workspaceId);
  result.version = addedVersion || result.version;

  return {
    result,
    addedLegacyId,
    inviteLink,
    emailSent,
  };
}
