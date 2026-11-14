import React from 'react';
import { useApp } from '../../hooks/useApp';

export default function ArchiveView() {
  const { state, mutateS, log, toast, openConfirm, remoteMode, restoreRemoteProject, restoreRemoteTask, updateRemoteMember } = useApp();
  const S = state.S;
  const role = state.role;
  const A = S.arc || { p: [], t: [] };

  const restore = async (k, id) => {
    if (k === 'p') {
      const p = A.p.find(x => x.id === id);
      if (!p) return;
      if (remoteMode) {
        try {
          await restoreRemoteProject(id);
          log(`Restored project ${p.n}`);
          toast('Restored');
        } catch (error) {
          toast(`Could not restore project: ${error.message}`);
        }
        return;
      }
      mutateS(curr => {
        const nextArcP = curr.arc.p.filter(x => x.id !== id);
        const tasksToRestore = curr.arc.t.filter(t => t.pr === id);
        const nextArcT = curr.arc.t.filter(t => t.pr !== id);

        return {
          ...curr,
          projects: [...curr.projects, p],
          tasks: [...curr.tasks, ...tasksToRestore],
          arc: {
            ...curr.arc,
            p: nextArcP,
            t: nextArcT,
          },
        };
      });
      log(`Restored project ${p.n}`);
      toast('Restored');
    } else if (k === 't') {
      const t = A.t.find(x => x.id === id);
      if (!t) return;
      if (A.p.some(p => p.id === t.pr)) {
        toast('Restore its project first');
        return;
      }
      if (remoteMode) {
        try {
          await restoreRemoteTask(id);
          log(`Restored task ${t.t}`);
          toast('Restored');
        } catch (error) {
          toast(`Could not restore task: ${error.message}`);
        }
        return;
      }
      mutateS(curr => ({
        ...curr,
        tasks: [...curr.tasks, t],
        arc: {
          ...curr.arc,
          t: curr.arc.t.filter(x => x.id !== id),
        },
      }));
      log(`Restored task ${t.t}`);
      toast('Restored');
    } else {
      const u = S.users.find(x => x.id === id);
      if (!u) return;
      if (remoteMode) {
        try {
          await updateRemoteMember(id, { active: true });
          log(`Restored user ${u.n}`);
          toast('Restored');
        } catch (error) {
          toast(`Could not restore user: ${error.message}`);
        }
        return;
      }
      mutateS(curr => ({
        ...curr,
        users: curr.users.map(user =>
          user.id === id ? { ...user, arch: 0, on: 1 } : user
        ),
      }));
      log(`Restored user ${u.n}`);
      toast('Restored');
    }
  };

  const purge = (k, id) => {
    if (role !== 'Admin') return;
    const x = (k === 'p' ? A.p : A.t).find(y => y.id === id);
    if (!x) return;
    const itemName = x.n || x.t;

    openConfirm(`Delete ${itemName} for good? This cannot be undone.`, () => {
      mutateS(curr => {
        if (k === 'p') {
          return {
            ...curr,
            arc: {
              ...curr.arc,
              p: curr.arc.p.filter(p => p.id !== id),
              t: curr.arc.t.filter(t => t.pr !== id),
            },
          };
        } else {
          return {
            ...curr,
            arc: {
              ...curr.arc,
              t: curr.arc.t.filter(t => t.id !== id),
            },
          };
        }
      });
      log(`Deleted for good: ${itemName}`);
      toast('Deleted');
    });
  };

  const archivedUsers = (S.users || []).filter(u => u.arch);

  return (
    <>
      <small>
        Archived items are hidden everywhere else. Restore them here. Deleting for good cannot be
        undone. People are never deleted, so their history and reports stay.
      </small>

      <div className="cd mt">
        <b>Projects</b>
        <table>
          <tbody>
            {A.p.length > 0 ? (
              A.p.map(p => (
                <tr key={p.id}>
                  <td>{p.n}</td>
                  <td>{p.s}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="bt s"
                      style={{ marginRight: '6px' }}
                      onClick={() => restore('p', p.id)}
                    >
                      Restore
                    </button>
                    <button className="bt d" onClick={() => purge('p', p.id)}>
                      Delete forever
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', color: 'var(--mu)', padding: '24px 8px' }}>
                  No archived projects
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="cd mt">
        <b>Tasks</b>
        <table>
          <tbody>
            {A.t.length > 0 ? (
              A.t.map(t => {
                const prj =
                  (S.projects || []).concat(A.p).find(p => p.id === t.pr) || {};
                return (
                  <tr key={t.id}>
                    <td>{t.t}</td>
                    <td>{prj.n || '-'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="bt s"
                        style={{ marginRight: '6px' }}
                        onClick={() => restore('t', t.id)}
                      >
                        Restore
                      </button>
                      <button className="bt d" onClick={() => purge('t', t.id)}>
                        Delete forever
                      </button>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', color: 'var(--mu)', padding: '24px 8px' }}>
                  No archived tasks
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="cd mt">
        <b>People</b>
        <table>
          <tbody>
            {archivedUsers.length > 0 ? (
              archivedUsers.map(u => (
                <tr key={u.id}>
                  <td>{u.n}</td>
                  <td>{u.r}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="bt s" onClick={() => restore('u', u.id)}>
                      Restore
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', color: 'var(--mu)', padding: '24px 8px' }}>
                  No deactivated or archived members
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
