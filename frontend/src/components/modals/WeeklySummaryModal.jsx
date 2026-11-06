import React from 'react';
import { useApp } from '../../hooks/useApp';
import Pill from '../ui/Pill';
import { hl } from '../../utils/uiUtils';
import { fd, dif, eff, late, TD } from '../../utils/dateUtils';
import { wkP } from '../../utils/exportUtils';

export default function WeeklySummaryModal() {
  const { S, vp, vt, un, toast } = useApp();

  const P = vp();
  const run = P.filter((p) => ['On going', 'In review', 'Delayed'].includes(p.s));
  const bad = [...P, ...vt()].filter(late);
  const healths = run.map(hl);
  const countHealth = (name) => healths.filter((x) => x[1] === name).length;

  const pendingRequests = [
    ...S.projects.filter((p) => p.req),
    ...S.tasks.filter((t) => t.req),
  ];

  const handleDownloadPdf = () => {
    wkP(S, { vp, vt, un, eff, late }, toast);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div>
      <p>
        {run.length} projects running: {countHealth('On track')} on track,{' '}
        {countHealth('Watch')} to watch, {countHealth('At risk')} at risk.
      </p>
      <p>
        {P.filter((p) => p.s === 'Completed').length} completed ·{' '}
        {vt().filter((t) => t.s === 'Done').length} of {vt().length} tasks done ·{' '}
        {bad.length} items past deadline · {pendingRequests.length} extension requests waiting.
      </p>

      <h4>Running projects</h4>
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
          {run.map((p) => {
            const h = hl(p);
            return (
              <tr key={p.id}>
                <td>{p.n}</td>
                <td>{un(p.pm)}</td>
                <td>{p.p}%</td>
                <td>{fd(eff(p))}</td>
                <td>
                  <Pill color={h[0]} label={h[1]} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h4>Past deadline</h4>
      {bad.length ? (
        bad.map((x, i) => (
          <p key={i} style={{ margin: '4px 0' }}>
            {x.n || x.t}{' '}
            <small>
              {x.pm ? un(x.pm) : un(x.a)} · {dif(TD, eff(x))} days late
            </small>
          </p>
        ))
      ) : (
        <small>Nothing is past its deadline.</small>
      )}

      <p className="noprint" style={{ marginTop: '16px' }}>
        <button type="button" className="bt" onClick={handleDownloadPdf}>
          Download PDF
        </button>{' '}
        <button type="button" className="bt s" onClick={handlePrint}>
          Print
        </button>
      </p>
    </div>
  );
}
