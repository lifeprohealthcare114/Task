import React from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import { eff, late, TD } from '../../utils/dateUtils';

export default function CalendarView() {
  const { vp, vt, Fl, dispatch } = useApp();
  const { openProj, openTask } = useWorkspaceModals();

  const monthOffset = Fl.cm || 0;
  const todayYear = +TD.slice(0, 4);
  const todayMonth = +TD.slice(5, 7) - 1;

  const currentMonthDate = new Date(todayYear, todayMonth + monthOffset, 1);
  const y = currentMonthDate.getFullYear();
  const m = currentMonthDate.getMonth();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const startDayPadding = (currentMonthDate.getDay() + 6) % 7; // Monday as 0

  const monthLabel = currentMonthDate.toLocaleString('en-GB', {
    month: 'long',
    year: 'numeric',
  });

  // Collect items per date
  const itemsByDate = {};
  const addItem = (dateKey, item) => {
    if (!itemsByDate[dateKey]) itemsByDate[dateKey] = [];
    itemsByDate[dateKey].push(item);
  };

  vt()
    .filter((t) => t.s !== 'Done')
    .forEach((t) => {
      addItem(eff(t), {
        kind: 'task',
        id: t.id,
        label: t.t,
        isLate: late(t),
      });
    });

  vp()
    .filter((p) => p.s !== 'Completed')
    .forEach((p) => {
      addItem(eff(p), {
        kind: 'project',
        id: p.id,
        label: `Project: ${p.n}`,
        isLate: late(p),
      });
    });

  const handlePrevMonth = () => {
    dispatch({ type: 'SET_FILTERS', payload: { cm: monthOffset - 1 } });
  };

  const handleNextMonth = () => {
    dispatch({ type: 'SET_FILTERS', payload: { cm: monthOffset + 1 } });
  };

  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    days.push({
      dayNum: d,
      dateStr,
      isToday: dateStr === TD,
      items: itemsByDate[dateStr] || [],
    });
  }

  const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <div>
      <div className="rw sp wr">
        <span className="rw">
          <button
            type="button"
            className="bt s"
            aria-label="Previous month"
            onClick={handlePrevMonth}
          >
            ‹
          </button>
          <b style={{ minWidth: '160px', textAlign: 'center' }}>{monthLabel}</b>
          <button
            type="button"
            className="bt s"
            aria-label="Next month"
            onClick={handleNextMonth}
          >
            ›
          </button>
        </span>
        <small>Blue: task deadline · Orange: project deadline · Red: overdue</small>
      </div>

      <div className="cal mt">
        {weekDays.map((wd) => (
          <small key={wd} style={{ textAlign: 'center' }}>
            {wd}
          </small>
        ))}

        {Array.from({ length: startDayPadding }).map((_, i) => (
          <div key={`pad-${i}`} />
        ))}

        {days.map(({ dayNum, dateStr, isToday, items }) => (
          <div
            key={dateStr}
            className={`cdy ${isToday ? 'tdy' : ''}`}
          >
            <small>{dayNum}</small>
            {items.map((it, idx) => {
              const pillColor = it.isLate ? 'r' : it.kind === 'task' ? 'b' : 'o';
              return (
                <button
                  type="button"
                  key={idx}
                  className={`p ${pillColor}`}
                  aria-label={`Open ${it.kind}: ${it.label}`}
                  onClick={() =>
                    it.kind === 'task' ? openTask(it.id) : openProj(it.id)
                  }
                >
                  {it.label}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
