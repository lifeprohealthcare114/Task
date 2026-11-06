import React from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import BarChart from '../ui/BarChart';
import { TS, COL } from '../../utils/uiUtils';
import { fd, dif, eff, late, TD } from '../../utils/dateUtils';

export default function AnalyticsView() {
  const { vp, vt, un } = useApp();
  const { openProj, openTask } = useWorkspaceModals();

  const T = vt();
  const P = vp();

  const doneCount = T.filter((t) => t.s === 'Done').length;
  const overdueCount = T.filter(late).length + P.filter(late).length;
  const extendedCount = [...P, ...T].filter((x) => x.ext && x.ext.length > 0).length;
  const openProjectsCount = P.filter((p) => p.s !== 'Completed').length;
  const completionRate = T.length ? Math.round((doneCount / T.length) * 100) : 0;

  // Weekly completed tasks over last 7 weeks
  const weeklyCounts = Array.from({ length: 7 }, (_, i) =>
    T.filter(
      (t) =>
        t.s === 'Done' &&
        t.done &&
        dif(TD, t.done) >= (6 - i) * 7 &&
        dif(TD, t.done) < (7 - i) * 7
    ).length
  );
  const maxWeekly = Math.max(1, ...weeklyCounts);

  const polylinePoints = weeklyCounts
    .map((v, i) => `${20 + i * 40},${100 - (v / maxWeekly) * 80}`)
    .join(' ');

  // Deadline tracker rows: Overdue or extended items
  const trackerItems = [
    ...P.map((p) => ({
      kind: 'Project',
      id: p.id,
      name: p.n,
      owner: un(p.pm),
      item: p,
    })),
    ...T.map((t) => ({
      kind: 'Task',
      id: t.id,
      name: t.t,
      owner: un(t.a),
      item: t,
    })),
  ].filter((r) => late(r.item) || (r.item.ext && r.item.ext.length > 0));

  return (
    <div>
      {/* 4 KPI cards */}
      <div className="g4">
        <div className="cd">
          <small>Completion rate</small>
          <h2>{completionRate}%</h2>
        </div>
        <div className="cd">
          <small>Overdue items</small>
          <h2>{overdueCount}</h2>
        </div>
        <div className="cd">
          <small>Extended deadlines</small>
          <h2>{extendedCount}</h2>
        </div>
        <div className="cd">
          <small>Open projects</small>
          <h2>{openProjectsCount}</h2>
        </div>
      </div>

      <div className="g2 mt">
        {/* Tasks by project */}
        <div className="cd">
          <b>Tasks by project</b>
          {P.map((p) => {
            const projectTasks = T.filter((x) => x.pr === p.id);
            const segments = TS.map((status, i) => ({
              label: status,
              value: projectTasks.filter((x) => x.s === status).length,
              color: COL[i],
            }));

            return (
              <React.Fragment key={p.id}>
                <p style={{ margin: '12px 0 4px' }}>
                  <small>{p.n}</small>
                </p>
                <BarChart segments={segments} />
              </React.Fragment>
            );
          })}

          <p className="lg" style={{ marginTop: '14px' }}>
            {TS.map((status, i) => (
              <span key={status}>
                <u style={{ background: COL[i] }} />
                {status}
              </span>
            ))}
          </p>
        </div>

        {/* Tasks completed per week (last 7 weeks) SVG */}
        <div className="cd">
          <b>Tasks completed per week</b> <small>last 7 weeks</small>
          <svg viewBox="0 0 280 120" style={{ width: '100%', marginTop: '10px' }}>
            <polyline
              points={polylinePoints}
              fill="none"
              stroke="var(--ac)"
              strokeWidth="3"
            />
            {weeklyCounts.map((v, i) => {
              const cx = 20 + i * 40;
              const cy = 100 - (v / maxWeekly) * 80;
              return (
                <React.Fragment key={i}>
                  <circle cx={cx} cy={cy} r="4" fill="var(--ac)" />
                  <text
                    x={cx}
                    y="116"
                    textAnchor="middle"
                    fontSize="9"
                    fill="var(--mu)"
                  >
                    {i === 6 ? 'This wk' : `${6 - i}w ago`}
                  </text>
                </React.Fragment>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Deadline tracker table */}
      <div className="cd mt">
        <b>Deadline tracker</b>
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Type</th>
              <th>Owner</th>
              <th>Start</th>
              <th>Deadline</th>
              <th>Extensions</th>
            </tr>
          </thead>
          <tbody>
            {trackerItems.length ? (
              trackerItems.map((r, idx) => {
                const effDate = eff(r.item);
                const isItemLate = late(r.item);
                const isExtended = r.item.ext && r.item.ext.length > 0;
                return (
                  <tr
                    key={idx}
                  >
                    <td>
                      <button type="button" className="table-link" onClick={() => r.kind === 'Project' ? openProj(r.id) : openTask(r.id)}>
                        {r.name}
                      </button>
                    </td>
                    <td>{r.kind}</td>
                    <td>{r.owner}</td>
                    <td>{fd(r.item.start)}</td>
                    <td>
                      {isExtended ? (
                        <>
                          <s className="ex">{fd(r.item.due)}</s> {fd(effDate)}{' '}
                          <span className="p y">⇢ Extended +{dif(effDate, r.item.due)}d</span>
                        </>
                      ) : (
                        fd(r.item.due)
                      )}
                      {isItemLate && <span className="p r"> ⚠ Overdue {dif(TD, effDate)}d</span>}
                    </td>
                    <td>{r.item.ext ? r.item.ext.length : 0}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6}>No overdue or extended items</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
