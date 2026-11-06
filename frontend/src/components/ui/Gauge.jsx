import React from 'react';

export default function Gauge({ percent = 0 }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <svg viewBox="0 0 200 112" style={{ width: '100%', maxWidth: '260px', display: 'block', margin: 'auto' }}>
      <path
        d="M20 100A80 80 0 0 1 180 100"
        fill="none"
        stroke="var(--ln)"
        strokeWidth="14"
        strokeLinecap="round"
        pathLength="100"
      />
      <path
        d="M20 100A80 80 0 0 1 180 100"
        fill="none"
        stroke="var(--ac)"
        strokeWidth="14"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray={`${p} 100`}
      />
      <text x="100" y="92" textAnchor="middle" fontSize="26" fontWeight="700" fill="var(--tx)">
        {p}%
      </text>
    </svg>
  );
}
