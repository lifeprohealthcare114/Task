import React, { useEffect } from 'react';
import { useApp } from '../../hooks/useApp';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import Pill from '../ui/Pill';
import BarChart from '../ui/BarChart';
import Pagination from '../ui/Pagination';
import EmptyState from '../ui/EmptyState';
import { ST, hl } from '../../utils/uiUtils';
import { fd, dif, eff, late, TD } from '../../utils/dateUtils';
import { exPrj } from '../../utils/exportUtils';

export default function ProjectsView() {
  const {
    S,
    me,
    role,
    vp,
    un,
    see,
    can,
    cap,
    Fl,
    Q,
    dispatch,
    openModal,
    mutateS,
    log,
    toast,
  } = useApp();
  const { openProj, addProj } = useWorkspaceModals();

  const handleQueryChange = (val) => {
    dispatch({ type: 'SET_QUERY', payload: val });
    dispatch({ type: 'SET_FILTERS', payload: { pg: 0 } });
  };

  const handleStatusFilterChange = (val) => {
    dispatch({ type: 'SET_FILTERS', payload: { ps: val, pg: 0 } });
  };

  const handleSortChange = (val) => {
    dispatch({ type: 'SET_FILTERS', payload: { so: val, sd: 'a', pg: 0 } });
  };

  const handleToggleSortDirection = () => {
    dispatch({
      type: 'SET_FILTERS',
      payload: (curr) => ({ ...curr, sd: curr.sd === 'd' ? 'a' : 'd' }),
    });
  };

  // Saved Filters
  const savedFilters = (S.sf || []).filter((x) => x.u === me?.id && x.pg === 'projects');

  const handleSaveFilter = () => {
    openModal('Save this filter', ({ closeModal: cm }) => {
      let filterName = '';
      return (
        <div>
          <label>Name</label>
          <input
            type="text"
            required
            autoFocus
            onChange={(e) => {
              filterName = e.target.value;
            }}
          />
          <p>
            <button
              type="button"
              className="bt"
              onClick={() => {
                if (!filterName.trim()) return;
                const newFilter = {
                  id: Date.now(),
                  u: me.id,
                  pg: 'projects',
                  n: filterName.trim(),
                  f: { ...Fl, sfid: 0, pg: 0 },
                  q: Q,
                };
                mutateS((curr) => ({ ...curr, sf: [...(curr.sf || []), newFilter] }));
                dispatch({ type: 'SET_FILTERS', payload: { sfid: newFilter.id } });
                log(`Saved a filter: ${filterName.trim()}`);
                cm();
              }}
            >
              Save
            </button>
          </p>
        </div>
      );
    });
  };

  const handleUseFilter = (filterId) => {
    const found = (S.sf || []).find((y) => y.id === +filterId);
    if (!found) {
      dispatch({ type: 'RESET_FILTERS', payload: {} });
      dispatch({ type: 'SET_QUERY', payload: '' });
      return;
    }
    dispatch({ type: 'RESET_FILTERS', payload: { ...found.f, sfid: found.id } });
    dispatch({ type: 'SET_QUERY', payload: found.q || '' });
  };

  const handleDeleteFilter = () => {
    mutateS((curr) => ({
      ...curr,
      sf: (curr.sf || []).filter((x) => x.id !== Fl.sfid),
    }));
    dispatch({ type: 'SET_FILTERS', payload: { sfid: 0 } });
    toast('Filter deleted');
  };

  const handleExportExcel = () => {
    exPrj(S, { cap, vp, un, eff, late }, toast, log);
  };

  // Sorting
  const sortCols = {
    n: (p) => p.n.toLowerCase(),
    d: (p) => eff(p),
    p: (p) => p.p,
    s: (p) => ST.indexOf(p.s),
  };

  const rawProjects = vp().filter((p) => {
    const matchesQ = !Q || p.n.toLowerCase().includes(Q.toLowerCase());
    const matchesStatus = !Fl.ps || p.s === Fl.ps;
    return matchesQ && matchesStatus;
  });

  const sortedProjects = [...rawProjects].sort((x, y) => {
    if (!Fl.so || !sortCols[Fl.so]) return 0;
    const fx = sortCols[Fl.so](x);
    const fy = sortCols[Fl.so](y);
    const dir = Fl.sd === 'd' ? -1 : 1;
    return (fx > fy ? 1 : fx < fy ? -1 : 0) * dir;
  });

  // Pagination
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(sortedProjects.length / pageSize));
  const page = Math.min(Fl.pg || 0, pageCount - 1);
  const paginatedProjects = sortedProjects.slice(page * pageSize, page * pageSize + pageSize);

  useEffect(() => {
    if ((Fl.pg || 0) !== page) dispatch({ type: 'SET_FILTERS', payload: { pg: page } });
  }, [Fl.pg, page, dispatch]);

  return (
    <div>
      {/* Filter and action bar */}
      <div className="rw sp wr">
        <span className="rw wr">
          <input
            placeholder="Filter projects"
            value={Q}
            onChange={(e) => handleQueryChange(e.target.value)}
          />

          <select
            value={Fl.ps || ''}
            onChange={(e) => handleStatusFilterChange(e.target.value)}
          >
            <option value="">All statuses</option>
            {ST.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={Fl.so || ''}
            onChange={(e) => handleSortChange(e.target.value)}
          >
            <option value="">Sort by...</option>
            <option value="n">Name</option>
            <option value="d">Deadline</option>
            <option value="p">Progress</option>
            <option value="s">Status</option>
          </select>

          {Fl.so && (
            <button
              type="button"
              className="bt s"
              onClick={handleToggleSortDirection}
            >
              {Fl.sd === 'd' ? 'Descending' : 'Ascending'}
            </button>
          )}

          {(Boolean(Q) || Boolean(Fl.ps) || Boolean(Fl.so) || Boolean(Fl.sfid)) && (
            <button
              type="button"
              className="bt s"
              style={{ padding: '5px 12px', fontSize: '12px' }}
              onClick={() => {
                dispatch({ type: 'RESET_FILTERS', payload: {} });
                dispatch({ type: 'SET_QUERY', payload: '' });
              }}
            >
              Reset filters ✕
            </button>
          )}
        </span>

        <span className="rw wr">
          {savedFilters.length > 0 && (
            <select
              value={Fl.sfid || ''}
              onChange={(e) => handleUseFilter(e.target.value)}
            >
              <option value="">Saved filters</option>
              {savedFilters.map((sf) => (
                <option key={sf.id} value={sf.id}>
                  {sf.n}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="bt s" onClick={handleSaveFilter}>
            Save filter
          </button>
          {Boolean(Fl.sfid) && (
            <button type="button" className="bt s" onClick={handleDeleteFilter}>
              Delete filter
            </button>
          )}

          {cap('export') && (can() || role === 'CEO') && (
            <button type="button" className="bt s" onClick={handleExportExcel}>
              Export Excel
            </button>
          )}

          {can() && cap('newproj') && (
            <button type="button" className="bt" onClick={addProj}>
              New project
            </button>
          )}
        </span>
      </div>

      {/* Grid of cards */}
      {paginatedProjects.length ? (
        <>
          <div className="gr">
            {paginatedProjects.map((p) => {
              const h = hl(p);
              const effDate = eff(p);
              const isItemLate = late(p);
              const isExtended = p.ext && p.ext.length > 0;
              const taskCount = S.tasks.filter(
                (t) => t.pr === p.id && (role !== 'Employee' || t.a === me.id)
              ).length;

              return (
                <div
                  key={p.id}
                  className="cd cl"
                  tabIndex={0}
                  role="button"
                  onClick={() => openProj(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openProj(p.id);
                    }
                  }}
                >
                  <div className="rw sp">
                    <b>{p.n}</b>
                    <span>
                      <Pill status={p.s} /> <Pill color={h[0]} label={h[1]} />
                    </span>
                  </div>

                  <small>Manager {un(p.pm)}</small>
                  <br />
                  <small>
                    {fd(p.start)} →{' '}
                    {isExtended ? (
                      <>
                        <s className="ex">{fd(p.due)}</s> {fd(effDate)}{' '}
                        <span className="p y">⇢ Extended +{dif(effDate, p.due)}d</span>
                      </>
                    ) : (
                      fd(p.due)
                    )}
                    {isItemLate && <span className="p r"> ⚠ Overdue {dif(TD, effDate)}d</span>}
                  </small>

                  <BarChart percent={p.p} />

                  <small>
                    {p.p}% done · {taskCount} tasks
                    {see() ? ` · ${p.team.length} people` : ''}
                  </small>
                </div>
              );
            })}
          </div>

          <Pagination
            total={sortedProjects.length}
            page={page}
            pageSize={pageSize}
            onPageChange={(p) => dispatch({ type: 'SET_FILTERS', payload: { pg: p } })}
          />
        </>
      ) : (
        <EmptyState
          title="No projects found"
          message="Change the filters, or create a project."
        >
          {can() && cap('newproj') && (
            <button type="button" className="bt" onClick={addProj}>
              New project
            </button>
          )}
        </EmptyState>
      )}
    </div>
  );
}
