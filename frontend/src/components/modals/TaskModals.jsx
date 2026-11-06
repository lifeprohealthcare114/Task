import React from 'react';
import { useApp } from '../../hooks/useApp';
import FormBuilder from '../ui/FormBuilder';
import { ops } from '../../utils/uiUtils';
import { dt, TD, fd, eff, nw } from '../../utils/dateUtils';

export function NewTaskModal({ projectId, onClose }) {
  const { S, me, vp, vt, un, cap, ld, mutateS, log, note, toast } = useApp();

  const isEmp = !cap('assign');
  const openTasks = vt().filter((t) => t.s !== 'Done');

  const projectOptions = vp().map((p) => [p.id, p.n]);
  const assigneeOptions = S.users
    .filter((u) => u.on && u.r !== 'CEO')
    .map((u) => [u.id, `${u.n} (${ld(u)}% booked)`]);

  const dependencyOptions = [
    ['', 'None'],
    ...openTasks.map((t) => [t.id, t.t]),
  ];

  const repeatOptions = [
    ['', 'Does not repeat'],
    ['daily', 'Every day'],
    ['weekly', 'Every week'],
    ['monthly', 'Every month'],
  ];

  const handleSubmit = (v) => {
    if (v.due < v.start) {
      toast('The deadline must be after the start date');
      return;
    }
    if (!(+v.est > 0)) {
      toast('The estimate must be more than 0 hours');
      return;
    }
    const pr = +(projectId || v.pr);
    const a = isEmp ? me.id : +v.a;
    const q = S.projects.find((x) => x.id === pr);

    if (!q) {
      toast('Pick a project first');
      return;
    }

    if (v.due > eff(q)) {
      toast(
        `The task deadline is after the project deadline (${fd(
          eff(q)
        )}). Shorten it, or extend the project first.`
      );
      return;
    }

    const newTask = {
      id: Date.now(),
      t: v.t,
      desc: v.ds || '',
      pr,
      a,
      start: v.start,
      due: v.due,
      s: 'To do',
      pri: v.pri,
      p: 0,
      ext: [],
      c: [],
      sub: [],
      att: [],
      rec: v.rec || '',
      done: '',
      cr: me.id,
      ab: me.id,
      cb: 0,
      est: +v.est,
      lb: (v.lb || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      fo: [],
      dep: +v.dep || 0,
      hs: [{ t: nw(), u: me.n, m: 'Created' }],
      acc: a === me.id ? 'accepted' : 'pending',
    };

    mutateS((curr) => {
      let projects = curr.projects;
      const targetProj = curr.projects.find((p) => p.id === pr);
      if (targetProj) {
        projects = curr.projects.map((p) => {
          if (p.id === pr) {
            const team = p.team.includes(a) ? p.team : [...p.team, a];
            const s = p.s === 'Completed' ? 'On going' : p.s;
            return { ...p, team, s };
          }
          return p;
        });
      }

      const notif = [...curr.notif];
      if (a !== me.id) {
        const targetUser = curr.users.find((u) => u.id === a);
        if (targetUser && targetUser.n1 !== 0) {
          notif.unshift({ m: `New task for you: ${v.t}`, r: 0, to: a });
        }
      }

      return {
        ...curr,
        projects,
        tasks: [...curr.tasks, newTask],
        notif,
      };
    });

    log(`Created task ${v.t}`);
    note(`Task created: ${v.t}`);

    const targetUser = S.users.find((u) => u.id === a);
    if (targetUser) {
      const workload = ld(targetUser);
      if (workload > 100) {
        toast(`${un(a)} is now at ${workload}% of weekly capacity`);
      }
    }

    if (onClose) onClose();
  };

  const fields = [
    ['Title', 't', 'text'],
    ['Description', 'ds', 'text?'],
    ...(projectId ? [] : [['Project', 'pr', 'select', projectOptions]]),
    ...(isEmp ? [] : [['Assignee', 'a', 'select', assigneeOptions, me.id]]),
    ['Start date', 'start', 'date', TD],
    ['Deadline', 'due', 'date', dt(7)],
    ['Estimated hours', 'est', 'number', '4'],
    ['Priority', 'pri', 'select', ops(['High', 'Medium', 'Low'])],
    ['Labels, separated by commas', 'lb', 'text?'],
    ['Waits for another task', 'dep', 'select', dependencyOptions],
    ['Repeats', 'rec', 'select', repeatOptions],
  ];

  return (
    <FormBuilder
      fields={fields}
      submitText="Create task"
      onSubmit={handleSubmit}
    />
  );
}

export function EditTaskModal({ taskId, onClose }) {
  const { S, role, canEditT, mutateS, log, toast } = useApp();
  const t = S.tasks.find((x) => x.id === taskId);
  if (!t || !canEditT(t)) return null;

  const isAdmin = role === 'Admin';

  const dpc = (x, targetId) => {
    let c = x;
    let n = 0;
    while (c && n++ < 50) {
      if (c.id === targetId) return true;
      c = S.tasks.find((y) => y.id === c.dep);
    }
    return false;
  };

  const dependencyOptions = [
    ['', 'None'],
    ...S.tasks
      .filter((x) => x.id !== taskId && x.s !== 'Done' && !dpc(x, taskId))
      .map((x) => [x.id, x.t]),
  ];

  const repeatOptions = [
    ['', 'Does not repeat'],
    ['daily', 'Every day'],
    ['weekly', 'Every week'],
    ['monthly', 'Every month'],
  ];

  const handleSubmit = (v) => {
    if (!(+v.est > 0)) {
      toast('The estimate must be more than 0 hours');
      return;
    }
    if (isAdmin && v.due < v.start) {
      toast('The deadline must be after the start date');
      return;
    }
    const q = S.projects.find((x) => x.id === t.pr);
    if (isAdmin && q && v.due !== t.due && v.due > eff(q)) {
      toast(`The task deadline is after the project deadline (${fd(eff(q))})`);
      return;
    }

    const changes = [];
    if (v.t !== t.t) changes.push('title');
    if (+v.est !== t.est) changes.push(`hours ${t.est} to ${v.est}`);
    if (v.pri !== t.pri) changes.push(`priority ${t.pri} to ${v.pri}`);
    if (isAdmin && (v.due !== t.due || v.start !== t.start)) changes.push('dates');

    mutateS((curr) => {
      const tasks = curr.tasks.map((task) => {
        if (task.id === taskId) {
          const updated = {
            ...task,
            t: v.t,
            desc: v.ds || '',
            est: +v.est,
            pri: v.pri,
            lb: (v.lb || '')
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean),
            dep: +v.dep || 0,
            rec: v.rec || '',
            hs: [
              {
                t: nw(),
                u: curr.me ? curr.me.n : 'Admin',
                m: `Edited task details${changes.length ? ` (${changes.join(', ')})` : ''}`,
              },
              ...task.hs,
            ],
          };
          if (isAdmin) {
            updated.start = v.start;
            updated.due = v.due;
          }
          return updated;
        }
        return task;
      });
      return { ...curr, tasks };
    });

    log(`Edited task ${t.t}`);
    toast('Task updated');
    if (onClose) onClose();
  };

  const fields = [
    ['Title', 't', 'text', t.t],
    ['Description', 'ds', 'text?', t.desc],
    ['Estimated hours', 'est', 'number', t.est],
    ['Priority', 'pri', 'select', ops(['High', 'Medium', 'Low']), t.pri],
    ['Labels, separated by commas', 'lb', 'text?', (t.lb || []).join(', ')],
    ['Waits for another task', 'dep', 'select', dependencyOptions, t.dep || ''],
    ['Repeats', 'rec', 'select', repeatOptions, t.rec || ''],
    ...(isAdmin
      ? [
          ['Start date', 'start', 'date', t.start],
          ['Original deadline', 'due', 'date', t.due],
        ]
      : []),
  ];

  return (
    <FormBuilder
      fields={fields}
      submitText="Save changes"
      onSubmit={handleSubmit}
    />
  );
}
