import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import { eff, late, TD } from '../../utils/dateUtils';

export default function CalendarView() {
  const { vp, vt, Fl, dispatch, openModal } = useApp();
  const { openProj, openTask } = useWorkspaceModals();
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'agenda'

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

  const showDayDetails = (dateStr, items) => {
    openModal(`Schedule for ${dateStr}`, ({ closeModal: cm }) => (
      <div>
        <p><small>{items.length} items due on this date</small></p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
          {items.map((it, idx) => {
            const pillColor = it.isLate ? 'r' : it.kind === 'task' ? 'b' : 'o';
            return (
              <button
                type="button"
                key={idx}
                className={`p ${pillColor}`}
                style={{ padding: '8px 12px', fontSize: '13px', textAlign: 'left', borderRadius: '8px', width: '100%' }}
                onClick={() => {
                  cm();
                  if (it.kind === 'task') openTask(it.id);
                  else openProj(it.id);
                }}
              >
                <b>{it.kind === 'task' ? 'Task' : 'Project'}:</b> {it.label} {it.isLate && '⚠ Overdue'}
              </button>
            );
          })}
        </div>
      </div>
    ));
  };

  const daysWithItems = days.filter((d) => d.items.length > 0);

  return (
    <div>
      <div className="rw sp wr" style={{ gap: '10px' }}>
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
        <div className="rw" style={{ gap: '8px' }}>
          <button
            type="button"
            className={`bt ${viewMode === 'grid' ? '' : 's'}`}
            style={{ padding: '6px 14px', fontSize: '12px' }}
            onClick={() => setViewMode('grid')}
          >
            Month Grid
          </button>
          <button
            type="button"
            className={`bt ${viewMode === 'agenda' ? '' : 's'}`}
            style={{ padding: '6px 14px', fontSize: '12px' }}
            onClick={() => setViewMode('agenda')}
          >
            Agenda List
          </button>
        </div>
        <small>Blue: task deadline · Orange: project deadline · Red: overdue</small>
      </div>

      {viewMode === 'agenda' ? (
        <div className="cal-agenda">
          {daysWithItems.length === 0 ? (
            <div className="cd" style={{ textAlign: 'center', padding: '36px', color: 'var(--mu)' }}>
              No tasks or projects due in {monthLabel}.
            </div>
          ) : (
            daysWithItems.map(({ dateStr, items, isToday }) => (
              <div key={dateStr} className="cal-agenda-day">
                <div className="cal-agenda-header">
                  <span>{dateStr} {isToday && <span className="p b" style={{ marginLeft: '8px' }}>Today</span>}</span>
                  <small>{items.length} item{items.length === 1 ? '' : 's'}</small>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {items.map((it, idx) => {
                    const pillColor = it.isLate ? 'r' : it.kind === 'task' ? 'b' : 'o';
                    return (
                      <button
                        type="button"
                        key={idx}
                        className={`p ${pillColor}`}
                        style={{ padding: '6px 10px', textAlign: 'left', borderRadius: '8px', cursor: 'pointer', border: 0 }}
                        onClick={() => it.kind === 'task' ? openTask(it.id) : openProj(it.id)}
                      >
                        {it.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="cal mt">
          {weekDays.map((wd) => (
            <small key={wd} style={{ textAlign: 'center' }}>
              {wd}
            </small>
          ))}

          {Array.from({ length: startDayPadding }).map((_, i) => (
            <div key={`pad-${i}`} />
          ))}

          {days.map(({ dayNum, dateStr, isToday, items }) => {
            const visibleItems = items.slice(0, 3);
            const overflowCount = items.length - 3;
            return (
              <div
                key={dateStr}
                className={`cdy ${isToday ? 'tdy' : ''}`}
              >
                <small>{dayNum}</small>
                {visibleItems.map((it, idx) => {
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
                {overflowCount > 0 && (
                  <button
                    type="button"
                    className="cal-more-btn"
                    onClick={() => showDayDetails(dateStr, items)}
                  >
                    +{overflowCount} more
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
