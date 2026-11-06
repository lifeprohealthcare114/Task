import { dt, fd, dif } from './dateUtils';
import { hl, PER } from './uiUtils';

export async function saveFile(n, data, onToast) {
  let d = null;
  try {
    d = window.claude ? await window.claude.use('downloads') : null;
  } catch {
    // Continue with the browser download fallback.
  }
  if (d) {
    try {
      await d.save({ filename: n, data });
      if (onToast) onToast('Saved ' + n);
    } catch (e) {
      if (!e || e.code !== 'declined') {
        if (onToast) onToast('Could not save the file');
      }
    }
    return;
  }
  try {
    const fn = n.replace(/[\\/:*?"<>|]/g, '-');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([data], {
        type: /\.pdf$/.test(fn)
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );
    a.download = fn;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    if (onToast) onToast('Downloaded ' + fn);
  } catch {
    if (onToast) onToast('Could not save the file');
  }
}

export const xl = async (n, sh, onToast) => {
  try {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    sh.forEach(([s, r]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(r), s.slice(0, 31)));
    await saveFile(n + '.xlsx', XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), onToast);
  } catch (e) {
    if (onToast) onToast('Excel export failed: ' + (e.message || e));
  }
};

export const pdf = async (n, ti, bl, onToast) => {
  try {
    const [{ jsPDF }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const d = new jsPDF();
    const c = (x) => String(x ?? '').replace(/[^ -~]/g, '-');
    d.setFontSize(15);
    d.text(c(ti), 14, 16);
    let y = 26;
    bl.forEach(([h, r]) => {
      if (y > 250) {
        d.addPage();
        y = 16;
      }
      d.setFontSize(11);
      d.text(c(h), 14, y);
      d.autoTable({
        startY: y + 3,
        head: [r[0].map(c)],
        body: r.slice(1).map((x) => x.map(c)),
        styles: { fontSize: 8 },
      });
      y = d.lastAutoTable.finalY + 10;
    });
    await saveFile(n + '.pdf', d.output('arraybuffer'), onToast);
  } catch (e) {
    if (onToast) onToast('PDF export failed: ' + (e.message || e));
  }
};

export const rpt = (u, S, Fl, helpers) => {
  const k = Fl.rr || 'q';
  const ps = PER[k][1]();
  const T = S.tasks.filter((t) =>
    t.s === 'Done' ? (t.cb || t.a) === u.id && t.done >= ps : t.a === u.id
  );
  const dn = T.filter((t) => t.s === 'Done');
  const ot = dn.filter((t) => t.done <= helpers.eff(t));
  const pj = S.projects.filter((p) => p.team.includes(u.id) || p.pm === u.id);
  const mg = S.projects.filter((p) => p.pm === u.id);
  const sb = T.reduce((a, t) => [a[0] + t.sub.filter((x) => x.d).length, a[1] + t.sub.length], [0, 0]);
  const cm = S.tasks.reduce(
    (a, t) => a + t.c.filter((c) => (c[4] ? c[4] === u.id : c[0] === u.n)).length,
    0
  );
  return {
    sum: [
      ['Name', u.n],
      ['Designation', u.g || '-'],
      ['Department', u.d],
      ['Role', u.r],
      ['Period', PER[k][0] + (k === 'all' ? '' : ' (from ' + fd(ps) + ')')],
      ['Tasks completed', dn.length],
      ['Completed on time', ot.length],
      ['Completed after deadline', dn.length - ot.length],
      ['On-time rate', dn.length ? Math.round((ot.length / dn.length) * 100) + '%' : '-'],
      ['Tasks still open', T.length - dn.length],
      ['Open and overdue', T.filter(helpers.late).length],
      ['Tasks that needed an extension', T.filter((t) => t.ext.length).length],
      ['Subtasks done', sb[0] + ' of ' + sb[1]],
      ['Comments written', cm],
      ['Projects involved', pj.length],
      ['Projects managed', mg.length + ' (' + mg.filter((p) => p.s === 'Completed').length + ' completed)'],
      ['Estimated hours of completed work', dn.reduce((a, t) => a + (t.est || 8), 0)],
    ],
    rows: [
      ['Task', 'Project', 'Priority', 'Start', 'Final deadline', 'Status', 'Completed on', 'On time', 'Extensions'],
      ...T.map((t) => [
        t.t,
        helpers.pn(t.pr),
        t.pri,
        fd(t.start),
        fd(helpers.eff(t)),
        t.s,
        t.done ? fd(t.done) : '-',
        t.s === 'Done' ? (t.done <= helpers.eff(t) ? 'Yes' : 'No') : '-',
        t.ext.length,
      ]),
    ],
  };
};

export const exPrj = (S, helpers, toast, log) => {
  if (!helpers.cap('export')) return;
  const TD = dt(0);
  xl(
    'Projects - ' + TD,
    [
      [
        'Projects',
        [
          ['Project', 'Manager', 'Start', 'Original deadline', 'Current deadline', 'Extensions', 'Status', 'Progress', 'Health', 'People'],
          ...helpers.vp().map((p) => [
            p.n,
            helpers.un(p.pm),
            fd(p.start),
            fd(p.due),
            fd(helpers.eff(p)),
            p.ext.length,
            p.s,
            p.p + '%',
            hl(p)[1],
            p.team.length,
          ]),
        ],
      ],
    ],
    toast
  );
  if (log) log('Exported the project list');
};

export const repX = (u, S, Fl, helpers, toast, log) => {
  if (!u || !helpers.cap('export') || !helpers.vr(u)) return;
  const TD = dt(0);
  const r = rpt(u, S, Fl, helpers);
  xl('Work report - ' + u.n + ' - ' + TD, [['Summary', r.sum], ['Tasks', r.rows]], toast);
  if (log) log('Downloaded the work report of ' + u.n);
};

export const repP = (u, S, Fl, helpers, toast, log) => {
  if (!u || !helpers.cap('export') || !helpers.vr(u)) return;
  const TD = dt(0);
  const r = rpt(u, S, Fl, helpers);
  pdf(
    'Work report - ' + u.n + ' - ' + TD,
    'Work report: ' + u.n + ' (' + S.cfg.co + ')',
    [
      ['Summary', [['Measure', 'Value'], ...r.sum]],
      ['Tasks', r.rows],
    ],
    toast
  );
  if (log) log('Downloaded the work report of ' + u.n + ' (PDF)');
};

export const repAll = (S, Fl, helpers, toast, log) => {
  if (!helpers.cap('export')) return;
  const TD = dt(0);
  const us = S.users.filter(helpers.vr);
  const ix = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11];
  const rs = us.map((u) => rpt(u, S, Fl, helpers).sum);
  xl(
    'All people - ' + TD,
    [
      [
        'People',
        [ix.map((i) => rs[0][i][0]), ...rs.map((s) => ix.map((i) => s[i][1]))],
      ],
    ],
    toast
  );
  if (log) log('Downloaded the all-people work report');
};

