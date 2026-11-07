import React, { useEffect, useRef, useState } from 'react';
import { useApp } from './hooks/useApp';
import Layout from './components/layout/Layout';
import Modal from './components/ui/Modal';
import Toast from './components/ui/Toast';
import ErrorBoundary from './components/ui/ErrorBoundary';
import FormBuilder from './components/ui/FormBuilder';
import { NAV } from './utils/uiUtils';
import { nw } from './utils/dateUtils';
import { useWorkspaceModals } from './hooks/useWorkspaceModals';

// Views
import LoginView from './components/views/LoginView';
import OverviewView from './components/views/OverviewView';
import ProjectsView from './components/views/ProjectsView';
import TasksView from './components/views/TasksView';
import CalendarView from './components/views/CalendarView';
import AnalyticsView from './components/views/AnalyticsView';
import ResourcesView from './components/views/ResourcesView';
import DeptView from './components/views/DeptView';
import OrgView from './components/views/OrgView';
import ReportsView from './components/views/ReportsView';
import UsersView from './components/views/UsersView';
import PeopleView from './components/views/PeopleView';
import RolesView from './components/views/RolesView';
import ArchiveView from './components/views/ArchiveView';
import ActivityView from './components/views/ActivityView';
import PrefsView from './components/views/PrefsView';
import ExecView from './components/views/ExecView';
import WorkspaceOnboarding from './components/views/WorkspaceOnboarding';

const pgName = (k) => (NAV.find((n) => n[0] === k) || [0, k])[1];

