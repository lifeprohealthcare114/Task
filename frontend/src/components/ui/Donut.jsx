import React from 'react';

export default function Donut({ percent = 0, color = 'var(--ac)', width = 76, height = 76 }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <svg viewBox="0 0 36 36" width={width} height={height}>
      <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--ln)" strokeWidth="3.5" />
      <circle
        cx="18"
        cy="18"
        r="15.9"
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray={`${p} 100`}
        transform="rotate(-90 18 18)"
      />
      <text x="18" y="20" textAnchor="middle" fontSize="7" fill={color}>
        {p}%
      </text>
    </svg>
  );
}
