import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: resolve('vite.config.js'),
  server: { middlewareMode: true },
  appType: 'custom',
});

try {
  const [{ default: App }, { AppProvider, appReducer }, { seed }, { default: FormBuilder }, { default: TaskDetailModal }, { default: ProjectDetailModal }, { default: Toast }] = await Promise.all([
    vite.ssrLoadModule('/src/App.jsx'),
    vite.ssrLoadModule('/src/context/AppContext.jsx'),
    vite.ssrLoadModule('/src/data/seed.js'),
    vite.ssrLoadModule('/src/components/ui/FormBuilder.jsx'),
    vite.ssrLoadModule('/src/components/modals/TaskDetailModal.jsx'),
    vite.ssrLoadModule('/src/components/modals/ProjectDetailModal.jsx'),
    vite.ssrLoadModule('/src/components/ui/Toast.jsx'),
  ]);

  const makeState = (role = 'Admin', route = 'overview') => {
    const S = seed();
    const me = S.users.find((user) => user.r === role);
    return {
      S, me, role, route, Fl: {}, Q: '', TB: 'All', DR: 0, BK: [],
      sidebarCollapsed: false, activeDropdown: null, modal: null, modalStack: [],
      toast: { message: '', visible: false },
    };
  };
  const renderApp = (initialState) => renderToStaticMarkup(
    React.createElement(AppProvider, { initialState }, React.createElement(App))
  );

  const adminState = makeState();
  const routes = ['overview', 'projects', 'tasks', 'calendar', 'analytics', 'resources', 'dept', 'org', 'reports', 'users', 'people', 'roles', 'archive', 'activity', 'prefs', 'exec'];
  for (const route of routes) {
    const html = renderApp({ ...adminState, route });
    assert.ok(html.length > 0, `${route} should render markup`);
    assert.ok(!html.includes('This section could not load'), `${route} should not hit the error fallback`);
  }

  const denied = renderApp({ ...makeState('Manager', 'users') });
  assert.match(denied, /admin only/i, 'restricted admin route should show an access message');
  const loginMarkup = renderApp({ ...adminState, me: null, route: 'login' });
  assert.match(loginMarkup, /Sign in to Orvexa/, 'signed-out users should see the sign-in screen');
  const toastMarkup = renderToStaticMarkup(
    React.createElement(AppProvider, { initialState: { ...adminState, toast: { message: 'Saved', visible: true } } },
      React.createElement(Toast)
    )
  );
  assert.match(toastMarkup, /Saved/, 'toast state should render its visible message');

  const form = renderToStaticMarkup(React.createElement(FormBuilder, {
    fields: [
      { label: 'Role', name: 'role', type: 'select', options: [{ value: 'Manager', label: 'Manager' }, { value: 'Employee', label: 'Employee' }] },
      ['Status', 'status', 'select', [['open', 'Open'], ['closed', 'Closed']]],
    ],
  }));
  assert.match(form, /value="Manager"/, 'object select options should render');
  assert.match(form, /value="open"/, 'tuple select options should remain supported');

  const detailMarkup = renderToStaticMarkup(
    React.createElement(AppProvider, { initialState: adminState },
      React.createElement(React.Fragment, null,
        React.createElement(TaskDetailModal, { taskId: adminState.S.tasks[0].id }),
        React.createElement(ProjectDetailModal, { projectId: adminState.S.projects[0].id })
      )
    )
  );
  assert.ok(detailMarkup.length > 0, 'task and project detail views should render');

  const originalUser = adminState.S.users[0];
  const loginState = appReducer(adminState, { type: 'LOGIN', payload: originalUser });
  assert.equal(originalUser.seen, undefined, 'login reducer should not mutate the original user');
  assert.equal(loginState.me.seen, 1, 'login reducer should return an updated user');

  const detailModal = { title: 'Task detail', content: () => null };
  const withDetail = { ...adminState, modal: detailModal, modalStack: [] };
  const withConfirm = appReducer(withDetail, { type: 'PUSH_CONFIRM', payload: { title: 'Please confirm', isConfirm: true } });
  const afterCancel = appReducer(withConfirm, { type: 'CLOSE_MODAL' });
  assert.equal(afterCancel.modal, detailModal, 'canceling a confirmation should restore the parent modal');

  const projectWithTask = adminState.S.projects.find((project) => adminState.S.tasks.some((task) => task.pr === project.id));
  const originalProgress = projectWithTask.p;
  const changedState = appReducer(adminState, {
    type: 'UPDATE_STATE_S',
    payload: (current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.pr === projectWithTask.id ? { ...task, p: 100 } : task),
    }),
  });
  assert.equal(projectWithTask.p, originalProgress, 'project sync should not mutate previous state');
  assert.notEqual(changedState.S.projects.find((project) => project.id === projectWithTask.id), projectWithTask);
  assert.deepEqual(
    appReducer(adminState, { type: 'RESET_FILTERS', payload: { ps: 'Done' } }).Fl,
    { ps: 'Done' },
    'loading a saved filter should replace previous filter criteria'
  );

  console.log(`Smoke checks passed: ${routes.length} views, login, access guard, mixed select options, detail views, pure state updates, filter replacement, and nested confirmation.`);
} finally {
  await vite.close();
}
