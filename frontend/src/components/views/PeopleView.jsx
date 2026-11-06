import React from 'react';
import { useApp } from '../../hooks/useApp';

export default function PeopleView() {
  const { S, Fl, setFilter, vu } = useApp();

  const users = (S.users || []).filter(u => !u.arch && vu(u) && (!Fl.dp || u.d === Fl.dp));
  const activeCount = (S.users || []).filter(u => u.on).length;

  return (
    <>
      <div className="rw sp wr">
        <span className="rw wr">
          <select
            value={Fl.dp || ''}
            onChange={e => setFilter({ dp: e.target.value })}
          >
            <option value="">All departments</option>
            {(S.cfg.dep || []).map(d => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </span>
        <small>{activeCount} active people company-wide</small>
      </div>

      <div className="cd mt">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Designation</th>
              <th>Department</th>
              <th>Role</th>
              <th>Email</th>
              <th>Projects</th>
            </tr>
          </thead>
          <tbody>
            {users.length > 0 ? (
              users.map(u => (
                <tr key={u.id}>
                  <td>{u.n}</td>
                  <td>{u.g || '—'}</td>
                  <td>{u.d}</td>
                  <td>{u.r}</td>
                  <td>{u.e}</td>
                  <td>
                    {
                      (S.projects || []).filter(
                        p => (p.team || []).includes(u.id) || p.pm === u.id
                      ).length
                    }
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6}>No people found in this department.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
