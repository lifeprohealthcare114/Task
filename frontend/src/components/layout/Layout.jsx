import React from 'react';
import Sidebar from './Sidebar';
import Header from './Header';
import Modal from '../ui/Modal';
import Toast from '../ui/Toast';
import { useWorkspaceModals } from '../../hooks/useWorkspaceModals';
import { useApp } from '../../hooks/useApp';

export default function Layout({ children }) {
  const { openProj, openTask, openAccess } = useWorkspaceModals();
  const { sidebarCollapsed, dispatch } = useApp();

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
          <section id="view">{children}</section>
        </main>
      </div>
      <Modal />
      <Toast />
    </>
  );
}