export const wkP = (S, helpers, toast) => {
  const TD = dt(0);
  const P = helpers.vp();
  const run = P.filter((p) => ['On going', 'In review', 'Delayed'].includes(p.s));
  const bad = [...P, ...helpers.vt()].filter(helpers.late);
  pdf(
    'Weekly summary - ' + TD,
    'Weekly summary - ' + S.cfg.co + ' - ' + TD,
    [
      [
        'Running projects',
        [
          ['Project', 'Manager', 'Progress', 'Deadline', 'Health'],
          ...run.map((p) => [p.n, helpers.un(p.pm), p.p + '%', fd(helpers.eff(p)), hl(p)[1]]),
        ],
      ],
      [
        'Past deadline',
        [
          ['Item', 'Owner', 'Days late'],
          ...bad.map((x) => [x.n || x.t, x.pm ? helpers.un(x.pm) : helpers.un(x.a), dif(TD, helpers.eff(x))]),
        ],
      ],
    ],
    toast
  );
};

export const logX = (m, S, toast, log) => {
  if (S.role !== 'Admin') return;
  const r = S.alog
    .filter((a) => a.ym === m)
    .map((a) => [a.t, a.u, a.m, a.b || '', a.a || '', a.dv || '']);
  xl(
    'Activity log - ' + m,
    [
      [
        m,
        [['When', 'Who', 'Action', 'Before', 'After', 'Device'], ...r],
      ],
    ],
    toast
  );
  if (log) log('Downloaded the activity log of ' + m);
};

export const logP = (m, S, toast, log) => {
  if (S.role !== 'Admin') return;
  const r = S.alog
    .filter((a) => a.ym === m)
    .map((a) => [a.t, a.u, a.m, a.b || '', a.a || '', a.dv || '']);
  pdf(
    'Activity log - ' + m,
    'Activity log ' + m + ' (' + S.cfg.co + ')',
    [
      [
        'Entries',
        [['When', 'Who', 'Action', 'Before', 'After', 'Device'], ...r],
      ],
    ],
    toast
  );
  if (log) log('Downloaded the activity log of ' + m + ' (PDF)');
};
