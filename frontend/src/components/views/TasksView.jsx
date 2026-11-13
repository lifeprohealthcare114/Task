import React, { useEffect, useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import Pill from '../ui/Pill';
import Pagination from '../ui/Pagination';
import EmptyState from '../ui/EmptyState';
import { TS, PI } from '../../utils/uiUtils';
import { fd, dif, eff, late, TD, nw, nxF } from '../../utils/dateUtils';

export default function TasksView() {
  const {
    S,
    me,
    role,
    vt,
    un,
    pn,
    tn,
    can,
    cap,
    blk,
    Fl,
    Q,
    BK,
    bkT,
    bkAll,
    clearBulk,
    dispatch,
    openModal,
    openConfirm,
    mutateS,
    log,
    toast,
  } = useApp();
  const { openTask, addTask } = useWorkspaceModals();

  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [overCol, setOverCol] = useState(null);

  const isEmp = role === 'Employee';
  const isCeo = role === 'CEO';
  const activeTab = isEmp ? 'my' : isCeo ? 'team' : Fl.tt || 'my';
  const isListView = Fl.vw === 'l';

  const allVisibleTasks = vt().filter(
    (t) => !Q || t.t.toLowerCase().includes(Q.toLowerCase())
  );
  const myTasks = allVisibleTasks.filter((t) => t.a === me.id);
  const teamTasks = allVisibleTasks.filter(
    (t) => t.a !== me.id && (!Fl.ta || t.a === +Fl.ta)
  );
  const currentTasks = activeTab === 'my' ? myTasks : teamTasks;

  const userHeadDepts = Object.keys(S.cfg.dh || {}).filter(
    (d) => S.cfg.dh[d] === me.id
  );

  const handleTabChange = (tab) => {
    dispatch({ type: 'SET_FILTERS', payload: { tt: tab, pg: 0 } });
    clearBulk();
  };

  const handleQueryChange = (val) => {
    dispatch({ type: 'SET_QUERY', payload: val });
    dispatch({ type: 'SET_FILTERS', payload: { pg: 0 } });
  };

  const handleAssigneeFilterChange = (val) => {
    dispatch({ type: 'SET_FILTERS', payload: { ta: val, pg: 0 } });
  };

  const handleToggleView = () => {
    dispatch({ type: 'SET_FILTERS', payload: { vw: isListView ? 'b' : 'l', pg: 0 } });
  };

  // Sorting for list view
  const sortCols = {
    t: (t) => t.t.toLowerCase(),
    p: (t) => pn(t.pr).toLowerCase(),
    a: (t) => un(t.a).toLowerCase(),
    pr: (t) => ({ High: 0, Medium: 1, Low: 2 }[t.pri] ?? 1),
    s: (t) => TS.indexOf(t.s),
    d: (t) => eff(t),
    e: (t) => t.est,
  };

  const sortedTasks = [...currentTasks].sort((x, y) => {
    if (!Fl.so || !sortCols[Fl.so]) return 0;
    const fx = sortCols[Fl.so](x);
    const fy = sortCols[Fl.so](y);
    const dir = Fl.sd === 'd' ? -1 : 1;
    return (fx > fy ? 1 : fx < fy ? -1 : 0) * dir;
  });

  const handleSort = (colKey) => {
    const nextDir = Fl.so === colKey && Fl.sd === 'a' ? 'd' : 'a';
    dispatch({ type: 'SET_FILTERS', payload: { so: colKey, sd: nextDir, pg: 0 } });
  };

  // Pagination
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(sortedTasks.length / pageSize));
  const page = Math.min(Fl.pg || 0, pageCount - 1);
  const paginatedTasks = sortedTasks.slice(page * pageSize, page * pageSize + pageSize);

  useEffect(() => {
    if ((Fl.pg || 0) !== page) dispatch({ type: 'SET_FILTERS', payload: { pg: page } });
  }, [Fl.pg, page, dispatch]);

  // Status update (from kanban drop or select)
  const handleTaskStatusChange = (taskId, newStatus) => {
    if (isCeo) {
      toast('The CEO view is read-only');
      return;
    }
    const t = S.tasks.find((x) => x.id === taskId);
    if (!t) return;
    if (isEmp && t.a !== me.id) {
      toast('You can only update your own tasks');
      return;
    }
    if (newStatus !== 'To do' && blk(t)) {
      toast('Waiting for: ' + tn(t.dep));
      return;
    }

    const linkedProject = S.projects.find((p) => p.id === t.pr);
    const reopensProject = newStatus !== 'Done' && linkedProject?.s === 'Completed';
    const recurringId = Date.now();
    const statusAt = nw();
    log(`${t.t}: status`, null, t.s, newStatus);
    if (reopensProject) {
      log(`${linkedProject.n}: status`, null, 'Completed', 'On going (task reopened)');
    }
    mutateS((curr) => {
      const updatedTasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          const wasDone = Boolean(task.done);
          const updated = {
            ...task,
            s: newStatus,
            p: newStatus === 'Done' ? 100 : newStatus === 'To do' ? 0 : task.p > 0 && task.p < 100 ? task.p : 50,
            done: newStatus === 'Done' ? TD : '',
            cb: newStatus === 'Done' ? task.a : 0,
            hs: [{ t: statusAt, u: me.n, m: `Status ${task.s} to ${newStatus}` }, ...task.hs],
            sub: task.sub ? task.sub.map((item) => ({ ...item })) : [],
          };

          if (newStatus === 'Done') {
            updated.sub = updated.sub.map((item) => item.d ? item : { ...item, d: 1, auto: 1 });
          } else {
            if (wasDone) {
              updated.sub = updated.sub.map((item) => item.auto ? { ...item, d: 0, auto: 0 } : item);
            }
            if (newStatus === 'To do') {
              updated.sub = updated.sub.map((item) => ({ ...item, d: 0, auto: 0 }));
            }
          }

          if (updated.acc === 'pending' && newStatus !== 'To do') updated.acc = 'accepted';
          return updated;
        }
        return task;
      });

      const completedTask = updatedTasks.find((task) => task.id === taskId);
      const createRecurring = newStatus === 'Done' && completedTask?.rec && !completedTask.rolled;
      const tasks = createRecurring
        ? [
            ...updatedTasks.map((task) => task.id === taskId ? { ...task, rolled: 1 } : task),
            {
              ...completedTask,
              id: recurringId,
              start: eff(completedTask),
              due: nxF(eff(completedTask), completedTask.rec),
              s: 'To do', p: 0, ext: [], c: [], att: [],
              sub: completedTask.sub.map((item) => ({ t: item.t, d: 0 })),
              req: null, rolled: 0, done: '', cb: 0, hs: [], acc: 'accepted',
            },
          ]
        : updatedTasks;
      const projects = reopensProject
        ? curr.projects.map((project) => project.id === t.pr ? { ...project, s: 'On going' } : project)
        : curr.projects;
      return { ...curr, tasks, projects };
    });
  };

  // Bulk actions
  const handleBulkStatus = (val) => {
    if (!val || !BK.length) return;
    BK.forEach((id) => handleTaskStatusChange(id, val));
    clearBulk();
    toast('Status updated');
  };

  const handleBulkAssign = (val) => {
    if (!val || !BK.length) return;
    const uid = +val;
    const assignedAt = nw();
    mutateS((curr) => {
      const tasks = curr.tasks.map((task) => {
        if (BK.includes(task.id)) {
          return {
            ...task,
            a: uid,
            ab: me.id,
            acc: uid === me.id ? 'accepted' : 'pending',
            hs: [{ t: assignedAt, u: me.n, m: `Assigned to ${un(uid)}` }, ...task.hs],
          };
        }
        return task;
      });
      return { ...curr, tasks };
    });
    clearBulk();
    toast('Tasks assigned');
  };

  const handleBulkArchive = () => {
    if (!can() || !BK.length) return;
    openConfirm(
      `Archive ${BK.length} selected task(s)? ${
        role === 'Admin' ? 'You can restore them from the Archive page.' : 'Only an admin can restore them.'
      }`,
      () => {
        const toArchive = S.tasks.filter((t) => BK.includes(t.id));
        toArchive.forEach((t) => log(`Archived task ${t.t}`));
        mutateS((curr) => {
          const remaining = curr.tasks.filter((t) => !BK.includes(t.id));
          return {
            ...curr,
            tasks: remaining,
            arc: { ...curr.arc, t: [...curr.arc.t, ...toArchive] },
          };
        });
        clearBulk();
        toast('Archived');
      }
    );
  };

  // Saved Filters
  const savedFilters = (S.sf || []).filter((x) => x.u === me.id && x.pg === 'tasks');

  const handleSaveFilter = () => {
    openModal('Save this filter', ({ closeModal: cm }) => {
      let filterName = '';
      return (
        <div>
          <label>Name</label>
          <input
            type="text"
            required
            autoFocus
            onChange={(e) => {
              filterName = e.target.value;
            }}
          />
          <p>
            <button
              type="button"
              className="bt"
              onClick={() => {
                if (!filterName.trim()) return;
                const newFilter = {
                  id: Date.now(),
                  u: me.id,
                  pg: 'tasks',
                  n: filterName.trim(),
                  f: { ...Fl, sfid: 0, pg: 0 },
                  q: Q,
                };
                mutateS((curr) => ({ ...curr, sf: [...curr.sf, newFilter] }));
                dispatch({ type: 'SET_FILTERS', payload: { sfid: newFilter.id } });
                log(`Saved a filter: ${filterName.trim()}`);
                cm();
              }}
            >
              Save
            </button>
          </p>
        </div>
      );
    });
  };

  const handleUseFilter = (filterId) => {
    const found = (S.sf || []).find((y) => y.id === +filterId);
    if (!found) {
      dispatch({ type: 'RESET_FILTERS', payload: {} });
      dispatch({ type: 'SET_QUERY', payload: '' });
      return;
    }
    dispatch({ type: 'RESET_FILTERS', payload: { ...found.f, sfid: found.id } });
    dispatch({ type: 'SET_QUERY', payload: found.q || '' });
  };

  const handleDeleteFilter = () => {
    mutateS((curr) => ({
      ...curr,
      sf: curr.sf.filter((x) => x.id !== Fl.sfid),
    }));
    dispatch({ type: 'SET_FILTERS', payload: { sfid: 0 } });
    toast('Filter deleted');
  };

  return (
    <div>
      {/* Top action and filter bar */}
      <div className="rw sp wr">
        <span className="rw wr">
          {!isEmp && !isCeo && (
            <>
              <button
                type="button"
                className={`tb ${activeTab === 'my' ? 'on' : ''}`}
                onClick={() => handleTabChange('my')}
              >
                My tasks <em>{myTasks.length}</em>
              </button>
              <button
                type="button"
                className={`tb ${activeTab === 'team' ? 'on' : ''}`}
                onClick={() => handleTabChange('team')}
              >
                {role === 'Admin' ? 'Everyone else' : 'Team tasks'} <em>{teamTasks.length}</em>
              </button>
            </>
          )}

          {activeTab === 'team' && (
            <select
              value={Fl.ta || ''}
              onChange={(e) => handleAssigneeFilterChange(e.target.value)}
            >
              <option value="">All assignees</option>
              {S.users
                .filter((u) => u.id !== me.id)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.n}
                  </option>
                ))}
            </select>
          )}

          {userHeadDepts.length > 0 && activeTab === 'my' && (
            <small>You head {userHeadDepts.join(', ')}</small>
          )}

          <input
            placeholder="Search tasks"
            value={Q}
            onChange={(e) => handleQueryChange(e.target.value)}
          />

          {(Boolean(Q) || Boolean(Fl.ts) || Boolean(Fl.tp) || Boolean(Fl.ta) || Boolean(Fl.tpr) || Boolean(Fl.sfid)) && (
            <button
              type="button"
              className="bt s"
              style={{ padding: '5px 12px', fontSize: '12px' }}
              onClick={() => {
                dispatch({ type: 'RESET_FILTERS', payload: {} });
                dispatch({ type: 'SET_QUERY', payload: '' });
              }}
            >
              Reset filters ✕
            </button>
          )}
        </span>

        <span className="rw wr">
          {savedFilters.length > 0 && (
            <select
              value={Fl.sfid || ''}
              onChange={(e) => handleUseFilter(e.target.value)}
            >
              <option value="">Saved filters</option>
              {savedFilters.map((sf) => (
                <option key={sf.id} value={sf.id}>
                  {sf.n}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="bt s" onClick={handleSaveFilter}>
            Save filter
          </button>
          {Boolean(Fl.sfid) && (
            <button type="button" className="bt s" onClick={handleDeleteFilter}>
              Delete filter
            </button>
          )}

          <button type="button" className="bt s" onClick={handleToggleView}>
            {isListView ? 'Board view' : 'List view'}
          </button>

          {!isCeo && (
            <button type="button" className="bt" onClick={() => addTask()}>
              New task
            </button>
          )}
        </span>
      </div>

      {!currentTasks.length ? (
        <EmptyState
          title="No tasks here yet"
          message={
            activeTab === 'my'
              ? 'Tasks assigned to you will show up here.'
              : 'No tasks match.'
          }
        >
          {!isCeo && (
            <button type="button" className="bt" onClick={() => addTask()}>
              Create a task
            </button>
          )}
        </EmptyState>
      ) : isListView ? (
        /* List View */
        <>
          {BK.length > 0 && !isCeo && (
            <div className="cd mt rw wr">
              <b>{BK.length} selected</b>

              <select value="" onChange={(e) => handleBulkStatus(e.target.value)}>
                <option value="">Set status to...</option>
                {TS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              {cap('assign') && (
                <select value="" onChange={(e) => handleBulkAssign(e.target.value)}>
                  <option value="">Assign to...</option>
                  {S.users
                    .filter((u) => u.on && u.r !== 'CEO')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.n}
                      </option>
                    ))}
                </select>
              )}

              {can() && (
                <button type="button" className="bt d" onClick={handleBulkArchive}>
                  Archive
                </button>
              )}

              <button type="button" className="bt s" onClick={clearBulk}>
                Clear
              </button>
            </div>
          )}

          <div className="cd mt">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      disabled={isCeo}
                      checked={
                        paginatedTasks.length > 0 &&
                        paginatedTasks.every((t) => BK.includes(t.id))
                      }
                      onChange={(e) =>
                        bkAll(
                          e.target.checked,
                          paginatedTasks.map((t) => t.id)
                        )
                      }
                    />
                  </th>
                  <th>
                    <button
                      type="button"
                      className="x"
                      style={{ fontSize: 'inherit', color: 'inherit', fontWeight: 600 }}
                      onClick={() => handleSort('t')}
                    >
                      Task{Fl.so === 't' ? (Fl.sd === 'd' ? ' ▼' : ' ▲') : ''}
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className="x"
                      style={{ fontSize: 'inherit', color: 'inherit', fontWeight: 600 }}
                      onClick={() => handleSort('p')}
                    >
                      Project{Fl.so === 'p' ? (Fl.sd === 'd' ? ' ▼' : ' ▲') : ''}
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className="x"
                      style={{ fontSize: 'inherit', color: 'inherit', fontWeight: 600 }}
                      onClick={() => handleSort('a')}
                    >
                      Assigned to{Fl.so === 'a' ? (Fl.sd === 'd' ? ' ▼' : ' ▲') : ''}
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className="x"
                      style={{ fontSize: 'inherit', color: 'inherit', fontWeight: 600 }}
                      onClick={() => handleSort('pr')}
                    >
                      Priority{Fl.so === 'pr' ? (Fl.sd === 'd' ? ' ▼' : ' ▲') : ''}
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className="x"
                      style={{ fontSize: 'inherit', color: 'inherit', fontWeight: 600 }}
                      onClick={() => handleSort('s')}
                    >
                      Status{Fl.so === 's' ? (Fl.sd === 'd' ? ' ▼' : ' ▲') : ''}
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className="x"
                      style={{ fontSize: 'inherit', color: 'inherit', fontWeight: 600 }}
                      onClick={() => handleSort('d')}
                    >
                      Deadline{Fl.so === 'd' ? (Fl.sd === 'd' ? ' ▼' : ' ▲') : ''}
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className="x"
                      style={{ fontSize: 'inherit', color: 'inherit', fontWeight: 600 }}
                      onClick={() => handleSort('e')}
                    >
                      Hours{Fl.so === 'e' ? (Fl.sd === 'd' ? ' ▼' : ' ▲') : ''}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedTasks.map((t) => {
                  const effDate = eff(t);
                  const isItemLate = late(t);
                  const isExtended = t.ext && t.ext.length > 0;
                  const diffDays = dif(effDate, TD);

                  return (
                    <tr key={t.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${t.t}`}
                          disabled={isCeo}
                          checked={BK.includes(t.id)}
                          onChange={(e) => bkT(t.id, e.target.checked)}
                        />
                      </td>
                      <td>
                        <button type="button" className="table-link" onClick={() => openTask(t.id)}>
                          {t.t}
                        </button>
                      </td>
                      <td>{pn(t.pr)}</td>
                      <td>
                        {un(t.a)}
                        {t.acc === 'pending' ? (
                          <span className="p y"> Awaiting accept</span>
                        ) : t.acc === 'declined' ? (
                          <span className="p r"> Declined</span>
                        ) : null}
                      </td>
                      <td>
                        {PI[t.pri]} {t.pri}
                      </td>
                      <td>
                        <Pill status={t.s} />
                      </td>
                      <td>
                        {isExtended ? (
                          <>
                            <s className="ex">{fd(t.due)}</s> {fd(effDate)}{' '}
                            <span className="p y">⇢ Extended +{dif(effDate, t.due)}d</span>
                          </>
                        ) : (
                          fd(t.due)
                        )}
                        {isItemLate ? (
                          <span className="p r"> ⚠ Overdue {dif(TD, effDate)}d</span>
                        ) : t.s !== 'Done' && diffDays <= S.cfg.rd ? (
                          <span className="p o">
                            {' '}
                            ⏱ Due {diffDays ? `in ${diffDays}d` : 'today'}
                          </span>
                        ) : null}
                      </td>
                      <td>{t.est}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <Pagination
              total={sortedTasks.length}
              page={page}
              pageSize={pageSize}
              onPageChange={(p) => dispatch({ type: 'SET_FILTERS', payload: { pg: p } })}
            />
          </div>
        </>
      ) : (
        /* Board / Kanban View */
        <div className="kb">
          {TS.map((status) => {
            const colTasks = currentTasks.filter((t) => t.s === status);
            const isColOver = overCol === status;

            return (
              <div
                key={status}
                className={`col ${isColOver ? 'over' : ''}`}
                onDragOver={(e) => e.preventDefault()}
                onDragEnter={() => setOverCol(status)}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) {
                    setOverCol(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setOverCol(null);
                  if (draggedTaskId) {
                    handleTaskStatusChange(draggedTaskId, status);
                    setDraggedTaskId(null);
                  }
                }}
              >
                <div className="rw sp">
                  <b>{status}</b>
                  <small>{colTasks.length}</small>
                </div>

                {colTasks.map((t) => {
                  const effDate = eff(t);
                  const isItemLate = late(t);
                  const isExtended = t.ext && t.ext.length > 0;
                  const isTaskBlocked = blk(t);

                  return (
                    <div
                      key={t.id}
                      className="tk"
                      tabIndex={0}
                      role="button"
                      draggable={!isCeo}
                      onDragStart={() => setDraggedTaskId(t.id)}
                      onDragEnd={() => setDraggedTaskId(null)}
                      onClick={() => openTask(t.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openTask(t.id);
                        }
                      }}
                    >
                      <b>{t.t}</b>
                      <div className="rw sp">
                        <small>{pn(t.pr)}</small>
                        <span
                          className={`p ${
                            t.pri === 'High' ? 'r' : t.pri === 'Low' ? 'g' : 'y'
                          }`}
                        >
                          {PI[t.pri]} {t.pri}
                        </span>
                      </div>

                      <small>
                        {un(t.a)}
                        {t.acc === 'pending' ? (
                          <span className="p y"> Awaiting accept</span>
                        ) : t.acc === 'declined' ? (
                          <span className="p r"> Declined</span>
                        ) : null}
                        {isTaskBlocked ? (
                          <span className="p r"> ⚠ Blocked</span>
                        ) : null}
                      </small>

                      <small>
                        {fd(t.start)} →{' '}
                        {isExtended ? (
                          <>
                            <s className="ex">{fd(t.due)}</s> {fd(effDate)}{' '}
                            <span className="p y">⇢ Extended +{dif(effDate, t.due)}d</span>
                          </>
                        ) : (
                          fd(t.due)
                        )}
                        {isItemLate && (
                          <span className="p r"> ⚠ Overdue {dif(TD, effDate)}d</span>
                        )}
                      </small>

                      {(t.sub.length > 0 || t.rec) && (
                        <small>
                          {t.sub.length > 0 &&
                            `☑ ${t.sub.filter((x) => x.d).length}/${t.sub.length} `}
                          {t.rec && `↻ ${t.rec}`}
                        </small>
                      )}

                      {!isCeo && (
                        <div
                          className="rw sp"
                          style={{ marginTop: '4px' }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <small style={{ color: 'var(--mu)' }}>Move:</small>
                          <select
                            aria-label={`Change status for ${t.t}`}
                            value={t.s}
                            style={{ padding: '2px 6px', fontSize: '11px', borderRadius: '6px' }}
                            onChange={(e) => handleTaskStatusChange(t.id, e.target.value)}
                          >
                            {TS.map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}

                {colTasks.length === 0 && (
                  <div className="kb-empty-target">
                    <b>No tasks here</b>
                    <small>Drop to update status</small>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Sticky Bulk Actions Bar */}
      {BK.length > 0 && (
        <div className="bulk-bar" role="toolbar" aria-label="Bulk actions">
          <span>{BK.length} task{BK.length > 1 ? 's' : ''} selected</span>
          <select
            aria-label="Bulk status change"
            defaultValue=""
            style={{ padding: '4px 8px', fontSize: '12px' }}
            onChange={(e) => {
              if (e.target.value) handleBulkStatus(e.target.value);
              e.target.value = '';
            }}
          >
            <option value="" disabled>Set Status…</option>
            {TS.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
          <select
            aria-label="Bulk assign"
            defaultValue=""
            style={{ padding: '4px 8px', fontSize: '12px' }}
            onChange={(e) => {
              if (e.target.value) handleBulkAssign(e.target.value);
              e.target.value = '';
            }}
          >
            <option value="" disabled>Assign to…</option>
            {S.users.filter((u) => u.on && !u.arch).map((u) => (
              <option key={u.id} value={u.id}>{u.n}</option>
            ))}
          </select>
          {can() && (
            <button
              type="button"
              className="bt d"
              style={{ padding: '4px 10px', fontSize: '12px' }}
              onClick={handleBulkArchive}
            >
              Archive
            </button>
          )}
          <button
            type="button"
            className="bt s"
            style={{ padding: '4px 10px', fontSize: '12px' }}
            onClick={clearBulk}
          >
            Clear ✕
          </button>
        </div>
      )}
    </div>
  );
}
