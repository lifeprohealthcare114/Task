import React from 'react';

export default function BarChart({ percent = 0, color, style, barStyle, segments }) {
  if (segments && segments.length) {
    return (
      <div className="stk" style={style}>
        {segments.map((seg, i) => (
          <i
            key={i}
            title={`${seg.label || ''}: ${seg.value}`}
            style={{
              flex: seg.value,
              background: seg.color,
            }}
          />
        ))}
      </div>
    );
  }

  const p = Math.max(0, Math.min(100, percent));
  return (
    <div className="bar" style={style}>
      <i
        style={{
          width: `${p}%`,
          ...(color ? { background: color } : {}),
          ...barStyle,
        }}
      />
    </div>
  );
}
