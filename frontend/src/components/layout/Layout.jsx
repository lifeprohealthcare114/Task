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
            <div
              role="status"
              className="cd"
              style={{
                margin: '8px 16px',
                padding: '8px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                borderLeft: syncStatus === 'conflict' ? '3px solid var(--to)' : syncStatus === 'error' ? '3px solid var(--er)' : undefined,
              }}
            >
              <small>
                {syncStatus === 'pending' ? 'Saving your changes…' : null}
                {syncStatus === 'uploading' ? 'Uploading and attaching your file…' : null}
                {syncStatus === 'error' ? 'Some changes could not be saved to the server.' : null}
                {syncStatus === 'conflict' ? 'This workspace was updated elsewhere. Review latest data to stay in sync.' : null}
              </small>
              <span className="rw" style={{ gap: '6px' }}>
                {syncStatus === 'error' && <button type="button" className="bt s" onClick={retryRemoteSave}>Retry save</button>}
                {syncStatus === 'conflict' && (
                  <>
                    <button type="button" className="bt" style={{ padding: '4px 12px', fontSize: '12px' }} onClick={reloadRemoteWorkspace}>
                      Review Latest
                    </button>
                    <button type="button" className="bt s" style={{ padding: '4px 10px', fontSize: '12px' }} onClick={() => retryRemoteSave()}>
                      Keep My Changes
                    </button>
                  </>
                )}
              </span>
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
