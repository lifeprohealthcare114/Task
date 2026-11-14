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
    remoteMode,
    changeRemotePassword,
    updateRemoteProfile,
    updateRemoteSettings,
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

  const handleThemeToggle = (enableDark) => {
    setDarkMode(enableDark);
    const theme = enableDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(`orvexa.theme.${me.id}`, theme);
    } catch {
      toast('Theme changed for this session; browser storage is unavailable');
    }
    if (remoteMode) {
      updateRemoteProfile({ theme }).catch((error) => toast(`Could not save theme: ${error.message}`));
    } else {
      mutateS((curr) => ({
        ...curr,
        users: curr.users.map((user) => user.id === me.id ? { ...user, th: theme } : user),
      }));
    }
  };

  const setAc = (c) => {
    if (remoteMode) {
      updateRemoteProfile({ accentColor: c }).catch((error) => toast(`Could not save accent color: ${error.message}`));
    } else {
      mutateS((curr) => ({
        ...curr,
        users: curr.users.map((u) => (u.id === me.id ? { ...u, ac: c } : u)),
      }));
    }
    const rs = document.documentElement.style;
    rs.setProperty('--ac', c);
    rs.setProperty('--sb', c);
  };

  const handleProfileSubmit = async (vals) => {
    if (remoteMode) {
      try {
        if (vals.me !== me.n) await updateRemoteProfile({ displayName: vals.me || me.n });
        if (isAdmin && vals.co && vals.co !== S.cfg.co) {
          await updateRemoteSettings({ companyName: vals.co });
        }
        if (vals.me !== me.n) log('Changed own name', null, me.n, vals.me);
        toast('Settings saved');
      } catch (error) {
        toast(`Could not save profile: ${error.message}`);
        return false;
      }
      return;
    }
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

  const handlePasswordSubmit = async (vals) => {
    if (remoteMode) {
      if ((vals.n || '').length < 12) {
        toast('Use at least 12 characters for your password');
        return false;
      }
      if (vals.n !== vals.b) {
        toast('The new passwords do not match');
        return false;
      }
      try {
        await changeRemotePassword(vals.n);
        toast('Password updated');
      } catch (error) {
        toast(`Could not update password: ${error.message}`);
        return false;
      }
      return;
    }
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
    r.onload = async () => {
      if (remoteMode) {
        try {
          await updateRemoteSettings({ logo: r.result });
          toast('Logo added');
        } catch (error) {
          toast(`Could not save logo: ${error.message}`);
        }
      } else {
        mutateS((curr) => ({ ...curr, cfg: { ...curr.cfg, logo: r.result } }));
        toast('Logo added');
      }
    };
    r.readAsDataURL(f);
  };

  const removeLogo = async () => {
    if (remoteMode) {
      try {
        await updateRemoteSettings({ logo: '' });
        toast('Logo removed');
      } catch (error) {
        toast(`Could not remove logo: ${error.message}`);
      }
      return;
    }
    mutateS((curr) => ({ ...curr, cfg: { ...curr.cfg, logo: '' } }));
    toast('Logo removed');
  };

  const addOrg = async (k, val) => {
    if (!isAdmin) return;
    const v = (val || '').trim();
    if (!v) return;
    const list = S.cfg[k] || [];
    if (list.some((x) => x.toLowerCase() === v.toLowerCase())) {
      toast('That name already exists');
      return false;
    }
    const nextList = [...list, v];
    if (remoteMode) {
      try {
        await updateRemoteSettings({ [k === 'dep' ? 'departments' : 'designations']: nextList });
        log(`Added ${k === 'dep' ? 'department ' : 'designation '} ${v}`);
        toast('Added: ' + v);
      } catch (error) {
        toast(`Could not save setting: ${error.message}`);
        return false;
      }
      return;
    }
    mutateS((curr) => ({
      ...curr,
      cfg: {
        ...curr.cfg,
        [k]: nextList,
      },
    }));
    log(`Added ${k === 'dep' ? 'department ' : 'designation '} ${v}`);
    toast('Added: ' + v);
  };

  const rmOrg = async (k, idx) => {
    if (!isAdmin) return;
    const list = S.cfg[k] || [];
    const item = list[idx];
    const n = (S.users || []).filter((u) => u[k === 'dep' ? 'd' : 'g'] === item).length;
    if (n) {
      toast(`${n} ${n > 1 ? 'people use' : 'person uses'} ${item}. Move them first.`);
      return;
    }
    const nextList = list.filter((_, i) => i !== idx);
    if (remoteMode) {
      const settingsPatch = { [k === 'dep' ? 'departments' : 'designations']: nextList };
      if (k === 'dep') {
        settingsPatch.departmentHeads = Object.fromEntries(Object.entries(S.cfg.dh || {}).filter(([department]) => department !== item));
      }
      try {
        await updateRemoteSettings(settingsPatch);
        toast('Removed: ' + item);
      } catch (error) {
        toast(`Could not save setting: ${error.message}`);
      }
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

  const setHead = async (deptIndex, userId) => {
    if (!isAdmin) return;
    const dept = S.cfg.dep[deptIndex];
    const oldHead = S.cfg.dh[dept];
    const newHeadId = Number(userId) || 0;

    if (remoteMode) {
      try {
        await updateRemoteSettings({ departmentHeads: { ...S.cfg.dh, [dept]: newHeadId } });
        log('Head of ' + dept, null, oldHead ? un(oldHead) : 'none', newHeadId ? un(newHeadId) : 'none');
      } catch (error) {
        toast(`Could not save department head: ${error.message}`);
      }
      return;
    }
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

  const passwordFields = remoteMode ? [
    { label: 'New password (min 12 characters)', name: 'n', type: 'password', required: true },
    { label: 'Confirm new password', name: 'b', type: 'password', required: true },
  ] : [
    { label: 'Current password', name: 'o', type: 'password', required: true },
    { label: 'New password (min 6 characters)', name: 'n', type: 'password', required: true },
  ];

  const colors = ['#4a4cff', '#0f9d8a', '#e0527a', '#f08a24', '#2b2d42', '#FCC232', '#FDCB5C'];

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
        <div style={{ display: 'flex', gap: '8px', marginTop: '6px', flexWrap: 'wrap' }}>
          {colors.map((c) => {
            const isSelected = (me?.ac || S.cfg.ac) === c;
            return (
              <button
                key={c}
                type="button"
                className="sw"
                aria-label={`Use accent colour ${c}`}
                style={{
                  background: c,
                  padding: 0,
                  outline: isSelected ? '3px solid var(--tx)' : 'none',
                  outlineOffset: '2px',
                }}
                onClick={() => setAc(c)}
              />
            );
          })}
        </div>
      </div>

      {/* Preferences & Notifications */}
      <div className="cd">
        <b>Preferences</b>

        {/* Theme Mode Toggle */}
        <div style={{ marginTop: '12px', marginBottom: '14px' }}>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--mu)' }}>
            Appearance / Theme mode
          </label>
          <div
            style={{
              display: 'inline-flex',
              background: 'var(--bg)',
              borderRadius: '24px',
              padding: '3px',
              border: '1px solid var(--ln)',
              gap: '4px',
            }}
          >
            <button
              type="button"
              className="bt"
              style={{
                background: !darkMode ? 'var(--ac)' : 'transparent',
                color: !darkMode ? 'var(--ac-tx, #fff)' : 'var(--mu)',
                border: 0,
                borderRadius: '20px',
                padding: '6px 16px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
              onClick={() => handleThemeToggle(false)}
            >
              <span>☀️</span> Light
            </button>
            <button
              type="button"
              className="bt"
              style={{
                background: darkMode ? 'var(--ac)' : 'transparent',
                color: darkMode ? 'var(--ac-tx, #fff)' : 'var(--mu)',
                border: 0,
                borderRadius: '20px',
                padding: '6px 16px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
              onClick={() => handleThemeToggle(true)}
            >
              <span>🌙</span> Dark
            </button>
          </div>
        </div>

        <p>
          <label className="rl">
            <input
              type="checkbox"
              checked={me.n1 !== 0}
                onChange={(e) => {
                const val = e.target.checked ? 1 : 0;
                  if (remoteMode) updateRemoteProfile({ notifyAssigned: Boolean(val) }).catch((error) => toast(`Could not save preference: ${error.message}`));
                  else mutateS((curr) => ({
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
                if (remoteMode) updateRemoteProfile({ notifyDue: Boolean(val) }).catch((error) => toast(`Could not save preference: ${error.message}`));
                else mutateS((curr) => ({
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
                  if (remoteMode) updateRemoteSettings({ reminderDays: val }).then(() => toast('Reminder window saved')).catch((error) => toast(`Could not save reminder window: ${error.message}`));
                  else {
                    mutateS((curr) => ({ ...curr, cfg: { ...curr.cfg, rd: val } }));
                    toast('Reminder window saved');
                  }
                }}
              />
              {!remoteMode && (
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
              )}
            </>
          )}
        </p>

        <div style={{ marginTop: '16px' }}>
          <button className="bt s" onClick={logoutUser}>
            Sign out
          </button>
          {isAdmin && !remoteMode && (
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginTop: '10px' }}>
                <div
                  style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '10px',
                    border: '1px solid var(--ln)',
                    background: 'var(--bg)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '6px',
                    overflow: 'hidden',
                    flexShrink: 0,
                  }}
                >
                  <img
                    src={S.cfg.logo}
                    alt="Company logo preview"
                    style={{
                      maxWidth: '100%',
                      maxHeight: '100%',
                      width: 'auto',
                      height: 'auto',
                      objectFit: 'contain',
                      display: 'block',
                    }}
                  />
                </div>
                <div>
                  <button type="button" className="bt s" onClick={removeLogo}>
                    Remove logo
                  </button>
                </div>
              </div>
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
