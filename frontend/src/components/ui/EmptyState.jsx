import React from 'react';

export default function EmptyState({ icon = '📭', title, message, subtitle, children, style }) {
  const description = message ?? subtitle;
  return (
    <div className="cd" style={{ textAlign: 'center', padding: '32px', ...style }}>
      <div style={{ fontSize: '34px' }} aria-hidden="true">
        {icon}
      </div>
      <h3>{title}</h3>
      {description && (
        <p>
          <small>{description}</small>
        </p>
      )}
      {children && <p>{children}</p>}
    </div>
  );
}
