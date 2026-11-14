import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import Donut from '../ui/Donut';
import Gauge from '../ui/Gauge';
import Pill from '../ui/Pill';
import { ST, TL, COL, NAV } from '../../utils/uiUtils';
import { fd, dif, eff, late, TD, nw } from '../../utils/dateUtils';

export default function OverviewView() {
  const {
    S,
    me,
    role,
    vp,
    vt,
    un,
    canApr,
    Fl,
    dispatch,
    mutateS,
    log,
    note,
    toast,
  } = useApp();
  const { openProj, openTask } = useWorkspaceModals();

  const [activeTab, setActiveTab] = useState('All');
  const [newItemText, setNewItemText] = useState('');

  const P = vp();
  const T = vt();

  const pc = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const doneCount = T.filter((t) => t.s === 'Done').length;
  const activeCount = P.filter((p) => p.s === 'On going' || p.s === 'In review').length;
  const completedCount = P.filter((p) => p.s === 'Completed').length;
  const overdueCount = [...P, ...T].filter(late).length;
  const avgProgress = Math.round(P.reduce((a, p) => a + p.p, 0) / (P.length || 1));

  // Recent projects filtered
  const recentProjects = P.filter(
    (p) =>
      (!Fl.pj || p.id === +Fl.pj) &&
      (!Fl.pm || p.pm === +Fl.pm) &&
      (!Fl.st || p.s === Fl.st)
  );

  // Extension requests waiting for approval
  const pendingExtensions = [
    ...P.map((x) => ['p', x]),
    ...T.map((x) => ['t', x]),
  ].filter(([kind, item]) => canApr(kind, item));

  // Access requests for admin
  const pendingAccessRequests = (S.req || []).filter((x) => x.st === 'pending');

  // Tasks waiting for current user's acceptance
  const pendingTaskAcceptances = me
    ? (S.tasks || []).filter((t) => t.a === me.id && t.acc === 'pending' && t.s !== 'Done')
    : [];

  const handleDecideTaskAcceptance = (taskId, accepted) => {
    const task = (S.tasks || []).find((t) => t.id === taskId);
    if (!task) return;
    const nowTime = nw();
    mutateS((curr) => ({
      ...curr,
      tasks: (curr.tasks || []).map((item) =>
        item.id === taskId
          ? {
              ...item,
              acc: accepted ? 'accepted' : 'declined',
              hs: [{ t: nowTime, u: me.n, m: accepted ? 'Accepted the task' : 'Declined the task' }, ...(item.hs || [])],
            }
          : item
      ),
    }));
    log(`${me.n} ${accepted ? 'accepted' : 'declined'} ${task.t}`);
    toast(accepted ? `Accepted: ${task.t}` : `Declined: ${task.t}`);
  };

  const handleDecideExtension = (kind, id, approved) => {
    const list = kind === 'p' ? S.projects : S.tasks;
    const item = list.find((y) => y.id === id);
    if (!item || !canApr(kind, item)) return;

    const itemName = item.n || item.t;
    if (approved) {
      log(`Approved extension of ${itemName}`, null, fd(eff(item)), fd(item.req.d));
      mutateS((curr) => {
        const updater = (targetList) =>
          targetList.map((x) =>
            x.id === id
              ? {
                  ...x,
                  ext: [...x.ext, { d: x.req.d, r: x.req.r, by: `${x.req.by}, approved by ${me.n}` }],
                  req: null,
                }
              : x
          );
        return kind === 'p'
          ? { ...curr, projects: updater(curr.projects) }
          : { ...curr, tasks: updater(curr.tasks) };
      });
    } else {
      log(`Rejected extension of ${itemName}`);
      mutateS((curr) => {
        const updater = (targetList) =>
          targetList.map((x) => (x.id === id ? { ...x, req: null } : x));
        return kind === 'p'
          ? { ...curr, projects: updater(curr.projects) }
          : { ...curr, tasks: updater(curr.tasks) };
      });
    }

    note(`Extension ${approved ? 'approved' : 'rejected'}: ${itemName}`, [
      me.id,
      item.req.uid || (S.users.find((u) => u.n === item.req.by) || {}).id,
    ]);
  };

  const handleDecideAccess = (reqId, approved) => {
    if (role !== 'Admin') return;
    const request = (S.req || []).find((y) => y.id === reqId);
    if (!request) return;
    const targetUser = S.users.find((y) => y.id === request.u);
    const pageName = (NAV.find((n) => n[0] === request.k) || [0, request.k])[1];

    mutateS((curr) => {
      const updatedReqs = curr.req.map((x) =>
        x.id === reqId ? { ...x, st: approved ? 'approved' : 'declined' } : x
      );
      const updatedUsers = curr.users.map((u) => {
        if (u.id === request.u && approved) {
          return { ...u, ex: [...(u.ex || []), request.k] };
        }
        return u;
      });
      const notif = [
        {
          m: `Your request for ${pageName} was ${approved ? 'approved' : 'declined'}`,
          r: 0,
          to: request.u,
        },
        ...curr.notif,
      ];
      return { ...curr, req: updatedReqs, users: updatedUsers, notif };
    });

    log(`Access to ${pageName} for ${targetUser ? targetUser.n : 'user'}`, null, 'No access', approved ? 'Allowed' : 'Declined');
  };

  // Overview tasks tabs
  const openTasks = T.filter((t) => t.s !== 'Done' && (role === 'CEO' || t.a === me.id));
  const displayedTasks = activeTab === 'Important' ? openTasks.filter((t) => t.pri === 'High') : openTasks;

  const notesList = (me && me.notes) || [];
  const linksList = (me && me.links) || [];

  const handleAddNoteOrLink = (e) => {
    e.preventDefault();
    const val = newItemText.trim();
    if (!val) return;
    const prop = activeTab.toLowerCase();
    let item = val;
    if (activeTab === 'Links') {
      const parts = val.split('|');
      const address = (parts.length > 1 ? parts.pop() : parts[0]).trim();
      try {
        const url = new URL(address);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid URL');
        item = { label: (parts.join('|').trim() || url.hostname + url.pathname), href: url.href };
      } catch {
        toast('Enter an http or https address, optionally as Label | URL');
        return;
      }
    }
    mutateS((curr) => ({
      ...curr,
      users: curr.users.map((u) => {
        if (u.id === me.id) {
          const arr = u[prop] ? [...u[prop], item] : [item];
          return { ...u, [prop]: arr };
        }
        return u;
      }),
    }));
    setNewItemText('');
  };

  const handleRemoveNoteOrLink = (idx) => {
    const prop = activeTab.toLowerCase();
    mutateS((curr) => ({
      ...curr,
      users: curr.users.map((u) => {
        if (u.id === me.id && u[prop]) {
          return { ...u, [prop]: u[prop].filter((_, i) => i !== idx) };
        }
        return u;
      }),
    }));
  };

  // Team workload by department
  const deptWorkloads = (S.cfg?.dep || []).map((d) => {
    const count = T.filter(
      (t) => t.s !== 'Done' && (S.users.find((u) => u.id === t.a) || {}).d === d
    ).length;
    return [d, count];
  });
  const maxDeptTasks = Math.max(1, ...(deptWorkloads.length ? deptWorkloads.map((x) => x[1]) : [1]));

  return (
    <div>
      <h2 style={{ fontSize: '22px', marginBottom: '14px' }}>Overview</h2>

      {/* 4 KPIs with Donut charts */}
      <div className="g4">
        <div className="cd kp">
          <Donut percent={pc(completedCount, P.length)} color="var(--ac)" />
          <div>
            <small>Total projects</small>
            <h2>{P.length}</h2>
            <small>of projects completed</small>
          </div>
        </div>

        <div className="cd kp">
          <Donut percent={pc(activeCount, P.length)} color="var(--er)" />
          <div>
            <small>Active projects</small>
            <h2>{activeCount}</h2>
            <small>of projects active</small>
          </div>
        </div>

        <div className="cd kp">
          <Donut percent={pc(doneCount, T.length)} color="var(--ok)" />
          <div>
            <small>Tasks completed</small>
            <h2>{doneCount}</h2>
            <small>of tasks done</small>
          </div>
        </div>

        <div className="cd kp">
          <Donut percent={pc(overdueCount, P.length + T.length)} color="var(--pu)" />
          <div>
            <small>Overdue items</small>
            <h2>{overdueCount}</h2>
            <small>of items overdue</small>
          </div>
        </div>
      </div>

      {/* Pending task acceptance for current user */}
      {pendingTaskAcceptances.length > 0 && (
        <div className="cd mt" style={{ borderLeft: '4px solid var(--ty)' }}>
          <div className="rw sp wr">
            <b>Tasks awaiting your acceptance ({pendingTaskAcceptances.length})</b>
            <small style={{ color: 'var(--ty)' }}>Please review and accept or decline your task assignments</small>
          </div>
          {pendingTaskAcceptances.map((task) => (
            <p key={task.id} className="rw sp wr" style={{ margin: '10px 0 0', padding: '8px 0', borderBottom: '1px solid var(--ln)' }}>
              <span>
                <button
                  type="button"
                  className="table-link"
                  style={{ fontWeight: 600, fontSize: '14px' }}
                  onClick={() => openTask(task.id)}
                >
                  {task.t}
                </button>
                <br />
                <small>
                  Project: {P.find((p) => p.id === task.pr)?.n || '—'} · Deadline: {fd(eff(task))}
                </small>
              </span>
              <span>
                <button
                  type="button"
                  className="bt"
                  style={{ padding: '5px 14px', fontSize: '12px' }}
                  onClick={() => handleDecideTaskAcceptance(task.id, true)}
                >
                  Accept task
                </button>{' '}
                <button
                  type="button"
                  className="bt d"
                  style={{ padding: '5px 14px', fontSize: '12px' }}
                  onClick={() => handleDecideTaskAcceptance(task.id, false)}
                >
                  Decline
                </button>
              </span>
            </p>
          ))}
        </div>
      )}

      {/* Pending extension requests waiting for approval */}
      {(role === 'Admin' || role === 'Manager') && pendingExtensions.length > 0 && (
        <div className="cd mt">
          <b>Extension requests waiting for approval</b>
          {pendingExtensions.map(([k, x]) => (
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
                  type="button"
                  className="bt"
                  style={{ padding: '5px 12px' }}
                  onClick={() => handleDecideExtension(k, x.id, true)}
                >
                  Approve
                </button>{' '}
                <button
                  type="button"
                  className="bt d"
                  style={{ padding: '5px 12px' }}
                  onClick={() => handleDecideExtension(k, x.id, false)}
                >
                  Reject
                </button>
              </span>
            </p>
          ))}
        </div>
      )}

      {/* Pending access requests for admin */}
      {role === 'Admin' && pendingAccessRequests.length > 0 && (
        <div className="cd mt">
          <b>Access requests</b>
          {pendingAccessRequests.map((x) => {
            const pageName = (NAV.find((n) => n[0] === x.k) || [0, x.k])[1];
            return (
              <p key={x.id} className="rw sp wr" style={{ margin: '10px 0 0' }}>
                <span>
                  {un(x.u)} asks for {pageName}
                  <br />
                  <small>{x.t}</small>
                </span>
                <span>
                  <button
                    type="button"
                    className="bt"
                    style={{ padding: '5px 12px' }}
                    onClick={() => handleDecideAccess(x.id, true)}
                  >
                    Give access
                  </button>{' '}
                  <button
                    type="button"
                    className="bt d"
                    style={{ padding: '5px 12px' }}
                    onClick={() => handleDecideAccess(x.id, false)}
                  >
                    Decline
                  </button>
                </span>
              </p>
            );
          })}
        </div>
      )}

      {/* Recent projects & Project progress */}
      <div className="g23 mt">
        <div className="cd">
          <div className="rw sp wr">
            <b>Recent projects</b>
            <span className="rw wr">
              <select
                value={Fl.pj || ''}
                onChange={(e) => dispatch({ type: 'SET_FILTERS', payload: { pj: e.target.value } })}
              >
                <option value="">Project</option>
                {P.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.n}
                  </option>
                ))}
              </select>

              <select
                value={Fl.pm || ''}
                onChange={(e) => dispatch({ type: 'SET_FILTERS', payload: { pm: e.target.value } })}
              >
                <option value="">Project manager</option>
                {S.users
                  .filter((u) => u.r === 'Manager' || u.r === 'Admin')
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.n}
                    </option>
                  ))}
              </select>

              <select
                value={Fl.st || ''}
                onChange={(e) => dispatch({ type: 'SET_FILTERS', payload: { st: e.target.value } })}
              >
                <option value="">Status</option>
                {ST.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </span>
          </div>

          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Project manager</th>
                <th>Start</th>
                <th>Deadline</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {recentProjects.map((p) => {
                const effDate = eff(p);
                const isItemLate = late(p);
                const isExtended = p.ext && p.ext.length > 0;
                return (
                  <tr
                    key={p.id}
                  >
                    <td><button type="button" className="table-link" onClick={() => openProj(p.id)}>{p.n}</button></td>
                    <td>{un(p.pm)}</td>
                    <td>{fd(p.start)}</td>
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
                      <Pill status={p.s} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Project progress Gauge */}
        <div className="cd">
          <b>Project progress</b>
          <Gauge percent={avgProgress} />
          <div
            className="g4"
            style={{ gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', textAlign: 'center' }}
          >
            <div>
              <h3>{P.length}</h3>
              <small>Total</small>
            </div>
            <div>
              <h3 style={{ color: 'var(--ok)' }}>{completedCount}</h3>
              <small>Completed</small>
            </div>
            <div>
              <h3 style={{ color: 'var(--wr)' }}>{activeCount}</h3>
              <small>In progress</small>
            </div>
            <div>
              <h3 style={{ color: 'var(--er)' }}>{P.length - completedCount - activeCount}</h3>
              <small>Pending</small>
            </div>
          </div>
        </div>
      </div>

      {/* Tasks today / Workload */}
      <div className="g23 mt">
        <div className="cd">
          <b>{role === 'CEO' ? 'Today task' : 'My tasks today'}</b>
          <div style={{ margin: '8px 0' }}>
            {['All', 'Important', 'Notes', 'Links'].map((tab) => {
              const count = tab === 'Notes' ? notesList.length : tab === 'Links' ? linksList.length : null;
              return (
                <button
                  key={tab}
                  type="button"
                  className={`tb ${activeTab === tab ? 'on' : ''}`}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                  {count !== null && <em> {count}</em>}
                </button>
              );
            })}
          </div>

          {activeTab === 'Notes' || activeTab === 'Links' ? (
            <div>
              {(activeTab === 'Notes' ? notesList : linksList).map((x, i) => {
                const label = typeof x === 'string' ? x : x.label;
                let href = typeof x === 'object' ? x.href : '';
                try {
                  const parsed = new URL(href);
                  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) href = '';
                } catch {
                  href = '';
                }
                return (
                <div key={i} className="rw sp" style={{ padding: '8px 0' }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    {activeTab === 'Links' && href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">{label}</a>
                    ) : label}
                    {activeTab === 'Links' && !href && <small style={{ display: 'block' }}>URL required — remove and add this item again with its address.</small>}
                  </span>
                  <button
                    type="button"
                    className="x"
                    aria-label="Remove"
                    onClick={() => handleRemoveNoteOrLink(i)}
                  >
                    ✕
                  </button>
                </div>
                );
              })}
              <form onSubmit={handleAddNoteOrLink} style={{ marginTop: '8px' }}>
                <label>Add to {activeTab.toLowerCase()}</label>
                <div className="rw">
                  <input
                    type="text"
                    required
                    value={newItemText}
                    onChange={(e) => setNewItemText(e.target.value)}
                    placeholder={activeTab === 'Links' ? 'Label | https://example.com' : 'New note...'}
                    style={{ flex: 1 }}
                  />
                  <button type="submit" className="bt">
                    Add
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div>
              {displayedTasks.length ? (
                displayedTasks.map((t, i) => (
                  <div
                    key={t.id}
                    className="rw sp cl"
                    style={{ padding: '11px 0', borderBottom: '1px solid var(--ln)', cursor: 'pointer' }}
                    role="button"
                    tabIndex={0}
                    onClick={() => openTask(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openTask(t.id);
                      }
                    }}
                  >
                    <span style={{ flex: 1 }}>
                      {i + 1}. {t.t}
                    </span>
                    <div className="bar" style={{ flex: 1 }}>
                      <i style={{ width: `${t.p}%` }} />
                    </div>
                    {late(t) ? (
                      <span className="p r">Overdue</span>
                    ) : (
                      <Pill status={TL[t.s] || t.s} />
                    )}
                  </div>
                ))
              ) : (
                <small>Nothing here. Create a task to get started.</small>
              )}
            </div>
          )}
        </div>

        {/* Team workload by department */}
        <div className="cd">
          <b>Team workload</b> <small>open tasks</small>
          {deptWorkloads.map(([dept, count], idx) => (
            <React.Fragment key={dept}>
              <p style={{ margin: '14px 0 0' }}>
                <span className="rw sp">
                  <span>{dept}</span>
                  <small>{count}</small>
                </span>
              </p>
              <div className="bar">
                <i
                  style={{
                    width: `${(count / maxDeptTasks) * 100}%`,
                    background: COL[idx % 4],
                  }}
                />
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
