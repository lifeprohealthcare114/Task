import React from 'react';
import Sidebar from './Sidebar';
import Header from './Header';
import Modal from '../ui/Modal';
import Toast from '../ui/Toast';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import { useApp } from '../../hooks/useApp';

export default function Layout({ children }) {
  const { openProj, openTask, openAccess } = useWorkspaceModals();
  const { sidebarCollapsed, dispatch, remoteMode, syncStatus, reloadRemoteWorkspace, retryRemoteSave } = useApp();

  return (
    <>
      <div id="app">
        <Sidebar />
        {!sidebarCollapsed && (
          <button
            type="button"
            className="mobile-nav-scrim"
            aria-label="Close navigation"
            onClick={() => dispatch({ type: 'SET_SIDEBAR_COLLAPSED', payload: true })}
          />
        )}
        <main>
          <Header
            onOpenProject={openProj}
            onOpenTask={openTask}
            onOpenAccessModal={openAccess}
          />
          {remoteMode && ['pending', 'uploading', 'error', 'conflict'].includes(syncStatus) && (
            <div role="status" className="cd" style={{ margin: '8px 16px', padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <small>
                {syncStatus === 'pending' ? 'Saving your changes…' : null}
                {syncStatus === 'uploading' ? 'Uploading and attaching your file…' : null}
                {syncStatus === 'error' ? 'Some changes have not synced.' : null}
                {syncStatus === 'conflict' ? 'This workspace changed in another session.' : null}
              </small>
              {syncStatus === 'error' && <button type="button" className="bt s" onClick={retryRemoteSave}>Retry save</button>}
              {syncStatus === 'conflict' && <button type="button" className="bt s" onClick={reloadRemoteWorkspace}>Reload latest</button>}
            </div>
          )}
          <section id="view">{children}</section>
        </main>
      </div>
      <Modal />
      <Toast />
    </>
  );
}
