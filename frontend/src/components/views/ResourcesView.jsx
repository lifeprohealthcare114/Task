import React from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import BarChart from '../ui/BarChart';

export default function ResourcesView() {
  const { S, vu, vp, un, can, ld, mutateS, log } = useApp();
  const { openProj } = useWorkspaceModals();

  const activeUsers = S.users.filter((u) => u.on && vu(u));
  const projects = vp();

  const handleCapacityChange = (userId, newCap) => {
    if (!can()) return;
    const u = S.users.find((x) => x.id === userId);
    if (!u) return;
    const n = Math.min(60, Math.max(10, Math.round(+newCap) || 40));
    if (n !== u.cap) {
      log(`Weekly capacity of ${u.n}`, null, `${u.cap} h`, `${n} h`);
      mutateS((curr) => ({
        ...curr,
        users: curr.users.map((x) => (x.id === userId ? { ...x, cap: n } : x)),
      }));
    }
  };

  return (
    <div>
      {/* Team capacity table */}
      <div className="cd">
        <b>Team capacity</b>
        <table>
          <thead>
            <tr>
              <th>Member</th>
              <th>Department</th>
              <th>Open tasks</th>
              <th>Workload</th>
              <th>Capacity (h/week)</th>
            </tr>
          </thead>
          <tbody>
            {activeUsers.map((u) => {
              const openTaskCount = S.tasks.filter((t) => t.a === u.id && t.s !== 'Done').length;
              const workload = ld(u);
              const barColor =
                workload > 100
                  ? 'var(--er)'
                  : workload > 80
                  ? 'var(--wr)'
                  : 'var(--ok)';

              return (
                <tr key={u.id}>
                  <td>
                    {u.n}
                    <br />
                    <small>{u.g || ''}</small>
                  </td>
                  <td>{u.d}</td>
                  <td>{openTaskCount}</td>
                  <td style={{ minWidth: '140px' }}>
                    <BarChart percent={Math.min(workload, 100)} color={barColor} />
                    <small>{workload}% booked</small>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="10"
                      max="60"
                      disabled={!can()}
                      defaultValue={u.cap}
                      style={{ width: '80px' }}
                      onBlur={(e) => handleCapacityChange(u.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleCapacityChange(u.id, e.target.value);
                          e.target.blur();
                        }
                      }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <small>
          Members above 80% are close to overloaded. Move work from the Tasks board.
        </small>
      </div>

      {/* Project-wise team table */}
      <div className="cd mt">
        <b>Project-wise team</b>
        <table>
          <thead>
            <tr>
              <th>Project</th>
              <th>Manager</th>
              <th>People working</th>
              <th>Members and their tasks on the project</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr
                key={p.id}
              >
                <td><button type="button" className="table-link" onClick={() => openProj(p.id)}>{p.n}</button></td>
                <td>{un(p.pm)}</td>
                <td>{p.team.length}</td>
                <td>
                  {p.team.length ? (
                    p.team.map((uid) => {
                      const userTaskCount = S.tasks.filter(
                        (t) => t.pr === p.id && t.a === uid
                      ).length;
                      return (
                        <span key={uid} className="p b" style={{ marginRight: '4px' }}>
                          {un(uid)} · {userTaskCount}
                        </span>
                      );
                    })
                  ) : (
                    <small>No one assigned</small>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
