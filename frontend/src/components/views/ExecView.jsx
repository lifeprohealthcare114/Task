import React from 'react';
import { useApp } from '../../hooks/useApp';
import Pill from '../ui/Pill';
import { TD, dif, eff, fd, late } from '../../utils/dateUtils';
import { hl } from '../../utils/uiUtils';

export default function ExecView() {
  const {
    state,
    mutateS,
    log,
    note,
    vp,
    vt,
    canApr,
    un,
    openProj,
    openWeekly,
  } = useApp();
  const S = state.S;
  const me = state.me;

  const P = vp();
  const T = vt();
  const run = P.filter(p => ['On going', 'In review', 'Delayed'].includes(p.s));
  const bad = [...P, ...T].filter(late);

  const pending = [
    ...P.map(x => ['p', x]),
    ...T.map(x => ['t', x]),
  ].filter(a => canApr(a[0], a[1]));

  const decide = (k, id, ok) => {
    const list = k === 'p' ? S.projects : S.tasks;
    const x = list.find(y => y.id === id);
    if (!x || !canApr(k, x)) return;

    const w = x.n || x.t;
    const newExt = ok
      ? {
          d: x.req.d,
          r: x.req.r,
          by: `${x.req.by}, approved by ${me.n}`,
        }
      : null;

    mutateS(curr => {
      const updateList = k === 'p' ? curr.projects : curr.tasks;
      const nextItems = updateList.map(item => {
        if (item.id !== id) return item;
        return {
          ...item,
          ext: ok ? [...(item.ext || []), newExt] : item.ext,
          req: null,
        };
      });

      return {
        ...curr,
        [k === 'p' ? 'projects' : 'tasks']: nextItems,
      };
    });

    if (ok) {
      log('Approved extension of ' + w, null, fd(eff(x)), fd(x.req.d));
    } else {
      log('Rejected extension of ' + w);
    }

    const notifyUsers = [
      me.id,
      x.req.uid || ((S.users || []).find(u => u.n === x.req.by) || {}).id,
    ].filter(Boolean);

    note(`Extension ${ok ? 'approved' : 'rejected'}: ${w}`, notifyUsers);
  };

  const hp = (p) => {
    const [c, l] = hl(p);
    return <span className={`p ${c}`}>{l}</span>;
  };

  const dl = (x) => {
    const isOverdue = late(x);
    return (
      <>
        <span className={isOverdue ? 'p r' : ''}>{fd(eff(x))}</span>
        {(x.ext || []).length > 0 && <small> ({x.ext.length} ext)</small>}
      </>
    );
  };

  return (
    <>
      <p style={{ textAlign: 'right', margin: '0 0 12px' }}>
        <button className="bt" onClick={openWeekly}>
          Weekly summary
        </button>
      </p>

      <div className="g4">
        <div className="cd">
          <small>Projects running now</small>
          <h2 style={{ color: 'var(--ac)' }}>{run.length}</h2>
        </div>
        <div className="cd">
          <small>Not started yet</small>
          <h2 style={{ color: 'var(--mu)' }}>
            {P.filter(p => p.s === 'Not started').length}
          </h2>
        </div>
        <div className="cd">
          <small>Completed</small>
          <h2 style={{ color: 'var(--ok)' }}>
            {P.filter(p => p.s === 'Completed').length}
          </h2>
        </div>
        <div className="cd">
          <small>Past deadline</small>
          <h2 style={{ color: 'var(--er)' }}>{bad.length}</h2>
        </div>
      </div>

      {pending.length > 0 && (
        <div className="cd mt">
          <b>Extension requests waiting for approval</b>
          {pending.map(([k, x]) => (
            <p key={x.id} className="rw sp wr" style={{ margin: '10px 0 0' }}>
              <span>
                {x.n || x.t}
                <br />
                <small>
                  {x.req.by} asks to move the deadline to {fd(x.req.d)} · {x.req.r}
                </small>
              </span>
              <span>
                <button
                  className="bt"
                  style={{ padding: '5px 12px' }}
                  onClick={() => decide(k, x.id, 1)}
                >
                  Approve
                </button>{' '}
                <button
                  className="bt d"
                  style={{ padding: '5px 12px' }}
                  onClick={() => decide(k, x.id, 0)}
                >
                  Reject
                </button>
              </span>
            </p>
          ))}
        </div>
      )}

      <div className="cd mt">
        <b>Running projects</b>{' '}
        <small>On going or In review. Health compares progress with time used.</small>
        <table>
          <thead>
            <tr>
              <th>Project</th>
              <th>Manager</th>
              <th>People</th>
              <th>Progress</th>
              <th>Deadline</th>
              <th>Status</th>
              <th>Health</th>
            </tr>
          </thead>
          <tbody>
            {run.length > 0 ? (
              run.map(p => (
                <tr
                  key={p.id}
                >
                  <td><button type="button" className="table-link" onClick={() => openProj(p.id)}>{p.n}</button></td>
                  <td>{un(p.pm)}</td>
                  <td>{(p.team || []).length}</td>
                  <td style={{ minWidth: '120px' }}>
                    <div className="bar">
                      <i style={{ width: `${p.p}%` }}></i>
                    </div>
                    {p.p}%
                  </td>
                  <td>{dl(p)}</td>
                  <td>
                    <Pill status={p.s} />
                  </td>
                  <td>{hp(p)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={7}>No projects are running right now</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="g2 mt">
        <div className="cd">
          <b>People by department</b>
          {(S.cfg.dep || []).map(d => {
            const count = (S.users || []).filter(u => u.d === d && u.on).length;
            const pct = (count / Math.max(1, (S.users || []).length)) * 100;
            return (
              <React.Fragment key={d}>
                <p className="rw sp" style={{ margin: '12px 0 0' }}>
                  <span>{d}</span>
                  <small>{count}</small>
                </p>
                <div className="bar">
                  <i style={{ width: `${pct}%` }}></i>
                </div>
              </React.Fragment>
            );
          })}
        </div>

        <div className="cd">
          <b>Needs attention</b>
          {bad.length > 0 ? (
            bad.map(x => (
              <p key={x.id} className="rw sp" style={{ margin: '10px 0 0' }}>
                <span>
                  {x.n || x.t}
                  <br />
                  <small>
                    {x.pm ? `Project · ${un(x.pm)}` : `Task · ${un(x.a)}`}
                  </small>
                </span>
                <span className="p r">{dif(TD, eff(x))}d late</span>
              </p>
            ))
          ) : (
            <small>Nothing is past its deadline.</small>
          )}
        </div>
      </div>
    </>
  );
}
