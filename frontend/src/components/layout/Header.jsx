import React, { useState, useMemo } from 'react';
import { useApp } from '../../hooks/useApp';
import { NAV } from '../../utils/uiUtils';

export default function Header({ onOpenProject, onOpenTask, onOpenAccessModal }) {
  const {
    S,
    me,
    role,
    route,
    activeDropdown,
    dispatch,
    navigate,
    logoutUser,
    vp,
    vt,
    vu,
    pa,
    nf,
    mutateS,
  } = useApp();

  const [searchVal, setSearchVal] = useState('');

  // Find page title from NAV
  const currentNav = NAV.find((n) => n[0] === route);
  const title = currentNav ? currentNav[1] : route === 'login' ? 'Sign in' : 'Orvexa';

  const userInitials = useMemo(() => {
    if (!me || !me.n) return 'O';
    return me.n
      .split(' ')
      .map((w) => w[0])
      .join('');
  }, [me]);

  const notifications = nf();
  const hasUnread = notifications.some((n) => !n.r);

  const handleToggleSidebar = () => {
    dispatch({ type: 'TOGGLE_SIDEBAR' });
  };

  const handleToggleDropdown = (id) => {
    if (id === 'bl' && activeDropdown !== 'bl') {
      // Mark notifications as read
      mutateS((curr) => ({
        ...curr,
        notif: curr.notif.map((n) =>
          !n.to || [].concat(n.to).includes(me.id) ? { ...n, r: 1 } : n
        ),
      }));
    }
    dispatch({ type: 'SET_DROPDOWN', payload: id });
  };

  // Search results
  const searchResults = useMemo(() => {
    const q = searchVal.trim().toLowerCase();
    if (!q) return [];
    const personTarget = role === 'Admin' ? 'users' : pa('people') ? 'people' : 'org';

    const pResults = vp()
      .filter((p) => p.n.toLowerCase().includes(q))
      .map((p) => ({
        type: 'project',
        id: p.id,
        label: `Project · ${p.n}`,
      }));

    const tResults = vt()
      .filter((t) => t.t.toLowerCase().includes(q))
      .map((t) => ({
        type: 'task',
        id: t.id,
        label: `Task · ${t.t}`,
      }));

    const uResults = S.users
      .filter((u) => !u.arch && vu(u) && u.n.toLowerCase().includes(q))
      .map((u) => ({
        type: 'person',
        id: u.id,
        route: personTarget,
        label: `Person · ${u.n}`,
      }));

    return [...pResults, ...tResults, ...uResults].slice(0, 12);
  }, [searchVal, role, vp, vt, vu, pa, S.users]);

  const handleSelectSearchResult = (item) => {
    setSearchVal('');
    dispatch({ type: 'CLOSE_DROPDOWNS' });
    if (item.type === 'project' && onOpenProject) {
      onOpenProject(item.id);
    } else if (item.type === 'task' && onOpenTask) {
      onOpenTask(item.id);
    } else if (item.type === 'person') {
      navigate(item.route);
    }
  };

  return (
    <header>
      <button
        type="button"
        className="x"
        aria-label="Toggle sidebar"
        onClick={handleToggleSidebar}
      >
        ‹
      </button>

      <h1 id="ttl">{title}</h1>

      {/* Global Search */}
      <div className="hw sr">
        <input
          id="globalSearch"
          placeholder="Search projects, tasks, people"
          aria-label="Search projects, tasks, people"
          role="combobox"
          aria-expanded={Boolean(searchVal.trim())}
          aria-controls="sr"
          value={searchVal}
          onChange={(e) => setSearchVal(e.target.value)}
          style={{ width: '260px' }}
        />
        {searchVal.trim() && (
          <div className="dd on" id="sr" style={{ display: 'block', right: 'auto', left: 0 }}>
            {searchResults.length ? (
              searchResults.map((item, idx) => (
                <button
                  type="button"
                  key={idx}
                  className="dd-item"
                  onClick={() => handleSelectSearchResult(item)}
                >
                  {item.label}
                </button>
              ))
            ) : (
              <div role="status">No matches</div>
            )}
          </div>
        )}
      </div>

      {/* Notifications */}
      <div className="hw">
        <button
          type="button"
          className="x"
          aria-label="Notifications"
          onClick={() => handleToggleDropdown('bl')}
        >
          🔔
          <b
            id="dot"
            className={hasUnread ? 'on' : ''}
            style={{ display: hasUnread ? 'block' : 'none' }}
          />
        </button>
        <div className={`dd ${activeDropdown === 'bl' ? 'on' : ''}`} id="bl">
          {notifications.length ? (
            notifications.map((n, i) => (
              <div key={i}>{n.m}</div>
            ))
          ) : (
            <div>No notifications</div>
          )}
        </div>
      </div>

      {/* User profile dropdown */}
      {me && (
        <div className="hw">
          <button
            type="button"
            className="x u"
            onClick={() => handleToggleDropdown('um')}
          >
            <span id="av" className="av">
              {userInitials}
            </span>
            <span id="un">
              {me.n}
              <small>{me.g || role}</small>
            </span>
          </button>
          <div className={`dd ${activeDropdown === 'um' ? 'on' : ''}`} id="um">
            <button
              type="button"
              className="dd-item"
              onClick={() => {
                navigate('prefs');
                dispatch({ type: 'CLOSE_DROPDOWNS' });
              }}
            >
              My settings
            </button>
            {role !== 'Admin' && (
              <button
                type="button"
                className="dd-item"
                onClick={() => {
                  if (onOpenAccessModal) onOpenAccessModal();
                  dispatch({ type: 'CLOSE_DROPDOWNS' });
                }}
              >
                Request access
              </button>
            )}
            <button
              type="button"
              className="dd-item"
              onClick={() => {
                logoutUser();
                dispatch({ type: 'CLOSE_DROPDOWNS' });
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
