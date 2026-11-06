import React from 'react';
import { useApp } from '../../hooks/useApp';
import { logX, logP } from '../../utils/exportUtils';
import Pagination from '../ui/Pagination';
import EmptyState from '../ui/EmptyState';

export default function ActivityView() {
  const { S, Fl, setFilter, toast, log } = useApp();

  const ms = [...new Set((S.alog || []).map(a => a.ym))].sort().reverse();
  const cm = Fl.am || ms[0] || '';

  const ml = (y) => {
    if (!y) return '';
    return new Date(y + '-15').toLocaleString('en-GB', {
      month: 'long',
      year: 'numeric',
    });
  };

  const L = (S.alog || []).filter(
    a => a.ym === cm && (!Fl.au || a.u === Fl.au)
  );
  const us = [...new Set((S.alog || []).filter(a => a.ym === cm).map(a => a.u))];

  const pageSize = 15;
  const currentPage = Fl.pg || 0;
  const paginatedLogs = L.slice(
    currentPage * pageSize,
    (currentPage + 1) * pageSize
  );

  const handleMonthClick = (m) => {
    setFilter({ am: m, au: '', pg: 0 });
  };

  const handleUserChange = (e) => {
    setFilter({ au: e.target.value, pg: 0 });
  };

  return (
    <>
      <div className="cd">
        <b>Log archive</b>{' '}
        <small>
          One log per month, kept permanently and never edited. The latest month opens first.
        </small>
        <p>
          {ms.map(m => {
            const count = (S.alog || []).filter(a => a.ym === m).length;
            return (
              <button
                key={m}
                className={`tb ${m === cm ? 'on' : ''}`}
                onClick={() => handleMonthClick(m)}
              >
                {ml(m)} <em>{count}</em>
              </button>
            );
          })}
        </p>
      </div>

      <div className="rw sp wr mt">
        <span className="rw wr">
          <b>{ml(cm)}</b>
          <select value={Fl.au || ''} onChange={handleUserChange}>
            <option value="">All users</option>
            {us.map(u => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </span>
        <span className="rw wr">
          <button
            className="bt"
            onClick={() => logX(cm, S, toast, log)}
          >
            Download this month (Excel)
          </button>
          <button
            className="bt s"
            onClick={() => logP(cm, S, toast, log)}
          >
            PDF
          </button>
        </span>
      </div>

      {L.length > 0 ? (
        <div className="cd mt">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Before</th>
                <th>After</th>
                <th>Device</th>
              </tr>
            </thead>
            <tbody>
              {paginatedLogs.map((a, i) => (
                <tr key={i}>
                  <td>{a.t}</td>
                  <td>{a.u}</td>
                  <td>{a.m}</td>
                  <td>{a.b || ''}</td>
                  <td>{a.a || ''}</td>
                  <td>{a.dv || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            total={L.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={(page) => setFilter({ pg: page })}
          />
        </div>
      ) : (
        <EmptyState
          title="Nothing recorded"
          subtitle="No entries match this month and user."
        />
      )}
    </>
  );
}
