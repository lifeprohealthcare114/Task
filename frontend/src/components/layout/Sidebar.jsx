import React from 'react';
import { useApp } from '../../hooks/useApp';
import { NAV } from '../../utils/uiUtils';

export default function Sidebar() {
  const { S, role, route, sidebarCollapsed, pa, navigate, dispatch } = useApp();

  const navItems = NAV.filter((n) => pa(n[0]));

  return (
    <aside className={sidebarCollapsed ? 'sm' : ''}>
      <div className="logo">
        {S.cfg.logo ? (
          <img
            id="lgi"
            alt=""
            src={S.cfg.logo}
            style={{ width: '30px', height: '30px', borderRadius: '8px', objectFit: 'cover' }}
          />
        ) : (
          <i />
        )}
        <span id="co">{S.cfg.co}</span>
      </div>

      <nav id="nv">
        {navItems.map(([key, label, pathD]) => {
          const isActive = route === key;
          return (
            <a
              key={key}
              href={`#${key}`}
              title={label}
              className={isActive ? 'on' : ''}
              aria-current={isActive ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                navigate(key);
                if (window.innerWidth <= 860) {
                  dispatch({ type: 'SET_SIDEBAR_COLLAPSED', payload: true });
                }
              }}
            >
              <svg viewBox="0 0 24 24">
                <path d={pathD} />
              </svg>
              <span>{label}</span>
            </a>
          );
        })}
      </nav>

      {role === 'Admin' && (
        <div className="up" id="up">
          <b>Grow your team</b>Invite colleagues and set their roles.
          <p>
            <button
              type="button"
              className="bt"
              style={{ width: '100%' }}
              onClick={() => navigate('users')}
            >
              Invite people
            </button>
          </p>
        </div>
      )}
    </aside>
  );
}
