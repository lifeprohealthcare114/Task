import React from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import EmptyState from '../ui/EmptyState';
import BarChart from '../ui/BarChart';
import Pill from '../ui/Pill';
import { TS, COL, hl } from '../../utils/uiUtils';
import { fd, dif, eff, late, TD } from '../../utils/dateUtils';

export default function DeptView() {
  const { S, role, mydeps, un, ld, Fl, dispatch } = useApp();
  const { openProj } = useWorkspaceModals();

  const departments = S.cfg?.dep || [];
  const allowedDepts =
    role === 'Admin' || role === 'CEO'
      ? departments
      : departments.filter((d) => mydeps().includes(d));

  const selectedDept = allowedDepts.includes(Fl.dd) ? Fl.dd : allowedDepts[0];

  if (!selectedDept) {
    return <EmptyState title="No department yet" message="Add departments in Settings." />;
  }

  const deptUsers = (S.users || []).filter((u) => u.d === selectedDept && !u.arch);
  const deptUserIds = deptUsers.map((u) => u.id);

  const deptTasks = (S.tasks || []).filter((t) => deptUserIds.includes(t.a));
  const openTasks = deptTasks.filter((t) => t.s !== 'Done');
  const overdueTasks = openTasks.filter(late);

  const deptProjects = (S.projects || []).filter(
    (p) => deptUserIds.includes(p.pm) || (p.team || []).some((i) => deptUserIds.includes(i))
  );

  const doneTasks = deptTasks.filter((t) => t.s === 'Done');
  const onTimeDoneTasks = doneTasks.filter((t) => t.done <= eff(t));
  const onTimeRate = doneTasks.length
    ? `${Math.round((onTimeDoneTasks.length / doneTasks.length) * 100)}%`
    : 'no completed tasks yet';

  const deptHeadId = S.cfg.dh ? S.cfg.dh[selectedDept] : 0;

  return (
    <div>
      {/* Top selector & Head info */}
      <div className="rw sp wr">
        <select
          value={selectedDept}
          onChange={(e) => dispatch({ type: 'SET_FILTERS', payload: { dd: e.target.value } })}
        >
          {allowedDepts.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <small>Head: {deptHeadId ? un(deptHeadId) : 'not set'}</small>
      </div>

      {/* 4 KPIs */}
      <div className="g4 mt">
        <div className="cd">
          <small>People</small>
          <h2>{deptUsers.length}</h2>
        </div>
        <div className="cd">
          <small>Projects involved</small>
          <h2>{deptProjects.length}</h2>
        </div>
        <div className="cd">
          <small>Open tasks</small>
          <h2>{openTasks.length}</h2>
        </div>
        <div className="cd">
          <small>Overdue</small>
          <h2>{overdueTasks.length}</h2>
        </div>
      </div>

      <div className="g2 mt">
        {/* Workload */}
        <div className="cd">
          <b>Workload</b>
          {deptUsers.map((u) => {
            const workload = ld(u);
            const barColor =
              workload > 100
                ? 'var(--er)'
                : workload > 80
                ? 'var(--wr)'
                : 'var(--ok)';

            return (
              <React.Fragment key={u.id}>
                <p className="rw sp" style={{ margin: '10px 0 0' }}>
                  <span>
                    {u.n} <small>{u.g || ''}</small>
                  </span>
                  <small>{workload}% booked</small>
                </p>
                <BarChart percent={Math.min(workload, 100)} color={barColor} />
              </React.Fragment>
            );
          })}
        </div>

        {/* Tasks by status */}
        <div className="cd">
          <b>Tasks by status</b>
          {TS.map((status, i) => {
            const count = deptTasks.filter((t) => t.s === status).length;
            const pct = deptTasks.length ? (count / deptTasks.length) * 100 : 0;

            return (
              <React.Fragment key={status}>
                <p className="rw sp" style={{ margin: '10px 0 0' }}>
                  <span>{status}</span>
                  <small>{count}</small>
                </p>
                <BarChart percent={pct} color={COL[i]} />
              </React.Fragment>
            );
          })}
          <p style={{ marginTop: '12px' }}>
            <small>On-time rate: {onTimeRate}</small>
          </p>
        </div>
      </div>

      {/* Projects table */}
      <div className="cd mt">
        <b>Projects</b>
        <table>
          <thead>
            <tr>
              <th>Project</th>
              <th>Manager</th>
              <th>Progress</th>
              <th>Deadline</th>
              <th>Health</th>
            </tr>
          </thead>
          <tbody>
            {deptProjects.length ? (
              deptProjects.map((p) => {
                const h = hl(p);
                const effDate = eff(p);
                const isItemLate = late(p);
                const isExtended = p.ext && p.ext.length > 0;

                return (
                  <tr
                    key={p.id}
                  >
                    <td><button type="button" className="table-link" onClick={() => openProj(p.id)}>{p.n}</button></td>
                    <td>{un(p.pm)}</td>
                    <td>{p.p}%</td>
                    <td>
                      {isExtended ? (
                        <>
                          <s className="ex">{fd(p.due)}</s> {fd(effDate)}{' '}
                          <span className="p y">⇢ Extended +{dif(effDate, p.due)}d</span>
                        </>
                      ) : (
                        fd(p.due)
                      )}
                      {isItemLate && <span className="p r"> ⚠ Overdue {dif(TD, effDate)}d</span>}
                    </td>
                    <td>
                      <Pill color={h[0]} label={h[1]} />
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={5}>No projects involve this department</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
