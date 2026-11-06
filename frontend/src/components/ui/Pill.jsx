import React from 'react';
import { PC, IC } from '../../utils/uiUtils';

export default function Pill({ status, color, icon, label, children, className = '', onClick, style }) {
  const c = color || PC[status] || 'b';
  const ic = icon !== undefined ? icon : IC[c] || '';
  const text = label || children || status;

  return (
    <span
      className={`p ${c} ${className}`}
      onClick={onClick}
      style={{ cursor: onClick ? 'pointer' : 'default', ...style }}
    >
      {ic ? `${ic} ` : ''}
      {text}
    </span>
  );
}
