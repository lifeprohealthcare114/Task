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
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              background: 'var(--sb-badge-bg, rgba(255, 255, 255, 0.16))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
              padding: '2px',
            }}
          >
            <img
              id="lgi"
              alt={S.cfg.co || 'Logo'}
              src={S.cfg.logo}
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
