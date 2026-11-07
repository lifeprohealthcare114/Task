import React from 'react';
import { useApp } from '../../hooks/useApp';
import { NAV } from '../../utils/uiUtils';
import { nw } from '../../utils/dateUtils';

export default function RequestAccessModal({ onClose }) {
  const { S, me, pa, mutateS, log, toast } = useApp();

  const availablePages = NAV.filter((n) => n[3] !== 'A' && !pa(n[0]));

  const handleRequest = (pageKey, pageName) => {
    if ((S.req || []).some((x) => x.u === me.id && x.k === pageKey && x.st === 'pending')) {
      toast('You already asked for this');
      return;
    }
    const reqObj = {
      id: Date.now(),
      u: me.id,
      k: pageKey,
      t: nw(),
      st: 'pending',
    };
    mutateS((curr) => {
      const notif = [...(curr.notif || [])];
      (curr.users || [])
        .filter((u) => u.r === 'Admin' && u.on)
        .forEach((u) => {
          notif.unshift({ m: `${me.n} asked for access to ${pageName}`, r: 0, to: u.id });
        });
      return {
        ...curr,
        req: [...(curr.req || []), reqObj],
        notif,
      };
    });
    log(`Asked for access to ${pageName}`);
    toast('Request sent to the admin');
    if (onClose) onClose();
  };

  if (!availablePages.length) {
    return <p>You can already open every page.</p>;
  }

  return (
    <div>
      <p>
        <small>Choose a page you need. The admin will approve or decline.</small>
      </p>
      {availablePages.map(([k, label]) => {
        const isPending = (S.req || []).some((x) => x.u === me.id && x.k === k && x.st === 'pending');
        return (
          <p key={k} className="rw sp">
            <span>{label}</span>
            {isPending ? (
              <span className="p y">⏸ Waiting</span>
            ) : (
              <button
                type="button"
                className="bt s"
                onClick={() => handleRequest(k, label)}
              >
                Request
              </button>
            )}
          </p>
        );
      })}
    </div>
  );
}
