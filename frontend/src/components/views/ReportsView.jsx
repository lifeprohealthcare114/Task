import React from 'react';
import { useApp } from '../../hooks/useApp';
import { PER } from '../../utils/uiUtils';
import { rpt, repX, repP, repAll } from '../../utils/exportUtils';
import EmptyState from '../ui/EmptyState';

export default function ReportsView() {
  const { S, Fl, setFilter, cap, vr, un, pn, tn, eff, late, toast, log } = useApp();

  const us = (S.users || []).filter(vr);
  if (!us.length) {
    return <EmptyState title="No people" subtitle="No users available for reports." />;
  }

  const u = us.find(x => x.id === Fl.ru) || us[0];
  const helpers = { un, pn, tn, cap, vr, eff, late };
  const r = rpt(u, S, Fl, helpers);
  const s = r.sum;

  const handleUserChange = (e) => {
    setFilter({ ru: Number(e.target.value) });
  };

  const handlePeriodChange = (e) => {
    setFilter({ rr: e.target.value });
  };

  return (
    <>
      <div className="rw sp wr">
        <span className="rw wr">
          <select value={u.id} onChange={handleUserChange}>
            {us.map(x => (
              <option key={x.id} value={x.id}>
                {x.n} ({x.g || x.r})
              </option>
            ))}
          </select>
          <select value={Fl.rr || 'q'} onChange={handlePeriodChange}>
            {Object.keys(PER).map(k => (
              <option key={k} value={k}>
                {PER[k][0]}
              </option>
            ))}
          </select>
        </span>
        <span className="rw wr">
          {cap('export') ? (
            <>
              <button
                className="bt"
                onClick={() => repX(u, S, Fl, helpers, toast, log)}
              >
                Download Excel
              </button>
              <button
                className="bt s"
                onClick={() => repP(u, S, Fl, helpers, toast, log)}
              >
                Download PDF
              </button>
              <button
                className="bt s"
                onClick={() => repAll(S, Fl, helpers, toast, log)}
              >
                Everyone (Excel)
              </button>
            </>
          ) : (
            <small>Downloads are not enabled for your role</small>
          )}
        </span>
      </div>

      <div className="g4 mt">
        <div className="cd">
          <small>Tasks completed</small>
          <h2>{s[5] ? s[5][1] : 0}</h2>
        </div>
        <div className="cd">
          <small>On-time rate</small>
          <h2>{s[8] ? s[8][1] : '0%'}</h2>
        </div>
        <div className="cd">
          <small>Still open</small>
          <h2>{s[9] ? s[9][1] : 0}</h2>
        </div>
        <div className="cd">
          <small>Open and overdue</small>
          <h2>{s[10] ? s[10][1] : 0}</h2>
        </div>
      </div>

      <div className="g2 mt">
        <div className="cd">
          <b>Summary</b>
          <table>
            <tbody>
              {s.map((x, i) => (
                <tr key={i}>
                  <td>{x[0]}</td>
                  <td>{x[1]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="cd">
          <b>Work done</b>
          <table>
            <thead>
              <tr>
                {r.rows[0].map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.rows.length > 1 ? (
                r.rows.slice(1).map((x, i) => (
                  <tr key={i}>
                    {x.map((c, j) => (
                      <td key={j}>{c}</td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9}>No tasks in this period</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <small>
        Reports show recorded facts only: completed dates, deadlines, extensions,
        subtasks and comments.
      </small>
    </>
  );
}
