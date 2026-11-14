import { useApp } from '../../hooks/useApp';
import Pill from '../ui/Pill';
import BarChart from '../ui/BarChart';
import FormBuilder from '../ui/FormBuilder';
import { ST, TL, hl } from '../../utils/uiUtils';
import { fd, dt, dif, eff, fin, late, TD } from '../../utils/dateUtils';

export default function ProjectDetailModal({
  projectId,
  onOpenTask,
  onEditProject,
  onAddTask,
}) {
  const {
    S,
    me,
    role,
    un,
    can,
    canP,
    canApr,
    openModal,
    closeModal,
    openConfirm,
    mutateS,
    log,
    note,
    toast,
    remoteMode,
    updateRemoteProject,
    archiveRemoteProject,
  } = useApp();

  const p = S.projects.find((x) => x.id === projectId);
  if (!p) return <p>Project not found.</p>;

  const ts = S.tasks.filter((t) => t.pr === projectId && (role !== 'Employee' || t.a === me.id));
  const isEditable = canP(p);
  const hasTasks = S.tasks.some((t) => t.pr === projectId);
  const health = hl(p);

  const saveProjectRecord = async (updatedProject) => {
    if (remoteMode) {
      try {
        await updateRemoteProject(projectId, updatedProject, true);
        return true;
      } catch (error) {
        toast(`Could not update project: ${error.message}`);
        return false;
      }
    }
    mutateS((curr) => ({
      ...curr,
      projects: curr.projects.map((item) => Number(item.id) === Number(projectId) ? updatedProject : item),
    }));
    return true;
  };

  // Status or progress update
  const handleUpdate = async (k, v) => {
    if (!isEditable) return;
    if (k === 's' && v === 'Completed') {
      const openTasks = S.tasks.filter((t) => t.pr === projectId && t.s !== 'Done');
      if (openTasks.length > 0) {
        openModal(`Cannot complete ${p.n}`, ({ closeModal: cm }) => (
          <div>
            <p style={{ color: 'var(--wr)', fontWeight: 600 }}>
              Finish or archive all open tasks before completing this project.
            </p>
            <p><small>{openTasks.length} task(s) still open:</small></p>
            <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {openTasks.map((ot) => (
                <div key={ot.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg)', borderRadius: '6px', fontSize: '13px' }}>
                  <span>{ot.t}</span>
                  <span className="p y">{ot.s}</span>
                </div>
              ))}
            </div>
            <p style={{ marginTop: '16px', textAlign: 'right' }}>
              <button type="button" className="bt" onClick={cm}>Got it</button>
            </p>
          </div>
        ));
        return;
      }
    }
    const updatedProject = { ...p, [k]: v };
    if (k === 's' && v === 'Completed') updatedProject.p = 100;
    if (!await saveProjectRecord(updatedProject)) return;
    log(`${p.n}: ${k === 's' ? 'status' : 'progress'}`, null, p[k], v);
    note(`${p.n} updated`);
  };

  // Toggle milestone
  const handleToggleMilestone = async (idx, checked) => {
    if (!isEditable) return;
    const ms = [...(p.ms || [])];
    ms[idx] = { ...ms[idx], done: checked ? 1 : 0 };
    if (!await saveProjectRecord({ ...p, ms })) return;
    log(`${p.n}: milestone ${checked ? 'done' : 'reopened'} - ${ms[idx]?.t}`);
  };

  // Add milestone
  const handleAddMilestone = () => {
    openModal(`New milestone for ${p.n}`, (
      <FormBuilder
        fields={[
          ['Milestone', 't', 'text'],
          ['Date', 'd', 'date', dt(14)],
        ]}
        submitText="Add milestone"
        onSubmit={async (v) => {
          if (!await saveProjectRecord({ ...p, ms: [...(p.ms || []), { t: v.t, d: v.d, done: 0 }] })) return false;
          log(`Added milestone ${v.t} to ${p.n}`);
          closeModal();
        }}
      />
    ));
  };

  // Edit milestone
  const handleEditMilestone = (idx) => {
    const m = (p.ms || [])[idx] || {};
    openModal('Edit milestone', (
      <FormBuilder
        fields={[
          ['Milestone', 't', 'text', m.t || ''],
          ['Date', 'd', 'date', m.d || ''],
        ]}
        submitText="Save"
        onSubmit={async (v) => {
          const ms = [...(p.ms || [])];
          ms[idx] = { ...ms[idx], t: v.t, d: v.d };
          if (!await saveProjectRecord({ ...p, ms })) return false;
          log(`${p.n}: edited milestone ${m.t}`);
          closeModal();
        }}
      />
    ));
  };

  // Delete milestone
  const handleDeleteMilestone = (idx) => {
    const m = (p.ms || [])[idx] || {};
    openConfirm(`Remove milestone ${m.t || ''}?`, async () => {
      const ms = (p.ms || []).filter((_, i) => i !== idx);
      if (!await saveProjectRecord({ ...p, ms })) return;
      log(`${p.n}: removed milestone ${m.t}`);
    });
  };

  // Add / Remove member
  const handleMemberChange = async (uid, add) => {
    const userId = +uid;
    if (!userId || !isEditable) return;
    if (!add) {
      const openCount = S.tasks.filter((t) => t.pr === projectId && t.a === userId && t.s !== 'Done').length;
      if (openCount) {
        toast(`${un(userId)} still has ${openCount} open task(s) in this project. Reassign them first.`);
        return;
      }
    }
    const team = add ? [...new Set([...(p.team || []), userId])] : (p.team || []).filter((i) => Number(i) !== userId);
    await saveProjectRecord({ ...p, team });
  };

  // Extension request / approve
  const handleExtensionRequest = async (newDate, reason) => {
    if (newDate <= eff(p)) {
      toast('Pick a date after the current deadline');
      return;
    }
    if (role === 'Admin') {
      if (!await saveProjectRecord({ ...p, ext: [...p.ext, { d: newDate, r: reason, by: me.n }], req: null })) return;
      log(`Extended deadline of ${p.n}`, null, fd(eff(p)), fd(newDate));
      note(`Deadline extended to ${fd(newDate)}: ${p.n}`);
    } else {
      const lv = role === 'Employee' ? 'm' : 'a';
      const reqObj = { d: newDate, r: reason, by: me.n, uid: me.id, lv };
      if (!await saveProjectRecord({ ...p, req: reqObj })) return;
      log(`Requested extension of ${p.n} to ${fd(newDate)}`);
      const notifyUids = [
        me.id,
        ...S.users.filter((u) => u.r === 'Admin' || u.r === 'CEO').map((u) => u.id),
      ];
      note(`Extension requested: ${p.n}`, notifyUids);
    }
  };

  const handleExtensionDecision = async (approved) => {
    if (!canApr('p', p)) return;
    if (approved) {
      if (!await saveProjectRecord({ ...p, ext: [...p.ext, { d: p.req.d, r: p.req.r, by: `${p.req.by}, approved by ${me.n}` }], req: null })) return;
      log(`Approved extension of ${p.n}`, null, fd(eff(p)), fd(p.req.d));
    } else {
      if (!await saveProjectRecord({ ...p, req: null })) return;
      log(`Rejected extension of ${p.n}`);
    }
    note(`Extension ${approved ? 'approved' : 'rejected'}: ${p.n}`, [
      me.id,
      p.req.uid || (S.users.find((u) => u.n === p.req.by) || {}).id,
    ]);
  };

  // Archive project
  const handleArchive = () => {
    openConfirm(
      `Archive project ${p.n} and its tasks? ${
        role === 'Admin' ? 'You can restore it from the Archive page.' : 'Only an admin can restore it.'
      }`,
      async () => {
        if (remoteMode) {
          try {
            await archiveRemoteProject(projectId);
          } catch (error) {
            toast(`Could not archive project: ${error.message}`);
            return;
          }
          log(`Archived project ${p.n}`);
          toast('Project archived');
          closeModal(true);
          return;
        }
        mutateS((curr) => {
          const archivedProj = curr.projects.find((x) => x.id === projectId);
          const remainingProjects = curr.projects.filter((x) => x.id !== projectId);
          const tasksToArchive = curr.tasks.filter((t) => t.pr === projectId);
          const remainingTasks = curr.tasks.filter((t) => t.pr !== projectId);
          return {
            ...curr,
            projects: remainingProjects,
            tasks: remainingTasks,
            arc: {
              ...curr.arc,
              p: [...curr.arc.p, archivedProj],
              t: [...curr.arc.t, ...tasksToArchive],
            },
          };
        });
        log(`Archived project ${p.n}`);
        toast('Project archived');
        closeModal(true);
      }
    );
  };

  // Format deadline display
  const renderDeadline = () => {
    const isLate = late(p);
    const effDate = eff(p);
    const isExtended = p.ext && p.ext.length > 0;
    const diffDays = dif(effDate, TD);

    return (
      <>
        {isExtended ? (
          <>
            <s className="ex">{fd(p.due)}</s> {fd(effDate)}{' '}
            <span className="p y">⇢ Extended +{dif(effDate, p.due)}d</span>
          </>
        ) : (
          fd(p.due)
        )}
        {isLate ? (
          <span className="p r"> ⚠ Overdue {dif(TD, effDate)}d</span>
        ) : !fin(p) && diffDays <= S.cfg.rd ? (
          <span className="p o"> ⏱ Due {diffDays ? `in ${diffDays}d` : 'today'}</span>
        ) : null}
      </>
    );
  };

  return (
    <div>
      <p>
        <Pill status={p.s} />{' '}
        <Pill color={health[0]} label={health[1]} />{' '}
        <small>
          Manager {un(p.pm)}
          {p.client ? ` · Client ${p.client}` : ''}
        </small>
      </p>

      {p.desc && <p>{p.desc}</p>}

      <p>
        <small>
          Start {fd(p.start)} · Deadline {renderDeadline()}
        </small>
      </p>

      {/* Extension history */}
      {p.ext && p.ext.length > 0 && (
        <div>
          {p.ext.map((z, idx) => (
            <p key={idx}>
              <small>
                Extended to {fd(z.d)} · {z.r || 'No reason given'}
                {z.by ? ` · ${z.by}` : ''}
              </small>
            </p>
          ))}
        </div>
      )}

      {/* Progress bar */}
      <BarChart percent={p.p} />

      {/* Status & Progress Edit */}
      {isEditable && (
        <>
          <label>Status</label>
          <select value={p.s} onChange={(e) => handleUpdate('s', e.target.value)}>
            {ST.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {hasTasks ? (
            <p>
              <small>Progress {Number.isFinite(p.p) ? p.p : 0}% is worked out from the tasks.</small>
            </p>
          ) : (
            <>
              <label>Progress {p.p}%</label>
              <input
                type="range"
                min="0"
                max="100"
                value={p.p}
                onChange={(e) => handleUpdate('p', +e.target.value)}
              />
            </>
          )}
        </>
      )}

      {/* Milestones */}
      {p.ms && p.ms.length > 0 && (
        <>
          <h4>
            Milestones ({p.ms.filter((m) => m.done).length}/{p.ms.length})
          </h4>
          {p.ms.map((m, idx) => {
            const isMilestoneLate = !m.done && m.d < TD;
            return (
              <label key={idx} className="rl" style={{ margin: '2px 0' }}>
                <input
                  type="checkbox"
                  checked={Boolean(m.done)}
                  disabled={!isEditable}
                  onChange={(e) => handleToggleMilestone(idx, e.target.checked)}
                />
                <span>
                  {m.t}{' '}
                  <small className={isMilestoneLate ? 'late' : ''}>
                    {fd(m.d)}
                    {isMilestoneLate ? ' · overdue' : ''}
                  </small>
                </span>
                {isEditable && (
                  <span style={{ marginLeft: 'auto' }}>
                    <button
                      type="button"
                      className="x"
                      aria-label="Edit milestone"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditMilestone(idx);
                      }}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="x"
                      aria-label="Remove milestone"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteMilestone(idx);
                      }}
                    >
                      ✕
                    </button>
                  </span>
                )}
              </label>
            );
          })}
        </>
      )}

      {/* Tasks list */}
      <h4>Tasks ({ts.length})</h4>
      {ts.length ? (
        ts.map((t) => (
          <div
            key={t.id}
            className="rw sp"
            style={{ padding: '6px 0', cursor: 'pointer' }}
            role="button"
            tabIndex={0}
            onClick={() => onOpenTask && onOpenTask(t.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenTask && onOpenTask(t.id);
              }
            }}
          >
            <span>{t.t}</span>
            <Pill status={TL[t.s] || t.s} />
          </div>
        ))
      ) : (
        <small>No tasks yet.</small>
      )}

      {/* Team */}
      {isEditable ? (
        <>
          <h4>
            Team · {(p.team || []).length} {(p.team || []).length === 1 ? 'person' : 'people'}
          </h4>
          {(p.team || []).length ? (
            (p.team || []).map((uid) => {
              const u = S.users.find((user) => user.id === uid) || {};
              const userTaskCount = S.tasks.filter((t) => t.pr === projectId && t.a === uid).length;
              return (
                <div key={uid} className="rw sp" style={{ padding: '5px 0' }}>
                  <span>
                    {un(uid)}{' '}
                    <small>
                      {u.g} · {userTaskCount} tasks
                    </small>
                  </span>
                  <button
                    type="button"
                    className="x"
                    aria-label="Remove from project"
                    onClick={() => handleMemberChange(uid, false)}
                  >
                    ✕
                  </button>
                </div>
              );
            })
          ) : (
            <small>No one assigned yet.</small>
          )}

          <p>
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) handleMemberChange(e.target.value, true);
              }}
            >
              <option value="">Add person to project</option>
              {S.users
                .filter((u) => u.on && u.r !== 'CEO' && !(p.team || []).includes(u.id))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.n}
                  </option>
                ))}
            </select>
          </p>
        </>
      ) : role === 'CEO' || role === 'Manager' ? (
        <>
          <h4>
            Team · {(p.team || []).length} {(p.team || []).length === 1 ? 'person' : 'people'}
          </h4>
          {(p.team || []).length ? (
            (p.team || []).map((uid) => {
              const u = S.users.find((user) => user.id === uid) || {};
              const userTaskCount = S.tasks.filter((t) => t.pr === projectId && t.a === uid).length;
              return (
                <p key={uid} style={{ margin: '6px 0' }}>
                  {un(uid)}{' '}
                  <small>
                    {u.g} · {userTaskCount} tasks
                  </small>
                </p>
              );
            })
          ) : (
            <small>No one assigned yet.</small>
          )}
        </>
      ) : null}

      {/* Extension request approval or submission */}
      {p.req ? (
        canApr('p', p) ? (
          <div>
            <h4>Extension request</h4>
            <p>
              {p.req.by} asks to move the deadline to {fd(p.req.d)}. <small>{p.req.r}</small>
            </p>
            <p>
              <button
                type="button"
                className="bt"
                onClick={() => handleExtensionDecision(true)}
              >
                Approve
              </button>{' '}
              <button
                type="button"
                className="bt d"
                onClick={() => handleExtensionDecision(false)}
              >
                Reject
              </button>
            </p>
          </div>
        ) : (
          <div>
            <h4>Extension requested</h4>
            <p>
              <small>
                Waiting for approval: {fd(p.req.d)} · {p.req.r}
              </small>
            </p>
          </div>
        )
      ) : late(p) && (role !== 'Employee' || p.pm === me.id) ? (
        <div>
          <h4>Past deadline by {dif(TD, eff(p))} days</h4>
          <FormBuilder
            fields={[
              ['New deadline', 'd', 'date', dt(7)],
              ['Reason', 'r', 'text'],
            ]}
            submitText={role === 'Admin' ? 'Extend deadline' : 'Request extension'}
            onSubmit={(v) => handleExtensionRequest(v.d, v.r)}
          />
        </div>
      ) : null}

      {/* Action buttons */}
      {can() && (
        <p style={{ marginTop: '16px' }}>
          <button
            type="button"
            className="bt s"
            onClick={() => onAddTask && onAddTask(projectId)}
          >
            Add task
          </button>{' '}
          {isEditable && (
            <>
              <button
                type="button"
                className="bt s"
                onClick={() => onEditProject && onEditProject(projectId)}
              >
                Edit details
              </button>{' '}
              <button
                type="button"
                className="bt s"
                onClick={handleAddMilestone}
              >
                Add milestone
              </button>{' '}
              <button
                type="button"
                className="bt d"
                onClick={handleArchive}
              >
                Archive project
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}
