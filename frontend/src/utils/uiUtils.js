import { dt, dif, eff, late } from './dateUtils';

export const ST = ['Not started', 'On going', 'On hold', 'In review', 'Completed'];
export const TS = ['To do', 'In progress', 'In review', 'Done'];
export const TL = { 'To do': 'To do', 'In progress': 'In progress', 'In review': 'In review', Done: 'Done' };
export const PC = {
  Completed: 'g',
  Done: 'g',
  'On hold': 'y',
  'In review': 'r',
  'Not started': 'o',
  'To do': 'o',
  'On going': 'b',
  'In progress': 'b',
};
export const COL = ['#a5a8ff', '#4a4cff', '#f0524f', '#12a57f'];
export const IC = { g: '✓', y: '⏸', r: '⚠', o: '○', b: '▶' };
export const PI = { High: '▲', Medium: '●', Low: '▽' };

export const NAV = [
  ['exec', 'Executive view', 'M3 17l6-6 4 4 8-8M15 7h6v6', 'C'],
  ['overview', 'Overview', 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', 'AMEC'],
  ['projects', 'Projects', 'M3 7h18v13H3zM9 7V4h6v3', 'AMEC'],
  ['tasks', 'Tasks', 'M9 6h12M9 12h12M9 18h12M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17', 'AMEC'],
  ['calendar', 'Calendar', 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4', 'AMEC'],
  ['analytics', 'Analytics', 'M4 20V10M10 20V4M16 20v-8M22 20H2', 'AMC'],
  ['resources', 'Resources', 'M12 4a2 2 0 100 4 2 2 0 000-4zM5 16a2 2 0 100 4 2 2 0 000-4zM19 16a2 2 0 100 4 2 2 0 000-4zM12 8v4M12 12H5v4M12 12h7v4', 'AMC'],
  ['dept', 'Department', 'M3 21V8l9-5 9 5v13zM9 21v-6h6v6', 'AMC'],
  ['reports', 'Reports', 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6', 'AMC'],
  ['users', 'Users', 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21v-1a6 6 0 0112 0v1M17 4a4 4 0 010 7M22 21v-1a5 5 0 00-4-5', 'AMEC'],
  ['roles', 'Roles and access', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'A'],
  ['archive', 'Archive', 'M3 7h18v4H3zM5 11v9h14v-9M10 15h4', 'A'],
  ['activity', 'Activity log', 'M4 6h16M4 12h16M4 18h10', 'A'],
  ['prefs', 'Settings', 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2', 'AMEC'],
];

export const ops = (a) => a.map((x) => [x, x]);

export const DEFAULT_ROLE_PERMISSIONS = {
  CEO: {
    pg: ['exec', 'projects', 'tasks', 'calendar', 'analytics', 'resources', 'dept', 'reports', 'users'],
    cp: ['export', 'approve'],
  },
  Manager: {
    pg: ['projects', 'tasks', 'calendar', 'analytics', 'resources', 'dept', 'reports', 'users'],
    cp: ['newproj', 'assign', 'export', 'approve'],
  },
  Employee: {
    pg: ['projects', 'tasks', 'calendar', 'users'],
    cp: [],
  },
};

const AVATAR_PALETTE = [
  '#4a4cff', '#0a7a5c', '#8a6300', '#c4302d',
  '#a34fd6', '#2563eb', '#0891b2', '#059669',
  '#d97706', '#dc2626', '#7c3aed', '#db2777'
];

export const avatarBg = (id, name = '') => {
  const str = `${id || ''}-${name || ''}`;
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % AVATAR_PALETTE.length;
  return AVATAR_PALETTE[index];
};

export const hl = (p) => {
  if (p.s === 'Completed') return ['g', 'Done'];
  if (late(p)) return ['r', 'At risk'];
  const TD = dt(0);
  const u = Math.max(0, Math.min(100, (dif(TD, p.start) / Math.max(1, dif(eff(p), p.start))) * 100));
  const g = u - p.p;
  return g <= 10 ? ['g', 'On track'] : g <= 30 ? ['y', 'Watch'] : ['r', 'At risk'];
};

export const dv = () => {
  if (typeof navigator === 'undefined') return 'Browser on Desktop';
  const u = navigator.userAgent || '';
  return (
    (/Edg\//.test(u)
      ? 'Edge'
      : /Chrome\//.test(u)
      ? 'Chrome'
      : /Firefox\//.test(u)
      ? 'Firefox'
      : /Safari\//.test(u)
      ? 'Safari'
      : 'Browser') +
    ' on ' +
    (/Android/.test(u)
      ? 'Android'
      : /iPhone|iPad/.test(u)
      ? 'iOS'
      : /Windows/.test(u)
      ? 'Windows'
      : /Mac/.test(u)
      ? 'Mac'
      : /Linux/.test(u)
      ? 'Linux'
      : 'unknown device')
  );
};

export const isDark = () => {
  if (typeof document === 'undefined') return false;
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
};

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const PER = {
  month: ['This month', () => dt(0).slice(0, 8) + '01'],
  q: ['Last 3 months', () => dt(-90)],
  year: ['This year', () => dt(0).slice(0, 4) + '-01-01'],
  all: ['All time', () => '0000-00-00'],
};
