export const dt = (n = 0) =>
  new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export const TD = dt(0);

export const fd = (d) => {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export const hm = (m) => Math.floor(m / 60) + 'h ' + (m % 60) + 'm';

export const nw = () =>
  new Date().toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

export const dif = (a, b) => Math.round((new Date(a) - new Date(b)) / 864e5);

export const eff = (x) => (x && x.ext && x.ext.length ? x.ext[x.ext.length - 1].d : x ? x.due : '');

export const fin = (x) => x && (x.s === 'Done' || x.s === 'Completed');

export const late = (x) => !fin(x) && eff(x) < dt(0);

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
