import React from 'react';
import { useApp } from '../../hooks/useApp';
import FormBuilder from '../ui/FormBuilder';
import { ST, ops } from '../../utils/uiUtils';
import { dt, TD, fd, eff, fin } from '../../utils/dateUtils';

export function NewProjectModal({ onClose }) {
  const { S, me, role, mutateS, log, note, toast } = useApp();

  const managerOptions = (
    role === 'Admin'
      ? S.users.filter((u) => u.on && (u.r === 'Manager' || u.r === 'Admin'))
      : [me]
  ).map((u) => [u.id, u.n]);

  const statusOptions = ops(ST.filter((x) => x !== 'Completed'));

  const handleSubmit = (v) => {
    if (v.due < v.start) {
      toast('The deadline must be after the start date');
      return;
    }
    const newProj = {
      id: Date.now(),
      n: v.n,
      pm: +v.pm,
      start: v.start,
      due: v.due,
      s: v.s,
      p: v.s === 'Completed' ? 100 : 0,
      team: [],
      ext: [],
      req: null,
      desc: v.ds || '',
      client: v.cn || '',
      ms: [],
    };
    mutateS((curr) => ({
      ...curr,
      projects: [...curr.projects, newProj],
    }));
    log(`Created project ${v.n}`);
    note(`Project created: ${v.n}`);
    if (onClose) onClose();
  };

  return (
    <FormBuilder
      fields={[
        ['Project name', 'n', 'text'],
        ['Client', 'cn', 'text?'],
        ['Description', 'ds', 'text?'],
        ['Manager', 'pm', 'select', managerOptions, me.id],
        ['Start date', 'start', 'date', TD],
        ['Deadline', 'due', 'date', dt(30)],
        ['Status', 's', 'select', statusOptions],
      ]}
      submitText="Create project"
      onSubmit={handleSubmit}
    />
  );
}

export function EditProjectModal({ projectId, onClose }) {
  const { S, role, un, mutateS, log, toast } = useApp();
  const p = S.projects.find((x) => x.id === projectId);
  if (!p) return null;

  const isAdmin = role === 'Admin';
  const managerOptions = S.users
    .filter((u) => (u.on && (u.r === 'Manager' || u.r === 'Admin')) || u.id === p.pm)
    .map((u) => [u.id, u.n]);

  const handleSubmit = (v) => {
    if (isAdmin && v.due < v.start) {
      toast('The deadline must be after the start date');
      return;
    }
    if (isAdmin && v.due !== p.due) {
      const maxTaskDue = S.tasks
        .filter((t) => t.pr === projectId && !fin(t))
        .reduce((a, t) => (eff(t) > a ? eff(t) : a), '');
      const newEffective = p.ext.length ? eff(p) : v.due;
      if (maxTaskDue && newEffective < maxTaskDue) {
        toast(`An open task ends on ${fd(maxTaskDue)}, after this deadline. Move that task first.`);
        return;
      }
    }

    if (isAdmin) {
      if (+v.pm !== p.pm) {
        log(`${p.n}: project manager`, null, un(p.pm), un(+v.pm));
      }
      if (v.due !== p.due || v.start !== p.start) {
        log(`${p.n}: dates`, null, `${fd(p.start)} to ${fd(p.due)}`, `${fd(v.start)} to ${fd(v.due)}`);
      }
    }

    mutateS((curr) => {
      const projects = curr.projects.map((item) => {
        if (item.id === projectId) {
          const updated = {
            ...item,
            n: v.n,
            client: v.cn || '',
            desc: v.ds || '',
          };
          if (isAdmin) {
            updated.pm = +v.pm;
            updated.start = v.start;
            updated.due = v.due;
          }
          return updated;
        }
        return item;
      });
      return { ...curr, projects };
    });

    log(`Edited project ${v.n}`);
    toast('Project updated');
    if (onClose) onClose();
  };

  const fields = [
    ['Project name', 'n', 'text', p.n],
    ['Client', 'cn', 'text?', p.client],
    ['Description', 'ds', 'text?', p.desc],
    ...(isAdmin
      ? [
          ['Manager', 'pm', 'select', managerOptions, p.pm],
          ['Start date', 'start', 'date', p.start],
          ['Original deadline', 'due', 'date', p.due],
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
