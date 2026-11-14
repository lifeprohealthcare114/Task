export const dt = (n = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const TD = dt(0);

export const fd = (d) => {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, m, day] = d.split('-').map(Number);
    const date = new Date(y, m - 1, day);
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const hm = (m) => Math.floor(m / 60) + 'h ' + (m % 60) + 'm';

export const nw = () =>
  new Date().toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export const timeAgo = (dateOrStr) => {
  if (!dateOrStr) return '';
  const date = typeof dateOrStr === 'number' ? new Date(dateOrStr) : new Date(dateOrStr);
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (Number.isNaN(seconds) || seconds < 0) return 'just now';
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return fd(dateOrStr);
};

export const parseLocalDate = (d) => {
  if (!d) return new Date();
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, m, day] = d.split('-').map(Number);
    return new Date(y, m - 1, day, 0, 0, 0, 0);
  }
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};

export const dif = (a, b) => {
  const da = parseLocalDate(a);
  const db = parseLocalDate(b);
  return Math.round((da.getTime() - db.getTime()) / 864e5);
};

export const eff = (x) => (x && x.ext && x.ext.length ? x.ext[x.ext.length - 1].d : x ? x.due : '');

export const fin = (x) => x && (x.s === 'Done' || x.s === 'Completed');

export const late = (x) => !fin(x) && Boolean(eff(x)) && eff(x) < dt(0);

export const nx = (d, r) => {
  if (!d) return '';
  const [y, m, dd] = d.split('-').map(Number);
  if (r === 'monthly') {
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(dd, dim))).toISOString().slice(0, 10);
  }
  return new Date(Date.UTC(y, m - 1, dd + (r === 'daily' ? 1 : 7))).toISOString().slice(0, 10);
};

export const nxF = (d, r) => {
  let x = nx(d, r);
  let n = 0;
  const today = dt(0);
  while (x < today && n++ < 400) {
    x = nx(x, r);
  }
  return x;
};
