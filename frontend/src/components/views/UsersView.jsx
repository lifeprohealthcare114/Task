import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import Modal from '../ui/Modal';
import FormBuilder from '../ui/FormBuilder';
import { genPassword } from '../../utils/authUtils';

export default function UsersView() {
  const { state, mutateS, log, note, toast, openConfirm, openModal, un, remoteMode, inviteRemoteMember, resetRemoteMemberPassword, updateRemoteMember, archiveRemoteMember } = useApp();
  const S = state.S;
  const me = state.me;

  const [showAddModal, setShowAddModal] = useState(false);
  const [tempPasswordModal, setTempPasswordModal] = useState(null); // { user, pw }
  const [newUserPassword, setNewUserPassword] = useState('');
  const [deptFilter, setDeptFilter] = useState('');

  const isAdmin = state.role === 'Admin';

  const openAddUser = () => {
    if (!remoteMode) {
      try {
        setNewUserPassword(genPassword());
      } catch {
        setNewUserPassword('');
        toast('Secure password generation is unavailable here. Enter a strong temporary password.');
      }
    }
    setShowAddModal(true);
  };

  const users = (S.users || []).filter(u => !u.arch);
  const filteredUsers = users.filter((u) => !deptFilter || u.d === deptFilter);

  // Update a user property
  const uu = (id, k, v, confirmed = false) => {
    if (state.role !== 'Admin') return;
    const u = S.users.find(x => x.id === id);
    if (!u) return;

    const adm = S.users.filter(x => x.r === 'Admin' && x.on && !x.arch);

    if (k === 'rt') {
      const r = Number(v);
      if (r === id) return;
      let c = r;
      let n = 0;
      while (c && n++ < 50) {
        if (c === id) {
          toast('That would create a loop in the reporting line');
          return;
        }
        c = (S.users.find(x => x.id === c) || {}).rt;
      }
    }

    if (id === me.id && (k === 'r' || k === 'on')) {
      toast('You cannot change your own role or active status');
      return;
    }

    if (u.r === 'Admin' && adm.length < 2 && ((k === 'r' && v !== 'Admin') || (k === 'on' && !v))) {
      toast('Keep at least one active admin');
      return;
    }

    if (k === 'r') {
      const managing = S.projects.filter(p => p.pm === id).length;
      if (managing && v !== 'Manager' && v !== 'Admin') {
        toast(`${u.n} manages ${managing} project(s). Change the project manager first.`);
        return;
      }
    }

    const oldVal = u[k];
    const newVal = k === 'rt' ? Number(v) : v;

    if (k === 'on' && !Number(newVal) && !confirmed) {
      const openTasks = S.tasks.filter((task) => task.a === id && task.s !== 'Done').length;
      const activeProjects = S.projects.filter((project) =>
        project.s !== 'Completed' && (project.pm === id || (project.team || []).includes(id))
      ).length;
      if (openTasks || activeProjects) {
        openConfirm(
          `Deactivate ${u.n}? ${openTasks} open task(s) and ${activeProjects} active project(s) will stay assigned to them. Reassign those records from Tasks and Projects first if needed.`,
          () => uu(id, k, v, true)
        );
        return;
      }
    }

    if (remoteMode) {
      const apiFields = { r: 'role', d: 'department', g: 'designation', rt: 'reportsTo', on: 'active' };
      const apiValue = k === 'on' ? Boolean(Number(newVal)) : newVal;
      updateRemoteMember(id, { [apiFields[k]]: apiValue })
        .then(() => {
          const fieldLabel = { r: 'role', d: 'department', g: 'designation', on: 'active status', rt: 'reports-to' }[k] || k;
          const beforeTxt = k === 'rt' ? (oldVal ? un(oldVal) : 'Nobody') : String(oldVal);
          const afterTxt = k === 'rt' ? (Number(v) ? un(Number(v)) : 'Nobody') : String(v);
          log(`Changed ${fieldLabel} of ${u.n}`, null, beforeTxt, afterTxt);
          toast('User updated');
        })
        .catch((error) => toast(`Could not update user: ${error.message}`));
      return;
    }

    mutateS(curr => {
      const nextUsers = curr.users.map(user => {
        if (user.id !== id) return user;
        return { ...user, [k]: newVal };
      });

      const nextDh = { ...curr.cfg.dh };
      if ((k === 'd' && oldVal !== newVal) || (k === 'on' && !newVal) || (k === 'r' && newVal !== 'Manager' && newVal !== 'Admin')) {
        Object.keys(nextDh).forEach(dept => {
          if (nextDh[dept] === id && (k !== 'd' || dept === oldVal)) {
            nextDh[dept] = 0;
          }
        });
      }

      return {
        ...curr,
        users: nextUsers,
        cfg: { ...curr.cfg, dh: nextDh },
      };
    });

    const fieldLabel = {
      r: 'role',
      d: 'department',
      g: 'designation',
      on: 'active status',
      rt: 'reports-to',
    }[k] || k;

    const beforeTxt = k === 'rt' ? (oldVal ? un(oldVal) : 'Nobody') : String(oldVal);
    const afterTxt = k === 'rt' ? (Number(v) ? un(Number(v)) : 'Nobody') : String(v);

    log(`Changed ${fieldLabel} of ${u.n}`, null, beforeTxt, afterTxt);
    toast('User updated');
  };

  // Reset password
  const setPw = (id) => {
    if (state.role !== 'Admin') return;
    const u = S.users.find(x => x.id === id);
    if (!u) return;

    if (remoteMode) {
      resetRemoteMemberPassword(id)
        .then((result) => toast(result.message || `Password reset email sent to ${u.e}.`))
        .catch((error) => toast(`Could not send reset email: ${error.message}`));
      return;
    }

    let pw;
    try {
      pw = genPassword();
    } catch {
      toast('Secure password generation is unavailable in this browser context');
      return;
    }
    mutateS(curr => ({
      ...curr,
      users: curr.users.map(user =>
        user.id === id ? { ...user, pw, must: 1, lock: 0, fails: 0 } : user
      ),
    }));

    log(`Reset the password of ${u.n}`);
    setTempPasswordModal({ user: u, pw });
  };

  // Unlock user account
  const unlock = (id) => {
    if (state.role !== 'Admin') return;
    const u = S.users.find(x => x.id === id);
    if (!u) return;

    mutateS(curr => ({
      ...curr,
      users: curr.users.map(user =>
        user.id === id ? { ...user, lock: 0, fails: 0 } : user
      ),
    }));

    log(`Unlocked the account of ${u.n}`);
    toast('Account unlocked');
  };

  // Archive user
  const archU = (id) => {
    if (state.role !== 'Admin') return;
    const u = S.users.find(x => x.id === id);
    if (!u) return;

    const adm = S.users.filter(x => x.r === 'Admin' && x.on && !x.arch);
    if (u.r === 'Admin' && adm.length < 2) {
      toast('Keep at least one active admin');
      return;
    }

    const openTasks = S.tasks.filter(t => t.a === id && t.s !== 'Done').length;
    const runningProjects = S.projects.filter(p => p.pm === id && p.s !== 'Completed').length;

    let warningMsg = `Archive ${u.n}? They can no longer sign in. Their history and reports stay.`;
    if (openTasks) warningMsg += ` ${openTasks} open task(s) stay assigned to them until you reassign.`;
    if (runningProjects) warningMsg += ` They manage ${runningProjects} running project(s).`;

    openConfirm(warningMsg, () => {
      if (remoteMode) {
        archiveRemoteMember(id)
          .then(() => {
            log(`Archived user ${u.n}`);
            toast('User archived');
          })
          .catch((error) => toast(`Could not archive user: ${error.message}`));
        return;
      }
      mutateS(curr => {
        const nextDh = { ...curr.cfg.dh };
        Object.keys(nextDh).forEach(d => {
          if (nextDh[d] === id) nextDh[d] = 0;
        });
        return {
          ...curr,
          users: curr.users.map(user =>
            user.id === id ? { ...user, arch: 1, on: 0 } : user
          ),
          cfg: { ...curr.cfg, dh: nextDh },
        };
      });
      log(`Archived user ${u.n}`);
      toast('User archived');
    });
  };

  // Add User submit
  const handleAddUserSubmit = async (vals) => {
    const email = (vals.e || '').trim().toLowerCase();

    if (remoteMode) {
      if (S.users.some(u => u.e?.toLowerCase() === email)) {
        toast('That email already has an account in this workspace');
        return false;
      }
      try {
        const result = await inviteRemoteMember({
          name: (vals.n || '').trim(),
          email,
          role: vals.r || 'Employee',
          designation: vals.g || '',
          department: vals.d || '',
          reportsTo: Number(vals.rt) || 0,
        });
        log(`Invited user ${vals.n} (${vals.r || 'Employee'})`);
        setShowAddModal(false);
        if (result?.inviteLink && !result?.emailSent) {
          toast('Member added! Email service is rate-limited, so share their invite link below.');
          openModal('Member Invitation Link', (
            <div>
              <p><b>{vals.n}</b> was added as {vals.r || 'Employee'}.</p>
              <p><small>Because Supabase email sending is rate-limited on the free tier, copy and share this link directly with them to sign in:</small></p>
              <div className="rw" style={{ marginTop: '12px' }}>
                <input readOnly value={result.inviteLink} style={{ flex: 1, padding: '8px', fontSize: '13px' }} onFocus={(e) => e.target.select()} />
                <button type="button" className="bt" onClick={() => {
                  navigator.clipboard.writeText(result.inviteLink);
                  toast('Invite link copied to clipboard!');
                }}>Copy link</button>
              </div>
            </div>
          ));
        } else {
          toast(`Invitation sent to ${email}`);
        }
      } catch (error) {
        toast(`Could not invite user: ${error.message}`);
      }
      return;
    }

    const pw = vals.pw || '';

    if (pw.length < 6) {
      toast('Use at least 6 characters');
      return false;
    }

    if (S.users.some(u => u.e === email)) {
      toast('That email already has an account');
      return false;
    }

    const newId = Date.now();
    const newUser = {
      id: newId,
      n: vals.n,
      e: email,
      pw,
      r: vals.r || 'Employee',
      g: vals.g || (S.cfg.des && S.cfg.des[0]) || '',
      d: vals.d || (S.cfg.dep && S.cfg.dep[0]) || '',
      rt: Number(vals.rt) || 0,
      on: 1,
      cap: 40,
      must: 1,
    };

    mutateS(curr => ({
      ...curr,
      users: [...curr.users, newUser],
    }));

    log(`Added user ${vals.n} (${newUser.r})`);
    note(`User added: ${vals.n}`);
    toast(`Added user: ${vals.n}`);
    setShowAddModal(false);
  };

  const addUserFields = [
    { label: 'Full name', name: 'n', type: 'text', required: true },
    { label: 'Work email (used to sign in)', name: 'e', type: 'email', required: true },
    ...(!remoteMode ? [{ label: 'Temporary password (demo only)', name: 'pw', type: 'text', defaultVal: newUserPassword, required: true }] : []),
    {
      label: 'Role',
      name: 'r',
      type: 'select',
      options: ['Employee', 'Manager', 'Admin', 'CEO'].map(r => ({ value: r, label: r })),
    },
    {
      label: 'Designation',
      name: 'g',
      type: 'select',
      options: (S.cfg.des || []).map(g => ({ value: g, label: g })),
    },
    {
      label: 'Department',
      name: 'd',
      type: 'select',
      options: (S.cfg.dep || []).map(d => ({ value: d, label: d })),
    },
    {
      label: 'Reports to',
      name: 'rt',
      type: 'select',
      options: [
        { value: '', label: 'Nobody' },
        ...users.map(x => ({ value: x.id, label: x.n })),
      ],
    },
  ];

  return (
    <>
      <div className="rw sp wr" style={{ gap: '10px' }}>
        <span className="rw wr">
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
            <option value="">All departments</option>
            {(S.cfg.dep || []).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <small>
            {filteredUsers.length} members shown {isAdmin && (remoteMode ? '· invitations and password resets are sent by email' : '· demo credentials stay in browser')}
          </small>
        </span>
        {isAdmin && (
          <button type="button" className="bt" onClick={openAddUser}>
            Add user
          </button>
        )}
      </div>

      <div className="cd mt" style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              {isAdmin && <th>Account</th>}
              <th>Role</th>
              <th>Designation</th>
              <th>Department</th>
              <th>Reports to</th>
              <th>Projects</th>
              <th>Status</th>
              {isAdmin && <th></th>}
            </tr>
          </thead>
          <tbody>
            {filteredUsers.map(u => (
              <tr key={u.id}>
                <td><b>{u.n}</b></td>
                <td>{u.e}</td>
                {isAdmin && (
                  <td>
                    <button
                      className="bt s"
                      style={{ padding: '3px 10px' }}
                      onClick={() => setPw(u.id)}
                    >
                      {remoteMode ? 'Send reset email' : 'Reset password'}
                    </button>
                    {!remoteMode && u.lock > Date.now() && (
                      <>
                        {' '}
                        <button
                          className="bt d"
                          style={{ padding: '3px 10px' }}
                          onClick={() => unlock(u.id)}
                        >
                          Unlock
                        </button>
                      </>
                    )}
                    {u.must ? (
                      <>
                        {' '}
                        <span className="p o">Temp</span>
                      </>
                    ) : null}
                  </td>
                )}
                <td>
                  {isAdmin ? (
                    <select
                      value={u.r}
                      onChange={e => uu(u.id, 'r', e.target.value)}
                    >
                      {['Admin', 'Manager', 'Employee', 'CEO'].map(r => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="p b">{u.r}</span>
                  )}
                </td>
                <td>
                  {isAdmin ? (
                    <select
                      value={u.g}
                      onChange={e => uu(u.id, 'g', e.target.value)}
                    >
                      {(S.cfg.des || []).map(g => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  ) : (
                    u.g || '—'
                  )}
                </td>
                <td>
                  {isAdmin ? (
                    <select
                      value={u.d}
                      onChange={e => uu(u.id, 'd', e.target.value)}
                    >
                      {(S.cfg.dep || []).map(d => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  ) : (
                    u.d || '—'
                  )}
                </td>
                <td>
                  {isAdmin ? (
                    <select
                      value={u.rt || ''}
                      onChange={e => uu(u.id, 'rt', e.target.value)}
                    >
                      <option value="">Nobody</option>
                      {users
                        .filter(x => x.id !== u.id)
                        .map(x => (
                          <option key={x.id} value={x.id}>
                            {x.n}
                          </option>
                        ))}
                    </select>
                  ) : (
                    un(u.rt) || 'Nobody'
                  )}
                </td>
                <td>
                  {
                    (S.projects || []).filter(
                      p => (p.team || []).includes(u.id) || p.pm === u.id
                    ).length
                  }
                </td>
                <td>
                  {isAdmin ? (
                    <input
                      type="checkbox"
                      aria-label={`Toggle active for ${u.n}`}
                      checked={!!u.on}
                      onChange={e => uu(u.id, 'on', e.target.checked ? 1 : 0)}
                    />
                  ) : (
                    u.on ? <span className="p g">Active</span> : <span className="p r">Inactive</span>
                  )}
                </td>
                {isAdmin && (
                  <td>
                    {u.id !== me.id ? (
                      <button
                        className="bt s"
                        style={{ padding: '3px 10px' }}
                        onClick={() => archU(u.id)}
                      >
                        Archive
                      </button>
                    ) : null}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAddModal && (
        <Modal title="Add user" onClose={() => setShowAddModal(false)}>
          <small>{remoteMode ? 'We will email an invitation link. The user creates a password when they accept.' : 'Demo workspace only. Real accounts require a server invitation.'}</small>
          <FormBuilder
            fields={addUserFields}
            submitLabel="Create user"
            onSubmit={handleAddUserSubmit}
          />
        </Modal>
      )}

      {tempPasswordModal && (
        <Modal
          title={`Temporary password for ${tempPasswordModal.user.n}`}
          onClose={() => setTempPasswordModal(null)}
        >
          <p>
            Give this to {tempPasswordModal.user.n} now:{' '}
            <code style={{ fontSize: '16px' }}>{tempPasswordModal.pw}</code>
          </p>
          <small>
            It is shown only once. {tempPasswordModal.user.n} must choose a new password at the next
            sign-in.
          </small>
        </Modal>
      )}
    </>
  );
}
