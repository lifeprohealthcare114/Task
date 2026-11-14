import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../hooks/useApp';
import { NAV, avatarBg } from '../../utils/uiUtils';

function highlightMatch(text, query) {
  if (!query) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const index = lowerText.indexOf(lowerQuery);
  if (index === -1) return text;
  const before = text.slice(0, index);
  const match = text.slice(index, index + query.length);
  const after = text.slice(index + query.length);
  return (
    <>
      {before}
      <mark className="search-hl">{match}</mark>
      {after}
    </>
  );
}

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
    nf,
    mutateS,
  } = useApp();

  const [searchVal, setSearchVal] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(-1);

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

  const handleNotificationClick = (n) => {
    dispatch({ type: 'CLOSE_DROPDOWNS' });
    const msg = n.m || '';
    const matchedTask = (S.tasks || []).find((t) => t.t && msg.includes(t.t));
    if (matchedTask && onOpenTask) {
      onOpenTask(matchedTask.id);
      return;
    }
    const matchedProject = (S.projects || []).find((p) => p.n && msg.includes(p.n));
    if (matchedProject && onOpenProject) {
      onOpenProject(matchedProject.id);
    }
  };

  // Search results
  const searchResults = useMemo(() => {
    const q = searchVal.trim().toLowerCase();
    if (!q) return [];
    const personTarget = 'users';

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
  }, [searchVal, vp, vt, vu, S.users]);

  useEffect(() => {
    setHighlightIndex(-1);
  }, [searchVal]);

  const handleSelectSearchResult = (item) => {
    setSearchVal('');
    setHighlightIndex(-1);
    dispatch({ type: 'CLOSE_DROPDOWNS' });
    if (item.type === 'project' && onOpenProject) {
      onOpenProject(item.id);
    } else if (item.type === 'task' && onOpenTask) {
      onOpenTask(item.id);
    } else if (item.type === 'person') {
      navigate(item.route);
    }
  };

  const handleSearchKeyDown = (e) => {
    if (!searchVal.trim() || !searchResults.length) {
      if (e.key === 'Escape') setSearchVal('');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev + 1) % searchResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIndex >= 0 && searchResults[highlightIndex]) {
        handleSelectSearchResult(searchResults[highlightIndex]);
      } else if (searchResults.length > 0) {
        handleSelectSearchResult(searchResults[0]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSearchVal('');
      setHighlightIndex(-1);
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
          onKeyDown={handleSearchKeyDown}
          style={{ width: '260px' }}
        />
        {searchVal.trim() && (
          <div className="dd on" id="sr" style={{ display: 'block', right: 'auto', left: 0 }}>
            {searchResults.length ? (
              searchResults.map((item, idx) => (
                <button
                  type="button"
                  key={idx}
                  className={`dd-item ${highlightIndex === idx ? 'search-focused' : ''}`}
                  onClick={() => handleSelectSearchResult(item)}
                >
                  {highlightMatch(item.label, searchVal.trim())}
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
              <div
                key={i}
                className="dd-item"
                style={{ cursor: 'pointer', padding: '8px 10px', borderBottom: '1px solid var(--ln)' }}
                onClick={() => handleNotificationClick(n)}
              >
                <div style={{ fontSize: '13px', color: 'var(--tx)' }}>{n.m}</div>
                {n.t && <small style={{ color: 'var(--mu)', marginTop: '2px', display: 'block' }}>{n.t}</small>}
              </div>
            ))
          ) : (
            <div style={{ padding: '12px', textAlign: 'center', color: 'var(--mu)' }}>No notifications</div>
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
            <span id="av" className="av" style={{ background: avatarBg(me.id, me.n) }}>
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
