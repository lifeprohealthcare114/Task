import { dt, dif, eff, fin } from './dateUtils';

export const genPassword = (length = 18) => {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) {
    throw new Error('Secure password generation requires a secure browser context');
  }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*+-_';
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  const password = [];
  const bytes = new Uint8Array(Math.max(32, length * 2));
  while (password.length < length) {
    cryptoApi.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < limit) password.push(alphabet[byte % alphabet.length]);
      if (password.length === length) break;
    }
  }
  return password.join('');
};

export const checkReminders = (S, helpers, onAddNotif, onToast) => {
  if (!S || !S.me || S.me.n2 === 0) return;
  const TD = dt(0);
  const mine = (x) =>
    S.role === 'Employee'
      ? x.a === S.me.id
      : S.role === 'Manager'
      ? x.pm
        ? helpers.vis(x)
        : helpers.vis(S.projects.find((p) => p.id === x.pr) || { pm: 0, team: [] })
      : 1;
  const s = [];
  [...S.projects, ...S.tasks]
    .filter((x) => !fin(x) && mine(x))
    .forEach((x) => {
      const d = dif(eff(x), TD);
      const w = x.n || x.t;
      if (d < 0) s.push(w + ' is ' + -d + ' day' + (d < -1 ? 's' : '') + ' past its deadline');
      else if (d <= S.cfg.rd) s.push(w + (d ? ' is due in ' + d + ' day' + (d > 1 ? 's' : '') : ' is due today'));
    });
  const nw2 = s.filter((m) => !S.notif.some((n) => n.to === S.me.id && n.m === 'Reminder: ' + m && n.d === TD));
  nw2.forEach((m) => {
    if (onAddNotif) onAddNotif({ m: 'Reminder: ' + m, r: 0, to: S.me.id, d: TD });
  });
  if (nw2.length && onToast) onToast(nw2.length + ' reminder' + (nw2.length > 1 ? 's' : '') + ' in your notifications');
};
