import React from 'react';
import { useApp } from '../../hooks/useApp';
import { NAV, DEFAULT_ROLE_PERMISSIONS } from '../../utils/uiUtils';

const pgName = (k) => (NAV.find(n => n[0] === k) || [0, k])[1];

export default function RolesView() {
  const { state, mutateS, log, un, remoteMode, updateRemoteRole, toast } = useApp();
  const S = state.S;
  const role = state.role;

  const getRolePerm = (r) => S.perm?.[r] || DEFAULT_ROLE_PERMISSIONS[r] || { pg: [], cp: [] };

  const pgs = NAV.filter(n => n[3] !== 'A' && n[0] !== 'overview' && n[0] !== 'prefs');
  const cps = [
    ['newproj', 'Create projects'],
    ['assign', 'Assign tasks to other people'],
    ['export', 'Download reports and exports'],
    ['approve', 'Approve extension requests'],
  ];
  const R = ['CEO', 'Manager', 'Employee'];

  const setPerm = async (r, kind, k, on) => {
    if (role !== 'Admin') return;
    const currentRolePerm = getRolePerm(r);
    const a = currentRolePerm[kind] || [];
    const had = a.includes(k);
    if ((on && had) || (!on && !had)) return;

    const nextArray = on ? [...a, k] : a.filter((item) => item !== k);
    const nextPermission = {
      ...currentRolePerm,
      [kind]: nextArray,
    };

    // Optimistic UI update immediately
    mutateS((curr) => {
      const prevPerm = curr.perm || {};
      const prevRole = prevPerm[r] || DEFAULT_ROLE_PERMISSIONS[r] || { pg: [], cp: [] };
      return {
        ...curr,
        perm: {
          ...prevPerm,
          [r]: {
            ...prevRole,
            [kind]: nextArray,
          },
        },
      };
    });

    log(
      (kind === 'pg' ? 'Page ' : 'Right ') + k + ' for ' + r,
      null,
      had ? 'Allowed' : 'Not allowed',
      on ? 'Allowed' : 'Not allowed'
    );

    if (remoteMode) {
      try {
        await updateRemoteRole(r, nextPermission);
      } catch (error) {
        // Rollback on failure
        mutateS((curr) => {
          const prevPerm = curr.perm || {};
          return {
            ...curr,
            perm: {
              ...prevPerm,
              [r]: currentRolePerm,
            },
          };
        });
        toast(`Could not save role permissions: ${error.message}`);
      }
    }
  };

  const decAcc = (id, ok) => {
    if (role !== 'Admin') return;
    const x = (S.req || []).find(y => y.id === id);
    if (!x) return;
    const u = (S.users || []).find(y => y.id === x.u);

    mutateS(curr => {
      const nextReq = (curr.req || []).map(r =>
        r.id === id ? { ...r, st: ok ? 'approved' : 'declined' } : r
      );
      const nextUsers = (curr.users || []).map(user => {
        if (user.id !== x.u) return user;
        return ok ? { ...user, ex: [...(user.ex || []), x.k] } : user;
      });
      const notifItem = {
        m: 'Your request for ' + pgName(x.k) + ' was ' + (ok ? 'approved' : 'declined'),
        r: 0,
        to: u ? u.id : x.u,
      };
      return {
        ...curr,
        req: nextReq,
        users: nextUsers,
        notif: [notifItem, ...(curr.notif || [])],
      };
    });

    log(
      'Access to ' + pgName(x.k) + ' for ' + (u ? u.n : 'user'),
      null,
      'No access',
      ok ? 'Allowed' : 'Declined'
    );
  };

  const rmEx = (id, k) => {
    if (role !== 'Admin') return;
    const u = S.users.find(x => x.id === id);
    if (!u) return;

    mutateS(curr => ({
      ...curr,
      users: curr.users.map(user =>
        user.id === id
          ? { ...user, ex: (user.ex || []).filter(x => x !== k) }
          : user
      ),
    }));

    log('Access to ' + pgName(k) + ' for ' + u.n, null, 'Allowed', 'Removed');
  };

  const pendingReqs = (S.req || []).filter(x => x.st === 'pending');
  const exUsers = (S.users || []).filter(u => (u.ex || []).length);

  return (
    <>
      <small>
        Admin always has every right. Overview and Settings are open to everyone. People can ask for a
        page their role does not include, and you decide here or on Overview.
      </small>

      {pendingReqs.length > 0 && (
        <div className="cd mt">
          <b>Access requests</b>
          {pendingReqs.map(x => (
            <p key={x.id} className="rw sp wr" style={{ margin: '10px 0 0' }}>
              <span>
                {un(x.u)} asks for {pgName(x.k)}
                <br />
                <small>{x.t}</small>
              </span>
              <span>
                <button
                  className="bt"
                  style={{ padding: '5px 12px' }}
                  onClick={() => decAcc(x.id, 1)}
                >
                  Give access
                </button>{' '}
                <button
                  className="bt d"
                  style={{ padding: '5px 12px' }}
                  onClick={() => decAcc(x.id, 0)}
                >
                  Decline
                </button>
              </span>
            </p>
          ))}
        </div>
      )}

      <div className="cd mt">
        <b>Pages each role can open</b>
        <table>
          <thead>
            <tr>
              <th>Page</th>
              <th>CEO</th>
              <th>Manager</th>
              <th>Employee</th>
            </tr>
          </thead>
          <tbody>
            {pgs.map(n => (
              <tr key={n[0]}>
                <td>{n[1]}</td>
                {R.map(r => {
                  const checked = (getRolePerm(r).pg || []).includes(n[0]);
                  return (
                    <td key={r} style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        aria-label={`${r}: ${n[0]}`}
                        checked={checked}
                        onChange={e => setPerm(r, 'pg', n[0], e.target.checked)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="cd mt">
        <b>What each role can do</b>
        <table>
          <thead>
            <tr>
              <th>Right</th>
              <th>CEO</th>
              <th>Manager</th>
              <th>Employee</th>
            </tr>
          </thead>
          <tbody>
            {cps.map(c => (
              <tr key={c[0]}>
                <td>{c[1]}</td>
                {R.map(r => {
                  const checked = (getRolePerm(r).cp || []).includes(c[0]);
                  return (
                    <td key={r} style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        aria-label={`${r}: ${c[0]}`}
                        checked={checked}
                        onChange={e => setPerm(r, 'cp', c[0], e.target.checked)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <small>The CEO view stays read-only for editing, whatever is ticked here.</small>
      </div>

      <div className="cd mt">
        <b>Access given to individual people</b>
        {exUsers.length > 0 ? (
          exUsers.map(u => (
            <p key={u.id} className="rw sp" style={{ margin: '8px 0 0' }}>
              <span>
                {u.n}: {(u.ex || []).map(pgName).join(', ')}
              </span>
              <span>
                {(u.ex || []).map(k => (
                  <button
                    key={k}
                    className="bt s"
                    style={{ padding: '3px 10px', marginRight: '4px' }}
                    onClick={() => rmEx(u.id, k)}
                  >
                    Remove {pgName(k)}
                  </button>
                ))}
              </span>
            </p>
          ))
        ) : (
          <small>Nobody has extra access yet.</small>
        )}
      </div>
    </>
  );
}