export default function App() {
  const {
    state,
    navigate,
    pa,
    mutateS,
    log,
    note,
    toast,
    remoteMode,
    remoteStatus,
    remoteError,
    retryBootstrap,
  } = useApp();
  const { openWiz } = useWorkspaceModals();

  const { me, S, route } = state;
  const [showForcePw, setShowForcePw] = useState(false);
  const setupPrompted = useRef(false);

  useEffect(() => {
    if (!remoteMode && me?.r === 'Admin' && !S?.cfg?.setup && !setupPrompted.current) {
      setupPrompted.current = true;
      openWiz();
    }
  }, [me, S?.cfg?.setup, openWiz, remoteMode]);

  // Sync document title and theme CSS accent color
  useEffect(() => {
    if (S?.cfg?.co) {
      document.title = `${S.cfg.co} - Workspace`;
    }
    const ac = me?.ac || S?.cfg?.ac;
    const rs = document.documentElement.style;
    if (ac) {
      rs.setProperty('--ac', ac);
      rs.setProperty('--sb', ac);
    } else {
      rs.removeProperty('--ac');
      rs.removeProperty('--sb');
    }
  }, [S?.cfg?.co, S?.cfg?.ac, me?.ac]);

  // Handle temporary password requirement
  useEffect(() => {
    if (me && me.must) {
      setShowForcePw(true);
    } else {
      setShowForcePw(false);
    }
  }, [me]);

  // Sync window.location.hash with state.route
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.slice(1);
      if (hash && hash !== route) {
        navigate(hash);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [route, navigate]);

  useEffect(() => {
    if (route && window.location.hash.slice(1) !== route) {
      window.location.hash = route;
    }
  }, [route]);

  // If user is not logged in, render LoginView
  if (remoteMode && remoteStatus === 'checking') {
    return <div id="lg"><section className="cd lgc" role="status"><h2>Connecting to your workspace…</h2><p><small>Restoring your secure session and workspace data.</small></p></section></div>;
  }

  if (remoteMode && remoteStatus === 'error') {
    return (
      <div id="lg"><section className="cd lgc" role="alert">
        <h2>Workspace connection failed</h2>
        <p><small>{remoteError || 'The API could not be reached.'}</small></p>
        <button type="button" className="bt" onClick={retryBootstrap}>Try again</button>
      </section></div>
    );
  }

  if (remoteMode && remoteStatus === 'needs-workspace') return <WorkspaceOnboarding />;

  if (!me) {
    return (
      <>
        <LoginView />
        <Toast />
      </>
    );
  }

  const handleForcePwSubmit = (vals) => {
    if (vals.a !== vals.b) {
      toast('The two passwords do not match');
      return false;
    }
    if ((vals.a || '').length < 6 || vals.a === me.pw) {
      toast(
        (vals.a || '').length < 6
          ? 'Use at least 6 characters'
          : 'Choose a different password from the temporary one'
      );
      return false;
    }

    mutateS((curr) => ({
      ...curr,
      users: curr.users.map((u) =>
        u.id === me.id ? { ...u, pw: vals.a, must: 0 } : u
      ),
    }));

    log('Chose a new password at first sign-in');
    toast('Password saved');
    setShowForcePw(false);
  };

  const handleRequestAccess = (pageKey) => {
    const existing = (S.req || []).find(
      (x) => x.u === me.id && x.k === pageKey && x.st === 'pending'
    );
    if (existing) {
      toast('You already asked for this');
      return;
    }

    const newReq = {
      id: Date.now(),
      u: me.id,
      k: pageKey,
      t: nw(),
      st: 'pending',
    };

    const adminIds = (S.users || [])
      .filter((u) => u.r === 'Admin' && u.on)
      .map((u) => u.id);

    mutateS((curr) => ({
      ...curr,
      req: [...(curr.req || []), newReq],
    }));

    note(`${me.n} asked for access to ${pgName(pageKey)}`, adminIds);
    log(`Asked for access to ${pgName(pageKey)}`);
    toast('Request sent to the admin');
  };

  // Check access permissions
  const navItem = NAV.find((n) => n[0] === route);
  const isAllowed = pa(route);

  const renderView = () => {
    if (isAllowed) {
      switch (route) {
        case 'overview':
          return <OverviewView />;
        case 'projects':
          return <ProjectsView />;
        case 'tasks':
          return <TasksView />;
        case 'calendar':
          return <CalendarView />;
        case 'analytics':
          return <AnalyticsView />;
        case 'resources':
          return <ResourcesView />;
        case 'dept':
          return <DeptView />;
        case 'org':
          return <OrgView />;
        case 'reports':
          return <ReportsView />;
        case 'users':
          return <UsersView />;
        case 'people':
          return <PeopleView />;
        case 'roles':
          return <RolesView />;
        case 'archive':
          return <ArchiveView />;
        case 'activity':
          return <ActivityView />;
        case 'prefs':
          return <PrefsView />;
        case 'exec':
          return <ExecView />;
        default:
          return <OverviewView />;
      }
    }

    // Not allowed
    if (navItem) {
      if (navItem[3] === 'A') {
        return (
          <div className="cd" style={{ textAlign: 'center', padding: '40px' }}>
            <div style={{ fontSize: '40px' }} aria-hidden="true">
              🔒
            </div>
            <h3>{navItem[1]} is for the admin only</h3>
            <p>
              <button className="bt" onClick={() => navigate('overview')}>
                Back to Overview
              </button>
            </p>
          </div>
        );
      }

      const pending = (S.req || []).some(
        (x) => x.u === me.id && x.k === navItem[0] && x.st === 'pending'
      );

      return (
        <div className="cd" style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '40px' }} aria-hidden="true">
            🔒
          </div>
          <h3>You do not have access to {navItem[1]}</h3>
          <p>
            <small>
              Your role does not include this page. You can ask the admin for access.
            </small>
          </p>
          <p>
            {pending ? (
              <span className="p y">⏸ Request sent, waiting for the admin</span>
            ) : (
              <button className="bt" onClick={() => handleRequestAccess(navItem[0])}>
                Request access
              </button>
            )}{' '}
            <button className="bt s" onClick={() => navigate('overview')}>
              Back to Overview
            </button>
          </p>
        </div>
      );
    }

    // 404 Page not found
    return (
      <div className="cd" style={{ textAlign: 'center', padding: '40px' }}>
        <div style={{ fontSize: '40px' }} aria-hidden="true">
          🧭
        </div>
        <h3>Page not found</h3>
        <p>
          <small>This page does not exist or the link is old.</small>
        </p>
        <p>
          <button className="bt" onClick={() => navigate('overview')}>
            Back to Overview
          </button>
        </p>
      </div>
    );
  };

  return (
    <Layout>
      <ErrorBoundary key={route} onReturn={() => navigate('overview')}>
        {renderView()}
      </ErrorBoundary>

      {showForcePw && (
        <Modal
          title="Choose your own password"
          onClose={() => setShowForcePw(false)}
        >
          <small>
            Your admin gave you a temporary password. Choose a new one to continue.
          </small>
          <FormBuilder
            fields={[
              { label: 'New password (min 6 characters)', name: 'a', type: 'password', required: true },
              { label: 'Confirm new password', name: 'b', type: 'password', required: true },
            ]}
            submitLabel="Save and continue"
            onSubmit={handleForcePwSubmit}
          />
        </Modal>
      )}
    </Layout>
  );
}
