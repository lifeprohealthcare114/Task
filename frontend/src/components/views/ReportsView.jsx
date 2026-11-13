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
  const s = r?.sum || [];
  const sumMap = Object.fromEntries(s);
  const completedVal = sumMap['Tasks completed'] ?? (s[5] ? s[5][1] : 0);
  const onTimeVal = sumMap['On-time rate'] ?? (s[8] ? s[8][1] : '0%');
  const openVal = sumMap['Tasks still open'] ?? (s[9] ? s[9][1] : 0);
  const overdueVal = sumMap['Open and overdue'] ?? (s[10] ? s[10][1] : 0);
  const headers = Array.isArray(r?.rows) && r.rows.length > 0 ? r.rows[0] : [];
  const dataRows = Array.isArray(r?.rows) && r.rows.length > 1 ? r.rows.slice(1) : [];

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
          <h2>{completedVal}</h2>
        </div>
        <div className="cd">
          <small>On-time rate</small>
          <h2>{onTimeVal}</h2>
        </div>
        <div className="cd">
          <small>Still open</small>
          <h2>{openVal}</h2>
        </div>
        <div className="cd">
          <small>Open and overdue</small>
          <h2>{overdueVal}</h2>
        </div>
      </div>

      <div className="g2 mt">
        <div className="cd">
          <b>Summary</b>
          <table style={{ marginTop: '8px' }}>
            <tbody>
              {s.map((x, i) => (
                <tr key={i}>
                  <td>{x[0]}</td>
                  <td><b>{x[1]}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="cd">
          <b>Report Scope</b>
          <p style={{ marginTop: '8px' }}><small>Selected Member: <b>{u.n}</b> ({u.r})</small></p>
          <p><small>Department: {u.d || 'General'}</small></p>
          <p><small>Period: {PER[Fl.rr || 'q']?.[0] || 'Quarter to date'}</small></p>
          <p style={{ marginTop: '12px' }}>
            <small>
              Reports reflect recorded facts: completed dates, deadlines, extensions, subtasks, and comments.
            </small>
          </p>
        </div>
      </div>

      <div className="cd mt">
        <b>Work done</b>
        <div style={{ overflowX: 'auto', marginTop: '8px' }}>
          <table>
            <thead>
              <tr>
                {headers.map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dataRows.length > 0 ? (
                dataRows.map((x, i) => (
                  <tr key={i}>
                    {x.map((c, j) => (
                      <td key={j}>{c}</td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={headers.length || 9} style={{ textAlign: 'center', padding: '16px' }}>
                    No tasks in this period
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
