import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import Pill from '../ui/Pill';
import FormBuilder from '../ui/FormBuilder';
import { TS, TL } from '../../utils/uiUtils';
import { fd, dt, dif, eff, fin, late, nw, nxF, TD, timeAgo } from '../../utils/dateUtils';

export default function TaskDetailModal({
  taskId,
  onEditTask,
}) {
  const {
    S,
    me,
    role,
    un,
    pn,
    tn,
    can,
    cap,
    canEditT,
    canApr,
    cmOk,
    blk,
    ld,
    openModal,
    closeModal,
    openConfirm,
    mutateS,
    log,
    note,
    toast,
    remoteMode,
    uploadRemoteAttachment,
    getRemoteAttachmentUrl,
    archiveRemoteTask,
  } = useApp();

  const [commentInput, setCommentInput] = useState(() => {
    try {
      return sessionStorage.getItem(`draft_comment_${taskId}`) || '';
    } catch {
      return '';
    }
  });
  const [subtaskInput, setSubtaskInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [previewAttachment, setPreviewAttachment] = useState(null);

  const handleCommentChange = (val) => {
    setCommentInput(val);
    try {
      if (val) sessionStorage.setItem(`draft_comment_${taskId}`, val);
      else sessionStorage.removeItem(`draft_comment_${taskId}`);
    } catch {
      // Ignore storage errors
    }
  };

  const t = S.tasks.find((x) => x.id === taskId);
  if (!t) return <p>Task not found.</p>;

  const handleAttachmentUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast('File is too large. The maximum attachment size is 20MB.');
      return;
    }
    if (!remoteMode) {
      toast('Connect the workspace backend to upload files.');
      return;
    }
    setUploading(true);
    setUploadProgress(15);
    const progressTimer = setInterval(() => {
      setUploadProgress((prev) => (prev < 85 ? prev + 15 : prev));
    }, 250);

    try {
      await uploadRemoteAttachment(taskId, file);
      setUploadProgress(100);
      toast('Attachment uploaded');
    } catch (error) {
      toast(`Could not upload file: ${error.message}`);
    } finally {
      clearInterval(progressTimer);
      setTimeout(() => {
        setUploading(false);
        setUploadProgress(0);
      }, 500);
    }
  };

  const handleAttachmentOpen = async (attachment) => {
    const filename = attachment.name || attachment.n || 'file';
    const isImage = /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(filename);
    const isPdf = /\.pdf$/i.test(filename);
    try {
      const url = await getRemoteAttachmentUrl(taskId, attachment.id);
      if (isImage || isPdf) {
        setPreviewAttachment({ url, name: filename, isImage, isPdf });
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.rel = 'noopener noreferrer';
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
    } catch (error) {
      toast(`Could not open attachment: ${error.message}`);
    }
  };

  const isEditableByRole = role !== 'CEO' && (role !== 'Employee' || (t.a === me.id && t.acc !== 'declined'));
  const isMine = t.a === me.id;
  const isBlocked = blk(t);

  // Recalculate progress from subtasks
  const rcalc = (task) => {
    if (task.sub && task.sub.length) {
      task.p = Math.round((task.sub.filter((x) => x.d).length / task.sub.length) * 100);
    }
  };

  // Update task field
  const handleUpdate = (k, v) => {
    if (role === 'CEO') {
      toast('The CEO view is read-only');
      return;
    }
    if (role === 'Employee' && t.a !== me.id) {
      toast('You can only update your own tasks');
      return;
    }
    if (k === 'a' && !cap('assign')) {
      toast('You cannot assign tasks to other people');
      return;
    }
    if (role === 'Employee' && t.acc === 'declined') {
      toast('You declined this task. Ask your manager to reassign it.');
      return;
    }
    if (t[k] === v) return;

    if (k === 'a') {
      const nu = S.users.find((u) => u.id === +v);
      if (!nu || !nu.on || nu.r === 'CEO') {
        toast('That person cannot be assigned tasks');
        return;
      }
    }

    if (k === 's' && v !== 'To do' && isBlocked) {
      toast('Waiting for: ' + tn(t.dep));
      return;
    }

    const actionMsg = k === 's' ? `Status ${t.s} to ${v}` : `Assigned from ${un(t.a)} to ${un(+v)}`;
    const linkedProject = S.projects.find((p) => p.id === t.pr);
    const reopensProject = k === 's' && v !== 'Done' && linkedProject?.s === 'Completed';
    const recurringId = Date.now();
    const actionAt = nw();
    log(
      `${t.t}: ${k === 's' ? 'status' : 'assignee'}`,
      null,
      k === 's' ? t.s : un(t.a),
      k === 's' ? v : un(+v)
    );
    if (reopensProject) {
      log(`${linkedProject.n}: status`, null, 'Completed', 'On going (task reopened)');
    }

    mutateS((curr) => {
      const updatedTasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          const updated = {
            ...task,
            hs: [{ t: actionAt, u: me.n, m: actionMsg }, ...(task.hs || [])],
            sub: task.sub ? task.sub.map((item) => ({ ...item })) : [],
          };

          if (k === 's') {
            const wasDone = Boolean(task.done);
            updated.s = v;
            updated.p = v === 'Done' ? 100 : v === 'To do' ? 0 : updated.p > 0 && updated.p < 100 ? updated.p : 50;

            if (v === 'Done') {
              updated.sub = updated.sub.map((item) => item.d ? item : { ...item, d: 1, auto: 1 });
            } else {
              if (wasDone) {
                updated.sub = updated.sub.map((item) => item.auto ? { ...item, d: 0, auto: 0 } : item);
              }
              if (v === 'To do') {
                updated.sub = updated.sub.map((item) => ({ ...item, d: 0, auto: 0 }));
              } else if (updated.sub.length) {
                rcalc(updated);
              }
            }

            updated.done = v === 'Done' ? TD : '';
            updated.cb = v === 'Done' ? updated.a : 0;
            if (updated.acc === 'pending' && v !== 'To do') updated.acc = 'accepted';

          }

          if (k === 'a') {
            updated.a = +v;
            updated.ab = me.id;
            updated.acc = +v === me.id ? 'accepted' : 'pending';
          }

          return updated;
        }
        return task;
      });

      const completedTask = updatedTasks.find((task) => task.id === taskId);
      const createRecurring = k === 's' && v === 'Done' && completedTask?.rec && !completedTask.rolled;
      const tasks = createRecurring
        ? [
            ...updatedTasks.map((task) => task.id === taskId ? { ...task, rolled: 1 } : task),
            {
              ...completedTask,
              id: recurringId,
              start: eff(completedTask),
              due: nxF(eff(completedTask), completedTask.rec),
              s: 'To do', p: 0, ext: [], c: [], att: [],
              sub: (completedTask.sub || []).map((item) => ({ t: item.t, d: 0 })),
              req: null, rolled: 0, done: '', cb: 0, hs: [], acc: 'accepted',
            },
          ]
        : updatedTasks;

      let projects = reopensProject
        ? curr.projects.map((project) => project.id === t.pr ? { ...project, s: 'On going' } : project)
        : curr.projects;

      if (k === 'a') {
        const q = curr.projects.find((p) => p.id === t.pr);
        if (q && !(q.team || []).includes(+v)) {
          projects = curr.projects.map((p) =>
            p.id === t.pr ? { ...p, team: [...(p.team || []), +v] } : p
          );
        }
      }

      // Notifications
      const notif = [...curr.notif];
      if (k === 's') {
        const targets = [...new Set([t.a, t.ab, ...(t.fo || [])])].filter((i) => i && i !== me.id);
        targets.forEach((uid) => {
          notif.unshift({ m: `${t.t}: status is now ${v}`, r: 0, to: uid });
        });
      }
      if (k === 'a') {
        const targetUser = curr.users.find((u) => u.id === +v);
        if (targetUser && targetUser.n1 !== 0) {
          notif.unshift({ m: `${targetUser.n} was assigned: ${t.t}`, r: 0, to: [me.id, +v] });
        }
      }

      return { ...curr, tasks, projects, notif };
    });

    if (k === 's' && v === 'Done' && t.rec && !t.rolled) {
      note(`Next ${t.rec} task created: ${t.t}`);
    }
    if (k === 'a') {
      const targetUser = S.users.find((u) => u.id === +v) || { id: 0, cap: 40 };
      const workload = ld(targetUser);
      if (workload > 100) {
        toast(`${targetUser.n} is now at ${workload}% of weekly capacity`);
      }
    }
  };

  // Subtask toggling
  const handleToggleSubtask = (idx, checked) => {
    if (!isEditableByRole) return;
    mutateS((curr) => {
      const tasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          const sub = [...(task.sub || [])];
          if (sub[idx]) {
            sub[idx] = { ...sub[idx], d: checked ? 1 : 0, auto: 0 };
          }
          const updated = { ...task, sub };
          rcalc(updated);
          return updated;
        }
        return task;
      });
      return { ...curr, tasks };
    });
    const subTitle = t?.sub?.[idx]?.t || '';
    log(`${t.t}: subtask ${checked ? 'done' : 'reopened'}${subTitle ? ` - ${subTitle}` : ''}`);
  };

  // Add subtask
  const handleAddSubtask = (e) => {
    e.preventDefault();
    const txt = subtaskInput.trim();
    if (!txt) return;
    mutateS((curr) => {
      const tasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          const sub = [...task.sub, { t: txt, d: 0 }];
          const updated = { ...task, sub };
          rcalc(updated);
          return updated;
        }
        return task;
      });
      return { ...curr, tasks };
    });
    setSubtaskInput('');
  };

  // Follow / Unfollow
  const handleToggleFollow = () => {
    mutateS((curr) => {
      const tasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          const currentFo = Array.isArray(task.fo) ? task.fo : [];
          const fo = currentFo.includes(me.id)
            ? currentFo.filter((x) => x !== me.id)
            : [...currentFo, me.id];
          return { ...task, fo };
        }
        return task;
      });
      return { ...curr, tasks };
    });
  };

  // Add comment with @mention support
  const handleAddComment = (e) => {
    e.preventDefault();
    const commentText = commentInput.trim();
    if (!commentText) return;
    const commentAt = nw();

    // Detect mentions
    const mentions = commentText.match(/@([A-Za-z]+)/g) || [];
    const mentionedUserIds = [];
    mentions.forEach((m) => {
      const targetUser = S.users.find(
        (u) => u.n.split(' ')[0].toLowerCase() === m.slice(1).toLowerCase()
      );
      if (targetUser && targetUser.id !== me.id && !mentionedUserIds.includes(targetUser.id)) {
        mentionedUserIds.push(targetUser.id);
      }
    });

    mutateS((curr) => {
      const notif = [...curr.notif];
      mentionedUserIds.forEach((uid) => {
        notif.unshift({ m: `${me.n} mentioned you on ${t.t}`, r: 0, to: uid });
      });

      const targets = [...new Set([t.a, t.ab, ...(t.fo || [])])].filter((i) => i && i !== me.id);
      targets.forEach((uid) => {
        notif.unshift({ m: `${me.n} commented on ${t.t}`, r: 0, to: uid });
      });

      const tasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          return {
            ...task,
            c: [...task.c, [me.n, commentText, commentAt, 0, me.id]],
          };
        }
        return task;
      });
      return { ...curr, tasks, notif };
    });

    if (mentionedUserIds.length) {
      toast('Mention sent');
    }
    setCommentInput('');
    try {
      sessionStorage.removeItem(`draft_comment_${taskId}`);
    } catch {
      // Ignore
    }
  };

  // Edit comment
  const handleEditComment = (idx) => {
    const c = t.c[idx];
    if (!c || !cmOk(c)) return;
    openModal('Edit comment', (
      <FormBuilder
        fields={[['Comment', 'c', 'text', c[1]]]}
        submitText="Save"
        onSubmit={(v) => {
          mutateS((curr) => {
            const tasks = curr.tasks.map((task) => {
              if (task.id === taskId) {
                const updatedComments = [...task.c];
                updatedComments[idx] = [c[0], v.c, c[2], 1, c[4]];
                return { ...task, c: updatedComments };
              }
              return task;
            });
            return { ...curr, tasks };
          });
          log(`Edited a comment on ${t.t}`);
          closeModal();
        }}
      />
    ));
  };

  // Delete comment
  const handleDeleteComment = (idx) => {
    const c = t.c[idx];
    if (!c || !cmOk(c)) return;
    openConfirm('Delete this comment?', () => {
      mutateS((curr) => {
        const tasks = curr.tasks.map((task) => {
          if (task.id === taskId) {
            const updatedComments = (task.c || []).filter((_, i) => i !== idx);
            return { ...task, c: updatedComments };
          }
          return task;
        });
        return { ...curr, tasks };
      });
      log(`Deleted a comment on ${t.t}`);
    });
  };

  // Task acceptance
  const handleAcceptTask = (ok) => {
    const acceptedAt = nw();
    mutateS((curr) => {
      const tasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          return {
            ...task,
            acc: ok ? 'accepted' : 'declined',
            hs: [{ t: acceptedAt, u: me.n, m: ok ? 'Accepted the task' : 'Declined the task' }, ...(task.hs || [])],
          };
        }
        return task;
      });
      const notif = [
        { m: `${me.n} ${ok ? 'accepted' : 'declined'} ${t.t}`, r: 0, to: t.ab },
        ...curr.notif,
      ];
      return { ...curr, tasks, notif };
    });
    log(`${me.n} ${ok ? 'accepted' : 'declined'} ${t.t}`);
  };

  // Extension request / decision
  const handleExtensionRequest = (newDate, reason) => {
    if (newDate <= eff(t)) {
      toast('Pick a date after the current deadline');
      return;
    }
    if (role === 'Admin') {
      log(`Extended deadline of ${t.t}`, null, fd(eff(t)), fd(newDate));
      mutateS((curr) => {
        const tasks = curr.tasks.map((task) => {
          if (task.id === taskId) {
            return {
              ...task,
              ext: [...task.ext, { d: newDate, r: reason, by: me.n }],
              req: null,
            };
          }
          return task;
        });
        return { ...curr, tasks };
      });
      note(`Deadline extended to ${fd(newDate)}: ${t.t}`);
    } else {
      const lv = role === 'Employee' ? 'm' : 'a';
      const reqObj = { d: newDate, r: reason, by: me.n, uid: me.id, lv };
      log(`Requested extension of ${t.t} to ${fd(newDate)}`);
      mutateS((curr) => {
        const tasks = curr.tasks.map((task) => {
          if (task.id === taskId) {
            return { ...task, req: reqObj };
          }
          return task;
        });
        return { ...curr, tasks };
      });
      const projPm = (S.projects.find((p) => p.id === t.pr) || {}).pm;
      const notifyUids = [
        me.id,
        ...S.users.filter((u) => u.r === 'Admin' || u.r === 'CEO' || (lv === 'm' && u.id === projPm)).map((u) => u.id),
      ];
      note(`Extension requested: ${t.t}`, notifyUids);
    }
  };

  const handleExtensionDecision = (approved) => {
    if (!canApr('t', t)) return;
    if (approved) {
      log(`Approved extension of ${t.t}`, null, fd(eff(t)), fd(t.req.d));
      mutateS((curr) => {
        const tasks = curr.tasks.map((task) => {
          if (task.id === taskId) {
            return {
              ...task,
              ext: [...task.ext, { d: task.req.d, r: task.req.r, by: `${task.req.by}, approved by ${me.n}` }],
              req: null,
            };
          }
          return task;
        });
        return { ...curr, tasks };
      });
    } else {
      log(`Rejected extension of ${t.t}`);
      mutateS((curr) => {
        const tasks = curr.tasks.map((task) => {
          if (task.id === taskId) {
            return { ...task, req: null };
          }
          return task;
        });
        return { ...curr, tasks };
      });
    }
    note(`Extension ${approved ? 'approved' : 'rejected'}: ${t.t}`, [
      me.id,
      t.req.uid || (S.users.find((u) => u.n === t.req.by) || {}).id,
    ]);
  };

  // Archive task
  const handleArchiveTask = () => {
    openConfirm(
      `Archive task ${t.t}? ${
        role === 'Admin' ? 'You can restore it from the Archive page.' : 'Only an admin can restore it.'
      }`,
      async () => {
        if (remoteMode) {
          try {
            await archiveRemoteTask(taskId);
          } catch (error) {
            toast(`Could not archive task: ${error.message}`);
            return;
          }
          log(`Archived task ${t.t}`);
          toast('Task archived');
          closeModal();
          return;
        }
        mutateS((curr) => {
          const archivedTask = curr.tasks.find((x) => x.id === taskId);
          const remainingTasks = curr.tasks.filter((x) => x.id !== taskId);
          return {
            ...curr,
            tasks: remainingTasks,
            arc: { ...curr.arc, t: [...curr.arc.t, archivedTask] },
          };
        });
        log(`Archived task ${t.t}`);
        toast('Task archived');
        closeModal();
      }
    );
  };

  // Render deadline info
  const renderDeadline = () => {
    const isLate = late(t);
    const effDate = eff(t);
    const isExtended = t.ext && t.ext.length > 0;
    const diffDays = dif(effDate, TD);

    return (
      <>
        {isExtended ? (
          <>
            <s className="ex">{fd(t.due)}</s> {fd(effDate)}{' '}
            <span className="p y">⇢ Extended +{dif(effDate, t.due)}d</span>
          </>
        ) : (
          fd(t.due)
        )}
        {isLate ? (
          <span className="p r"> ⚠ Overdue {dif(TD, effDate)}d</span>
        ) : !fin(t) && diffDays <= S.cfg.rd ? (
          <span className="p o"> ⏱ Due {diffDays ? `in ${diffDays}d` : 'today'}</span>
        ) : null}
      </>
    );
  };

  // Format comment text with @mention highlights, clickable links, and multiline support
  const renderCommentText = (txt) => {
    if (!txt) return null;
    const lines = txt.split('\n');
    return lines.map((line, lineIdx) => {
      const parts = line.split(/(https?:\/\/[^\s]+|@[A-Za-z]+)/g);
      return (
        <React.Fragment key={lineIdx}>
          {parts.map((part, i) => {
            if (/^https?:\/\/[^\s]+$/.test(part)) {
              return (
                <a
                  key={i}
                  href={part}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--ac)', textDecoration: 'underline' }}
                >
                  {part}
                </a>
              );
            }
            if (part.startsWith('@')) {
              const name = part.slice(1).toLowerCase();
              const matchesUser = S.users.some((u) => u.n.split(' ')[0].toLowerCase() === name);
              if (matchesUser) {
                return (
                  <b key={i} style={{ color: 'var(--ac)' }}>
                    {part}
                  </b>
                );
              }
            }
            return part;
          })}
          {lineIdx < lines.length - 1 && <br />}
        </React.Fragment>
      );
    });
  };

  return (
    <div>
      <p className="rw sp wr" style={{ alignItems: 'center' }}>
        <span>
          <Pill status={TL[t.s] || t.s} />
          {t.rec ? <span className="p b"> ↻ {t.rec}</span> : null}
          {t.acc === 'pending' ? <span className="p y"> Awaiting accept</span> : null}
          {t.acc === 'declined' ? <span className="p r"> Declined</span> : null}
          {isBlocked ? <span className="p r"> Blocked by {tn(t.dep)}</span> : null}{' '}
          <small>
            {pn(t.pr)} · {t.pri} priority · {t.est} h
          </small>
        </span>
        <span className="dirty-indicator saved">
          ✓ All changes saved
        </span>
      </p>

      {t.desc && <p>{t.desc}</p>}

      {t.lb && t.lb.length > 0 && (
        <p>
          {t.lb.map((label, i) => (
            <span key={i} className="p b" style={{ marginRight: '4px' }}>
              {label}
            </span>
          ))}
        </p>
      )}

      <p>
        <small>
          Start {fd(t.start)} · Deadline {renderDeadline()}
        </small>
      </p>

      {t.ext && t.ext.length > 0 && (
        <div>
          {t.ext.map((z, i) => (
            <p key={i}>
              <small>
                Extended to {fd(z.d)} · {z.r || 'No reason given'}
                {z.by ? ` · ${z.by}` : ''}
              </small>
            </p>
          ))}
        </div>
      )}

      <p>
        <small>
          Created by {un(t.cr)} · Assigned by {un(t.ab)}
          {t.cb ? ` · Completed by ${un(t.cb)}` : ''}
        </small>
      </p>

      {/* Pending acceptance buttons */}
      {t.acc === 'pending' && isMine && (
        <p>
          <button
            type="button"
            className="bt"
            onClick={() => handleAcceptTask(true)}
          >
            Accept task
          </button>{' '}
          <button
            type="button"
            className="bt d"
            onClick={() => handleAcceptTask(false)}
          >
            Decline
          </button>
        </p>
      )}

      {/* Status */}
      <label>Status</label>
      <select
        value={t.s}
        disabled={!isEditableByRole}
        onChange={(e) => handleUpdate('s', e.target.value)}
      >
        {TS.map((status) => (
          <option key={status} value={status}>
            {status}
          </option>
        ))}
      </select>

      {/* Assignee */}
      <label>Assignee</label>
      {can() && cap('assign') ? (
        <select
          value={t.a}
          onChange={(e) => handleUpdate('a', e.target.value)}
        >
          {S.users
            .filter((u) => (u.on && u.r !== 'CEO') || u.id === t.a)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.n} ({ld(u)}% booked)
              </option>
            ))}
        </select>
      ) : (
        <p>{un(t.a)}</p>
      )}

      {/* Extension section */}
      {t.req ? (
        canApr('t', t) ? (
          <div>
            <h4>Extension request</h4>
            <p>
              {t.req.by} asks to move the deadline to {fd(t.req.d)}. <small>{t.req.r}</small>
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
                Waiting for approval: {fd(t.req.d)} · {t.req.r}
              </small>
            </p>
          </div>
        )
      ) : late(t) && (role !== 'Employee' || t.a === me.id) ? (
        <div>
          <h4>Past deadline by {dif(TD, eff(t))} days</h4>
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

      {/* Subtasks */}
      <h4>
        Subtasks {t.sub && t.sub.length ? `(${t.sub.filter((x) => x.d).length}/${t.sub.length})` : ''}
      </h4>
      {t.sub && t.sub.length ? (
        t.sub.map((x, i) => (
          <label key={i} className="rl" style={{ margin: '2px 0' }}>
            <input
              type="checkbox"
              checked={Boolean(x.d)}
              disabled={!isEditableByRole}
              onChange={(e) => handleToggleSubtask(i, e.target.checked)}
            />
            <span>{x.t}</span>
          </label>
        ))
      ) : (
        <small>No subtasks yet.</small>
      )}

      {isEditableByRole && (
        <form onSubmit={handleAddSubtask} style={{ marginTop: '8px' }}>
          <label>Add a subtask</label>
          <div className="rw">
            <input
              type="text"
              required
              value={subtaskInput}
              onChange={(e) => setSubtaskInput(e.target.value)}
              placeholder="Subtask title"
              style={{ flex: 1 }}
            />
            <button type="submit" className="bt s">
              Add subtask
            </button>
          </div>
        </form>
      )}

      {/* Attachments */}
      <h4>Attachments</h4>
      {t.att && t.att.length ? (
        t.att.map((a, i) => (
          <p
            key={i}
            style={{ margin: '4px 0' }}
            role={a.id && remoteMode ? 'button' : undefined}
            tabIndex={a.id && remoteMode ? 0 : undefined}
            onClick={a.id && remoteMode ? () => handleAttachmentOpen(a) : undefined}
            onKeyDown={a.id && remoteMode ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                handleAttachmentOpen(a);
              }
            } : undefined}
          >
            📎 {a.n} <small>{a.k} · {a.u} · {a.w} (tap to preview)</small>
          </p>
        ))
      ) : (
        <small>No files attached.</small>
      )}

      {!remoteMode && (
        <p style={{ marginTop: '6px' }}>
          <small>File uploads are available when the workspace backend is connected.</small>
        </p>
      )}

      {isEditableByRole && (
        <div style={{ marginTop: '8px' }}>
          <label htmlFor={`task-attachment-${taskId}`}>Add a file (PDF, image, text, DOCX, or XLSX; max 20 MB)</label>
          <input
            id={`task-attachment-${taskId}`}
            type="file"
            accept="application/pdf,text/plain,image/png,image/jpeg,image/webp,.docx,.xlsx"
            disabled={uploading || !remoteMode}
            onChange={handleAttachmentUpload}
          />
          {uploading && (
            <div style={{ marginTop: '6px' }}>
              <small role="status">Uploading file… {uploadProgress}%</small>
              <div className="upload-progress-bar">
                <div className="upload-progress-fill" style={{ width: `${uploadProgress}%` }} />
              </div>
            </div>
          )}
          {!remoteMode && <small>Connect the workspace backend to enable private file uploads.</small>}
        </div>
      )}

      {/* Followers */}
      <h4>Followers ({(t.fo || []).length})</h4>
      <p>
        <small>{(t.fo || []).map(un).join(', ') || 'No followers yet'}</small>{' '}
        <button
          type="button"
          className="bt s"
          style={{ padding: '3px 10px' }}
          onClick={handleToggleFollow}
        >
          {(t.fo || []).includes(me.id) ? 'Unfollow' : 'Follow'}
        </button>
      </p>

      {/* Comments */}
      <h4>Comments</h4>
      {t.c && t.c.length ? (
        t.c.map((c, i) => (
          <div key={i} style={{ marginBottom: '10px', paddingBottom: '8px', borderBottom: '1px solid var(--ln)' }}>
            <div className="rw sp">
              <span>
                <b>{c[0]}</b> <small title={c[2]}>{timeAgo(c[2]) || c[2] || ''}{c[3] ? ' · edited' : ''}</small>
              </span>
              {cmOk(c) && (
                <span>
                  <button
                    type="button"
                    className="x"
                    style={{ fontSize: '12px', marginRight: '6px' }}
                    onClick={() => handleEditComment(i)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="x"
                    style={{ fontSize: '12px' }}
                    onClick={() => handleDeleteComment(i)}
                  >
                    Delete
                  </button>
                </span>
              )}
            </div>
            <div style={{ marginTop: '4px', fontSize: '13px' }}>
              {renderCommentText(c[1])}
            </div>
          </div>
        ))
      ) : (
        <small>No comments yet.</small>
      )}

      <form onSubmit={handleAddComment} style={{ marginTop: '8px' }}>
        <label>Add a comment. Type @ and a first name to mention someone</label>
        <div className="rw">
          <input
            type="text"
            required
            value={commentInput}
            onChange={(e) => handleCommentChange(e.target.value)}
            placeholder="Write a comment..."
            style={{ flex: 1 }}
          />
          <button type="submit" className="bt">
            Post comment
          </button>
        </div>
      </form>

      {/* History */}
      <h4>History</h4>
      {t.hs && t.hs.length ? (
        t.hs.slice(0, 8).map((h, i) => (
          <p key={i} style={{ margin: '2px 0' }}>
            <small>{h.t} · {h.u} · {h.m}</small>
          </p>
        ))
      ) : (
        <small>No changes yet.</small>
      )}

      {/* Bottom actions */}
      <p style={{ marginTop: '16px' }}>
        {canEditT(t) && (
          <button
            type="button"
            className="bt s"
            onClick={() => onEditTask && onEditTask(taskId)}
          >
            Edit details
          </button>
        )}{' '}
        {can() && (
          <button
            type="button"
            className="bt d"
            onClick={handleArchiveTask}
          >
            Archive task
          </button>
        )}
      </p>

      {/* Inline File Preview Modal */}
      {previewAttachment && (
        <div className="preview-backdrop" onClick={() => setPreviewAttachment(null)}>
          <div className="preview-container" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="preview-close"
              aria-label="Close preview"
              onClick={() => setPreviewAttachment(null)}
            >
              ✕
            </button>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--ln)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <b>{previewAttachment.name}</b>
              <a href={previewAttachment.url} download={previewAttachment.name} className="bt s" style={{ padding: '4px 10px', fontSize: '12px' }}>
                Download
              </a>
            </div>
            <div style={{ display: 'grid', placeItems: 'center', padding: '12px', overflow: 'auto', minWidth: '320px', minHeight: '240px' }}>
              {previewAttachment.isImage ? (
                <img src={previewAttachment.url} alt={previewAttachment.name} style={{ maxWidth: '100%', maxHeight: '75vh', objectFit: 'contain' }} />
              ) : previewAttachment.isPdf ? (
                <iframe src={previewAttachment.url} title={previewAttachment.name} style={{ width: '80vw', height: '75vh', border: 0 }} />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
