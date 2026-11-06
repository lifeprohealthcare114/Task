import React from 'react';
import { useApp } from '../../hooks/useApp';
import EmptyState from '../ui/EmptyState';

function TreeNode({ user, users }) {
  const kids = users.filter(u => u.rt === user.id);
  return (
    <li>
      <span className="nd">
        <b>{user.n}</b>
        <br />
        <small>{user.g || user.r} · {user.d}</small>
      </span>
      {kids.length > 0 && (
        <ul>
          {kids.map(kid => (
            <TreeNode key={kid.id} user={kid} users={users} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function OrgView() {
  const { state } = useApp();
  const us = (state.S.users || []).filter(u => !u.arch);

  const roots = us.filter(u => !u.rt || !us.some(x => x.id === u.rt));

  if (!roots.length) {
    return <EmptyState title="No people yet" subtitle="Add users first." />;
  }

  return (
    <>
      <div className="cd tr">
        <ul className="t0">
          {roots.map(u => (
            <TreeNode key={u.id} user={u} users={us} />
          ))}
        </ul>
      </div>
      <small>The admin sets who reports to whom in the Users page.</small>
    </>
  );
}
