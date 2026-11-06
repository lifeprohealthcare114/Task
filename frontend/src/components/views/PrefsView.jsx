import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import FormBuilder from '../ui/FormBuilder';
import { isDark } from '../../utils/uiUtils';

export default function PrefsView() {
  const {
    state,
    mutateS,
    log,
    toast,
    logoutUser,
    resetAllData,
    openConfirm,
    un,
  } = useApp();
  const { openWiz } = useWorkspaceModals();
  const S = state.S;
  const me = state.me;
  const role = state.role;
  const isAdmin = role === 'Admin';

  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = typeof window !== 'undefined'
        ? window.localStorage.getItem(`orvexa.theme.${me.id}`)
        : null;
      if (saved === 'dark' || saved === 'light') return saved === 'dark';
    } catch {
      // Fall back to the current browser theme if storage is unavailable.
    }
    return me.th ? me.th === 'dark' : isDark();
  });

  const handleDarkModeChange = (e) => {
    const isChecked = e.target.checked;
    setDarkMode(isChecked);
    const theme = isChecked ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(`orvexa.theme.${me.id}`, theme);
    } catch {
      toast('Theme changed for this session; browser storage is unavailable');
    }
    mutateS((curr) => ({
      ...curr,
      users: curr.users.map((user) => user.id === me.id ? { ...user, th: theme } : user),
    }));
  };

  const setAc = (c) => {
    mutateS((curr) => ({
      ...curr,
      users: curr.users.map((u) => (u.id === me.id ? { ...u, ac: c } : u)),
    }));
    const rs = document.documentElement.style;
    rs.setProperty('--ac', c);
    rs.setProperty('--sb', c);
  };

  const handleProfileSubmit = (vals) => {
    mutateS((curr) => {
      let nextCo = curr.cfg.co;
      if (isAdmin && vals.co) nextCo = vals.co;

      const nextUsers = curr.users.map((u) => {
        if (u.id === me.id) {
          return { ...u, n: vals.me || u.n };
        }
        return u;
      });

      return {
        ...curr,
        cfg: { ...curr.cfg, co: nextCo },
        users: nextUsers,
      };
    });

    if (vals.me !== me.n) {
      log('Changed own name', null, me.n, vals.me);
    }
    toast('Settings saved');
  };

  const handlePasswordSubmit = (vals) => {
    if (vals.o !== me.pw) {
      toast('Current password is incorrect');
      return false;
    }
    if ((vals.n || '').length < 6) {
      toast('Use at least 6 characters');
      return false;
    }
    if (vals.n === me.pw) {
      toast('Choose a password different from the current one');
      return false;
    }

    mutateS((curr) => ({
      ...curr,
      users: curr.users.map((u) =>
        u.id === me.id ? { ...u, pw: vals.n, must: 0 } : u
      ),
    }));
    log('Changed own password');
    toast('Password updated');
  };

  const handleLogoUpload = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type) || f.size > 300000) {
      toast('Use an image under 300 KB');
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      mutateS((curr) => ({
        ...curr,
        cfg: { ...curr.cfg, logo: r.result },
      }));
      toast('Logo added');
    };
    r.readAsDataURL(f);
  };

  const removeLogo = () => {
    mutateS((curr) => ({
      ...curr,
      cfg: { ...curr.cfg, logo: '' },
    }));
    toast('Logo removed');
  };

  const addOrg = (k, val) => {
    if (!isAdmin) return;
    const v = (val || '').trim();
    if (!v) return;
    const list = S.cfg[k] || [];
    if (list.some((x) => x.toLowerCase() === v.toLowerCase())) {
      toast('That name already exists');
      return false;
    }
    mutateS((curr) => ({
      ...curr,
      cfg: {
        ...curr.cfg,
        [k]: [...(curr.cfg[k] || []), v],
      },
    }));
    log(`Added ${k === 'dep' ? 'department ' : 'designation '} ${v}`);
    toast('Added: ' + v);
  };

  const rmOrg = (k, idx) => {
    if (!isAdmin) return;
    const list = S.cfg[k] || [];
    const item = list[idx];
    const n = (S.users || []).filter((u) => u[k === 'dep' ? 'd' : 'g'] === item).length;
    if (n) {
      toast(`${n} ${n > 1 ? 'people use' : 'person uses'} ${item}. Move them first.`);
      return;
    }
    mutateS((curr) => {
      const nextList = [...curr.cfg[k]];
      nextList.splice(idx, 1);
      const nextDh = { ...curr.cfg.dh };
      if (k === 'dep') delete nextDh[item];

      return {
        ...curr,
        cfg: {
          ...curr.cfg,
          [k]: nextList,
          dh: nextDh,
        },
      };
    });
    toast('Removed: ' + item);
  };

  const setHead = (deptIndex, userId) => {
    if (!isAdmin) return;
    const dept = S.cfg.dep[deptIndex];
    const oldHead = S.cfg.dh[dept];
    const newHeadId = Number(userId) || 0;

    mutateS((curr) => ({
      ...curr,
      cfg: {
        ...curr.cfg,
        dh: {
          ...curr.cfg.dh,
          [dept]: newHeadId,
        },
      },
    }));

    log(
      'Head of ' + dept,
      null,
      oldHead ? un(oldHead) : 'none',
      newHeadId ? un(newHeadId) : 'none'
    );
  };

  const profileFields = [
    ...(isAdmin ? [{ label: 'Company name', name: 'co', type: 'text', defaultVal: S.cfg.co }] : []),
    { label: 'Your name', name: 'me', type: 'text', defaultVal: me.n, required: true },
  ];

  const passwordFields = [
    { label: 'Current password', name: 'o', type: 'password', required: true },
    { label: 'New password (min 6 characters)', name: 'n', type: 'password', required: true },
  ];

  const colors = ['#4a4cff', '#0f9d8a', '#e0527a', '#f08a24', '#2b2d42'];

  return (
    <div className="g2">
      {/* Profile & Accent Color */}
      <div className="cd">
        <b>{isAdmin ? 'Company and profile' : 'Profile'}</b>
        <FormBuilder
          fields={profileFields}
          submitLabel="Save changes"
          onSubmit={handleProfileSubmit}
        />
        <label style={{ marginTop: '12px', display: 'block' }}>My accent colour</label>
        <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              className="sw"
              aria-label={`Use accent colour ${c}`}
              style={{ background: c, padding: 0 }}
              onClick={() => setAc(c)}
            />
          ))}
        </div>
      </div>

      {/* Preferences & Notifications */}
      <div className="cd">
        <b>Preferences</b>
        <p>
          <label className="rl">
            <input
              type="checkbox"
              checked={darkMode}
              onChange={handleDarkModeChange}
            />
            Dark mode
          </label>
          <label className="rl">
            <input
              type="checkbox"
              checked={me.n1 !== 0}
              onChange={(e) => {
                const val = e.target.checked ? 1 : 0;
                mutateS((curr) => ({
                  ...curr,
                  users: curr.users.map((u) => (u.id === me.id ? { ...u, n1: val } : u)),
                }));
              }}
            />
            Notify me when a task is assigned
          </label>
          <label className="rl">
            <input
              type="checkbox"
              checked={me.n2 !== 0}
              onChange={(e) => {
                const val = e.target.checked ? 1 : 0;
                mutateS((curr) => ({
                  ...curr,
                  users: curr.users.map((u) => (u.id === me.id ? { ...u, n2: val } : u)),
                }));
              }}
            />
            Notify me about due dates
          </label>

          {isAdmin && (
            <>
              <label style={{ marginTop: '8px', display: 'block' }}>
                Remind everyone this many days before a deadline
              </label>
              <input
                type="number"
                min="1"
                max="14"
                value={S.cfg.rd}
                onChange={(e) => {
                  const val = Math.min(14, Math.max(1, Math.round(+e.target.value) || 3));
                  mutateS((curr) => ({
                    ...curr,
                    cfg: { ...curr.cfg, rd: val },
                  }));
                  toast('Reminder window saved');
                }}
              />
              <label className="rl" style={{ marginTop: '8px' }}>
                <input
                  type="checkbox"
                  checked={!!S.cfg.demo}
                  onChange={(e) => {
                    const val = e.target.checked ? 1 : 0;
                    mutateS((curr) => ({
                      ...curr,
                      cfg: { ...curr.cfg, demo: val },
                    }));
                  }}
                />
                Show demo accounts on the login page
              </label>
            </>
          )}
        </p>

        <div style={{ marginTop: '16px' }}>
          <button className="bt s" onClick={logoutUser}>
            Sign out
          </button>
          {isAdmin && (
            <>
              {' '}
              <button
                className="bt d"
                onClick={() => {
                  openConfirm(
                    'Reset all demo data? Everything you changed will be lost.',
                    () => resetAllData()
                  );
                }}
              >
                Reset demo data
              </button>
            </>
          )}
        </div>
      </div>

      {/* Change Password */}
      <div className="cd">
        <b>Change my password</b>
        <FormBuilder
          fields={passwordFields}
          submitLabel="Update password"
          onSubmit={handlePasswordSubmit}
        />
      </div>

      {/* Admin Branding & Structure */}
      {isAdmin && (
        <>
          <div className="cd">
            <b>Branding and setup</b>
            <p>
              <small>
                Logo and colour appear in the sidebar, the browser tab and exported files.
              </small>
            </p>
            <label>Logo (image under 300 KB)</label>
            <input type="file" accept="image/*" onChange={handleLogoUpload} />
            {S.cfg.logo ? (
              <p>
                <button className="bt s" onClick={removeLogo}>
                  Remove logo
                </button>
              </p>
            ) : null}
            <p style={{ marginTop: '12px' }}>
              <button
                className="bt s"
                onClick={() => {
                  mutateS((curr) => ({
                    ...curr,
                    cfg: { ...curr.cfg, setup: 0 },
                  }));
                  if (openWiz) openWiz(1);
                }}
              >
                Run company setup again
              </button>
            </p>
          </div>

          {/* Departments */}
          <div className="cd">
            <b>Departments</b>
            <p>
              {(S.cfg.dep || []).map((x, i) => (
                <span
                  key={i}
                  className="p b"
                  style={{ margin: '3px', display: 'inline-block' }}
                >
                  {x}{' '}
                  <button
                    className="x"
                    style={{ fontSize: '12px' }}
                    aria-label={`Remove ${x}`}
                    onClick={() => rmOrg('dep', i)}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </p>
            <FormBuilder
              fields={[{ label: 'New department', name: 'v', type: 'text', required: true }]}
              submitLabel="Add"
              onSubmit={(v) => addOrg('dep', v.v)}
            />
          </div>

          {/* Designations */}
          <div className="cd">
            <b>Designations</b>
            <p>
              {(S.cfg.des || []).map((x, i) => (
                <span
                  key={i}
                  className="p b"
                  style={{ margin: '3px', display: 'inline-block' }}
                >
                  {x}{' '}
                  <button
                    className="x"
                    style={{ fontSize: '12px' }}
                    aria-label={`Remove ${x}`}
                    onClick={() => rmOrg('des', i)}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </p>
            <FormBuilder
              fields={[{ label: 'New designation', name: 'v', type: 'text', required: true }]}
              submitLabel="Add"
              onSubmit={(v) => addOrg('des', v.v)}
            />
          </div>

          {/* Department heads */}
          <div className="cd">
            <b>Department heads</b>
            <br />
            <small>
              A manager sees only the projects and people of their own department and the ones
              they head. Admin and CEO see everything.
            </small>
            {(S.cfg.dep || []).map((d, i) => (
              <p
                key={d}
                className="rw sp"
                style={{ margin: '8px 0 0' }}
              >
                <span>{d}</span>
                <select
                  value={S.cfg.dh[d] || ''}
                  onChange={(e) => setHead(i, e.target.value)}
                >
                  <option value="">No head</option>
                  {(S.users || [])
                    .filter((u) => u.r === 'Manager' || u.r === 'Admin')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.n}
                      </option>
                    ))}
                </select>
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
