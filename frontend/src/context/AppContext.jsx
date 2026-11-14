import React, { createContext, useReducer, useEffect, useCallback, useMemo } from 'react';
import { emptyWorkspace, seed } from '../data/seed';
import { dt, fd, dif, nw, eff, fin, late } from '../utils/dateUtils';
import { dv, DEFAULT_ROLE_PERMISSIONS } from '../utils/uiUtils';
import { checkReminders } from '../utils/authUtils';
import { api, apiEnabled } from '../api/client';

export const AppContext = createContext(null);

const INITIAL_SEED = apiEnabled ? emptyWorkspace() : seed();
const findRowVersion = (workspace, collection, id) => {
  if (!workspace || id == null) return undefined;
  const archiveKey = collection === 'projects' ? 'p' : collection === 'tasks' ? 't' : null;
  const rows = [
    ...(workspace[collection] || []),
    ...(archiveKey ? workspace.arc?.[archiveKey] || [] : []),
  ];
  return rows.find((row) => Number(row.id) === Number(id))?._version;
};
const applyRowVersions = (workspace, rowVersions = {}) => {
  const updateRows = (rows = [], versions = {}) => rows.map((row) => (
    versions[row.id] ? { ...row, _version: versions[row.id] } : row
  ));
  return {
    ...workspace,
    users: updateRows(workspace.users, rowVersions.users),
    projects: updateRows(workspace.projects, rowVersions.projects),
    tasks: updateRows(workspace.tasks, rowVersions.tasks),
    arc: {
      ...workspace.arc,
      p: updateRows(workspace.arc?.p, rowVersions.projects),
      t: updateRows(workspace.arc?.t, rowVersions.tasks),
    },
  };
};

const initialState = {
  S: INITIAL_SEED,
  me: null, // null means user is on LoginView
  role: 'Admin',
  route: 'overview',
  Fl: {},
  Q: '',
  TB: 'All',
  DR: 0,
  BK: [], // array of selected task IDs
  sidebarCollapsed: typeof window !== 'undefined' && window.innerWidth <= 860,
  remoteStatus: apiEnabled ? 'checking' : 'demo',
  remoteError: '',
  remoteVersion: null,
  remoteWorkspaceId: null,
  activeDropdown: null, // 'bl', 'um', 'sr', or null
  modal: null, // { title, content, onConfirm, confirmText, isConfirm, width }
  modalStack: [],
  toast: { message: '', visible: false },
};

export function appReducer(state, action) {
  switch (action.type) {
    case 'LOGIN': {
      const u = action.payload;
      const signedInUser = { ...u, seen: 1 };
      const S = {
        ...state.S,
        users: state.S.users.map((item) => item.id === u.id ? signedInUser : item),
      };
      const initialRoute = u.r === 'CEO' ? 'exec' : 'overview';
      return {
        ...state,
        S,
        me: signedInUser,
        role: signedInUser.r,
        route: initialRoute,
        Fl: {},
        Q: '',
        BK: [],
        activeDropdown: null,
        modal: null,
        modalStack: [],
      };
    }

    case 'LOGOUT': {
      return {
        ...state,
        me: null,
        role: 'Admin',
        route: 'login',
        remoteStatus: apiEnabled ? 'signed-out' : 'demo',
        remoteError: '',
        remoteVersion: null,
        remoteWorkspaceId: null,
        Fl: {},
        Q: '',
        BK: [],
        activeDropdown: null,
        modal: null,
        modalStack: [],
      };
    }

    case 'SET_ROUTE': {
      const r = action.payload;
      return {
        ...state,
        route: r,
        Fl: {},
        Q: '',
        BK: [],
        activeDropdown: null,
      };
    }

    case 'SET_FILTERS': {
      return {
        ...state,
        Fl: typeof action.payload === 'function' ? action.payload(state.Fl) : { ...state.Fl, ...action.payload },
      };
    }

    case 'RESET_FILTERS': {
      return {
        ...state,
        Fl: action.payload || {},
      };
    }

    case 'SET_QUERY': {
      return {
        ...state,
        Q: action.payload,
      };
    }

    case 'SET_OVERVIEW_TAB': {
      return {
        ...state,
        TB: action.payload,
      };
    }

    case 'SET_DRAG_ID': {
      return {
        ...state,
        DR: action.payload,
      };
    }

    case 'SET_SIDEBAR_COLLAPSED': {
      return {
        ...state,
        sidebarCollapsed: action.payload,
      };
    }

    case 'TOGGLE_SIDEBAR': {
      return {
        ...state,
        sidebarCollapsed: !state.sidebarCollapsed,
      };
    }

    case 'SET_DROPDOWN': {
      return {
        ...state,
        activeDropdown: state.activeDropdown === action.payload ? null : action.payload,
      };
    }

    case 'CLOSE_DROPDOWNS': {
      return {
        ...state,
        activeDropdown: null,
      };
    }

    case 'SET_MODAL': {
      return {
        ...state,
        modal: action.payload,
      };
    }

    case 'PUSH_CONFIRM': {
      return {
        ...state,
        modalStack: state.modal ? [...state.modalStack, state.modal] : state.modalStack,
        modal: action.payload,
      };
    }

    case 'CLOSE_MODAL': {
      const forceAll = Boolean(action.payload?.all || action.payload === true);
      const restoreParent = !forceAll && Boolean(state.modal?.isConfirm && state.modalStack.length);
      return {
        ...state,
        modal: restoreParent ? state.modalStack[state.modalStack.length - 1] : null,
        modalStack: restoreParent ? state.modalStack.slice(0, -1) : [],
      };
    }

    case 'SHOW_TOAST': {
      return {
        ...state,
        toast: { message: action.payload, visible: true },
      };
    }

    case 'HIDE_TOAST': {
      return {
        ...state,
        toast: { ...state.toast, visible: false },
      };
    }

    case 'UPDATE_STATE_S': {
      const nextS = typeof action.payload === 'function' ? action.payload(state.S) : action.payload;
      // Sync project progress from tasks
      const newS = {
        ...nextS,
        projects: (nextS.projects || []).map((project) => {
          const t = (nextS.tasks || []).filter((x) => x.pr === project.id);
          if (t.length) {
            const w = t.reduce((a, x) => a + (Number(x.est) || 8), 0);
            return {
              ...project,
              p: w > 0
                ? Math.round(t.reduce((a, x) => a + ((Number(x.p) || 0) * (Number(x.est) || 8)), 0) / w)
                : (Number(project.p) || 0),
            };
          }
          return { ...project, p: Number.isFinite(Number(project.p)) ? Number(project.p) : 0 };
        }),
      };
      // Keep state.me up-to-date with newS.users
      const updatedMe = state.me ? (newS.users || []).find((u) => u.id === state.me.id) || state.me : null;
      return {
        ...state,
        S: newS,
        me: updatedMe,
        role: updatedMe ? updatedMe.r : state.role,
      };
    }

    case 'SET_REMOTE_STATUS': {
      return { ...state, remoteStatus: action.payload.status, remoteError: action.payload.error || '' };
    }

    case 'SET_REMOTE_VERSION': {
      return { ...state, remoteVersion: action.payload };
    }

    case 'SYNC_REMOTE_VERSIONS': {
      const { rowVersions = {}, version } = action.payload;
      const S = applyRowVersions(state.S, rowVersions);
      const me = state.me ? S.users.find((user) => Number(user.id) === Number(state.me.id)) || state.me : null;
      return { ...state, S, me, remoteVersion: version ?? state.remoteVersion };
    }

    case 'HYDRATE_REMOTE': {
      const payload = action.payload;
      const S = payload.needsWorkspace ? emptyWorkspace(payload.user) : payload.S;
      const user = payload.needsWorkspace
        ? S.users[0]
        : (S.users || []).find((item) => Number(item.id) === Number(payload.user.id)) || payload.user;
      return {
        ...state,
        S,
        me: user,
        role: user.r || 'Employee',
        route: user.r === 'CEO' ? 'exec' : 'overview',
        Fl: {}, Q: '', BK: [], activeDropdown: null, modal: null, modalStack: [],
        remoteStatus: payload.needsWorkspace ? 'needs-workspace' : 'ready',
        remoteError: '',
        remoteVersion: payload.version ?? null,
        remoteWorkspaceId: payload.workspaceId ?? null,
      };
    }

    case 'HYDRATE_REMOTE_DATA': {
      const { S, user } = action.payload;
      const currentUser = (S.users || []).find((item) => Number(item.id) === Number(user.id)) || user;
      return {
        ...state,
        S,
        me: currentUser,
        role: currentUser.r || 'Employee',
        remoteStatus: 'ready',
        remoteError: '',
        remoteVersion: action.payload.version,
        remoteWorkspaceId: action.payload.workspaceId,
      };
    }

    case 'SET_BULK_SELECTION': {
      return {
        ...state,
        BK: action.payload,
      };
    }

    case 'RESET_ALL_DATA': {
      const freshSeed = seed();
      const me = state.me ? freshSeed.users.find((u) => u.e === state.me.e) || freshSeed.users[0] : freshSeed.users[0];
      return {
        ...state,
        S: freshSeed,
        me,
        role: me.r,
        Fl: {},
        Q: '',
        BK: [],
        activeDropdown: null,
        modal: null,
        modalStack: [],
      };
    }

    default:
      return state;
  }
}

export function AppProvider({ children, initialState: hydratedState }) {
  const [state, dispatch] = useReducer(appReducer, hydratedState || initialState);
  const [syncStatus, setSyncStatus] = React.useState('idle');
  const remoteVersionRef = React.useRef(null);
  const remoteRevisionRef = React.useRef(null);
  const workspaceIdRef = React.useRef(null);
  const lastSavedJsonRef = React.useRef('');
  const saveInFlightRef = React.useRef(false);
  const resourceMutationCountRef = React.useRef(0);
  const resourceMutationQueueRef = React.useRef(Promise.resolve());
  const authIdentityRef = React.useRef(null);
  const { S, me, role, route, Fl, Q, TB, DR, BK, sidebarCollapsed, activeDropdown, modal, toast: toastState } = state;
  const appStateRef = React.useRef(state);
  appStateRef.current = state;

  // Toast helper
  const toast = useCallback((msg) => {
    dispatch({ type: 'SHOW_TOAST', payload: msg });
  }, []);

  const makeRemoteSnapshot = useCallback((workspace) => ({
    ...workspace,
    users: (workspace.users || []).map((user) => {
      const { pw: _pw, password: _password, password_hash: _passwordHash, fails: _fails, lock: _lock, ...safeUser } = user;
      return safeUser;
    }),
    tasks: (workspace.tasks || []).map((task) => ({
      ...task,
      sub: Array.isArray(task.sub) ? task.sub : [],
      c: Array.isArray(task.c) ? task.c : [],
      ext: Array.isArray(task.ext) ? task.ext : [],
      att: Array.isArray(task.att) ? task.att : [],
      hs: Array.isArray(task.hs) ? task.hs : [],
      p: Number.isFinite(Number(task.p)) ? Number(task.p) : 0,
    })),
    projects: (workspace.projects || []).map((project) => ({
      ...project,
      team: Array.isArray(project.team) ? project.team : [],
      ms: Array.isArray(project.ms) ? project.ms : [],
      ext: Array.isArray(project.ext) ? project.ext : [],
      p: Number.isFinite(Number(project.p)) ? Number(project.p) : 0,
    })),
  }), []);

  const hydrateRemote = useCallback((result, preserveView = false) => {
    const snapshot = makeRemoteSnapshot(result.state);
    const authIdentity = authIdentityRef.current;
    const member = result.member || snapshot.users.find((user) => Number(user.id) === 1);
    const user = member ? { ...member, ...(authIdentity?.authUserId ? { authUserId: authIdentity.authUserId } : {}) } : member;
    appStateRef.current = { ...appStateRef.current, S: snapshot, me: user };
    remoteVersionRef.current = result.version;
    remoteRevisionRef.current = result.revision ?? remoteRevisionRef.current;
    workspaceIdRef.current = result.workspaceId;
    lastSavedJsonRef.current = JSON.stringify(snapshot);
    setSyncStatus('idle');
    dispatch({
      type: preserveView ? 'HYDRATE_REMOTE_DATA' : 'HYDRATE_REMOTE',
      payload: { S: snapshot, user, version: result.version, workspaceId: result.workspaceId },
    });
  }, [makeRemoteSnapshot]);

  const loadRemoteWorkspace = useCallback(async (preserveView = false) => {
    const result = await api.workspace();
    hydrateRemote(result, preserveView);
    return result;
  }, [hydrateRemote]);

  const hydrateNeedsWorkspace = useCallback((session) => {
    authIdentityRef.current = session.user;
    remoteVersionRef.current = null;
    remoteRevisionRef.current = null;
    workspaceIdRef.current = null;
    lastSavedJsonRef.current = '';
    dispatch({ type: 'HYDRATE_REMOTE', payload: { user: session.user, needsWorkspace: true } });
  }, []);

  const acceptAuthResponse = useCallback(async (session) => {
    authIdentityRef.current = session.user;
    if (session.needsWorkspace || !session.workspaceId) {
      hydrateNeedsWorkspace(session);
      return session;
    }
    await loadRemoteWorkspace();
    return session;
  }, [hydrateNeedsWorkspace, loadRemoteWorkspace]);

  useEffect(() => {
    if (!apiEnabled || hydratedState) return undefined;
    let active = true;
    api.session().then(async (session) => {
      if (!active) return;
      if (!session.authenticated) {
        dispatch({ type: 'SET_REMOTE_STATUS', payload: { status: 'signed-out' } });
        return;
      }
      authIdentityRef.current = session.user;
      if (session.needsWorkspace || !session.workspaceId) {
        hydrateNeedsWorkspace(session);
        return;
      }
      try {
        await loadRemoteWorkspace();
      } catch (error) {
        if (active) dispatch({ type: 'SET_REMOTE_STATUS', payload: { status: 'error', error: error.message } });
      }
    }).catch((error) => {
      if (active && error.status === 401) {
        dispatch({ type: 'SET_REMOTE_STATUS', payload: { status: 'signed-out' } });
      } else if (active) {
        dispatch({ type: 'SET_REMOTE_STATUS', payload: { status: 'error', error: error.message } });
      }
    });
    return () => { active = false; };
  }, [hydratedState, hydrateNeedsWorkspace, loadRemoteWorkspace]);

  const loginRemote = useCallback(async (email, password) => {
    const session = await api.login(email, password);
    return acceptAuthResponse(session);
  }, [acceptAuthResponse]);

  const registerRemote = useCallback(async (fullName, email, password) => {
    const session = await api.register(fullName, email, password);
    if (!session.confirmationRequired) await acceptAuthResponse(session);
    return session;
  }, [acceptAuthResponse]);

  const acceptRemoteInvite = useCallback(async (accessToken, refreshToken, password) => {
    const session = await api.acceptInvite(accessToken, refreshToken, password);
    await acceptAuthResponse(session);
    return session;
  }, [acceptAuthResponse]);

  const confirmRemoteEmail = useCallback(async (accessToken, refreshToken) => {
    const session = await api.confirmEmail(accessToken, refreshToken);
    await acceptAuthResponse(session);
    return session;
  }, [acceptAuthResponse]);

  const createRemoteWorkspace = useCallback(async (name) => {
    const current = makeRemoteSnapshot(S);
    current.cfg = { ...current.cfg, co: name, demo: 0, setup: 1 };
    try {
      const result = await api.createWorkspace(name, current);
      hydrateRemote(result);
      return result;
    } catch (error) {
      if (error?.status === 409 || error?.code === 'WORKSPACE_ALREADY_EXISTS') {
        return await loadRemoteWorkspace();
      }
      throw error;
    }
  }, [S, makeRemoteSnapshot, hydrateRemote, loadRemoteWorkspace]);

  const retryBootstrap = useCallback(async () => {
    dispatch({ type: 'SET_REMOTE_STATUS', payload: { status: 'checking' } });
    try {
      const session = await api.session();
      if (!session.authenticated) {
        dispatch({ type: 'SET_REMOTE_STATUS', payload: { status: 'signed-out' } });
        return;
      }
      authIdentityRef.current = session.user;
      if (session.needsWorkspace || !session.workspaceId) hydrateNeedsWorkspace(session);
      else await loadRemoteWorkspace();
    } catch (error) {
      dispatch({ type: 'SET_REMOTE_STATUS', payload: { status: 'error', error: error.message } });
    }
  }, [hydrateNeedsWorkspace, loadRemoteWorkspace]);

  const reloadRemoteWorkspace = useCallback(async () => {
    try {
      await loadRemoteWorkspace(true);
      toast('Workspace reloaded');
    } catch (error) {
      setSyncStatus('error');
      toast(`Could not reload: ${error.message}`);
    }
  }, [loadRemoteWorkspace, toast]);

  const inviteRemoteMember = useCallback(async (member) => {
    const result = await api.inviteMember(member);
    hydrateRemote(result, true);
    return result;
  }, [hydrateRemote]);

  const runRemoteResourceMutation = useCallback((request, preserveView = true) => {
    setSyncStatus('pending');
    resourceMutationCountRef.current += 1;
    const queued = resourceMutationQueueRef.current.then(async () => {
      while (saveInFlightRef.current) await new Promise((resolve) => setTimeout(resolve, 40));
      const result = await request(remoteVersionRef.current, appStateRef.current.S);
      hydrateRemote(result, preserveView);
      setSyncStatus('saved');
      setTimeout(() => setSyncStatus((current) => current === 'saved' ? 'idle' : current), 2000);
      return result;
    });
    resourceMutationQueueRef.current = queued.catch(() => {});
    return queued.catch((error) => {
      setSyncStatus(error.status === 409 ? 'conflict' : 'error');
      throw error;
    }).finally(() => {
      resourceMutationCountRef.current = Math.max(0, resourceMutationCountRef.current - 1);
    });
  }, [hydrateRemote]);

  const createRemoteProject = useCallback(async (project) => {
    const result = await runRemoteResourceMutation((version) => api.createProject(project, version));
    return result.item;
  }, [runRemoteResourceMutation]);
  const updateRemoteProject = useCallback(async (id, project, preserveView = false) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.updateProject(id, project, version, findRowVersion(workspace, 'projects', id)), preserveView);
    return result.item;
  }, [runRemoteResourceMutation]);
  const archiveRemoteProject = useCallback(async (id) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.archiveProject(id, version, findRowVersion(workspace, 'projects', id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const restoreRemoteProject = useCallback(async (id) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.restoreProject(id, version, findRowVersion(workspace, 'projects', id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const createRemoteTask = useCallback(async (task) => {
    const result = await runRemoteResourceMutation((version) => api.createTask(task, version));
    return result.item;
  }, [runRemoteResourceMutation]);
  const updateRemoteTask = useCallback(async (id, task) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.updateTask(id, task, version, findRowVersion(workspace, 'tasks', id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const archiveRemoteTask = useCallback(async (id) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.archiveTask(id, version, findRowVersion(workspace, 'tasks', id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const restoreRemoteTask = useCallback(async (id) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.restoreTask(id, version, findRowVersion(workspace, 'tasks', id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const updateRemoteMember = useCallback(async (id, patch) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.updateUser(id, patch, version, findRowVersion(workspace, 'users', id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const archiveRemoteMember = useCallback(async (id) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.archiveUser(id, version, findRowVersion(workspace, 'users', id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const updateRemoteProfile = useCallback(async (patch) => {
    const result = await runRemoteResourceMutation((version, workspace) => api.updateMyProfile(patch, version, findRowVersion(workspace, 'users', appStateRef.current.me?.id)));
    return result.item;
  }, [runRemoteResourceMutation]);
  const updateRemoteSettings = useCallback(async (patch) => {
    const result = await runRemoteResourceMutation((version) => api.updateSettings(patch, version));
    return result.settings;
  }, [runRemoteResourceMutation]);
  const updateRemoteRole = useCallback(async (roleName, permission) => {
    const result = await runRemoteResourceMutation((version) => api.updateRole(roleName, permission, version));
    return result.permission;
  }, [runRemoteResourceMutation]);

  const resetRemoteMemberPassword = useCallback((id) => api.resetMemberPassword(id), []);
  const changeRemotePassword = useCallback((password) => api.changePassword(password), []);
  const uploadRemoteAttachment = useCallback(async (taskId, file) => {
    setSyncStatus('uploading');
    try {
      const result = await api.uploadAttachment(taskId, file);
      hydrateRemote(result, true);
      toast('File attached to the task');
      return result.attachment;
    } catch (error) {
      setSyncStatus('error');
      throw error;
    }
  }, [hydrateRemote, toast]);
  const getRemoteAttachmentUrl = useCallback((taskId, attachmentId) => api.attachmentDownload(taskId, attachmentId), []);

  const retryRemoteSave = useCallback(async () => {
    if (saveInFlightRef.current || resourceMutationCountRef.current || !state.remoteWorkspaceId) return;
    saveInFlightRef.current = true;
    setSyncStatus('pending');
    try {
      try {
        const latestWs = await api.workspace();
        if (latestWs?.version) {
          remoteVersionRef.current = latestWs.version;
        }
      } catch {
        // Fall back to existing ref if lookup fails
      }
      const snapshot = makeRemoteSnapshot(S);
      const result = await api.saveWorkspace(snapshot, remoteVersionRef.current);
      remoteVersionRef.current = result.version;
      remoteRevisionRef.current = result.revision ?? remoteRevisionRef.current;
      const syncedSnapshot = applyRowVersions(appStateRef.current.S, result.rowVersions);
      const currentUser = appStateRef.current.me
        ? syncedSnapshot.users.find((item) => Number(item.id) === Number(appStateRef.current.me.id)) || appStateRef.current.me
        : null;
      appStateRef.current = { ...appStateRef.current, S: syncedSnapshot, me: currentUser, remoteVersion: result.version };
      lastSavedJsonRef.current = JSON.stringify(snapshot);
      dispatch({ type: 'SYNC_REMOTE_VERSIONS', payload: { rowVersions: result.rowVersions, version: result.version } });
      setSyncStatus('saved');
      setTimeout(() => setSyncStatus((current) => current === 'saved' ? 'idle' : current), 2000);
      toast('Workspace saved');
    } catch (error) {
      setSyncStatus(error.status === 409 ? 'conflict' : 'error');
      toast(`Could not save changes: ${error.message}`);
    } finally {
      saveInFlightRef.current = false;
    }
  }, [S, state.remoteWorkspaceId, makeRemoteSnapshot, toast]);
  useEffect(() => {
    if (!apiEnabled || state.remoteStatus !== 'ready' || !state.remoteWorkspaceId) return undefined;
    const snapshot = makeRemoteSnapshot(S);
    const serialized = JSON.stringify(snapshot);
    if (serialized === lastSavedJsonRef.current) return undefined;
    setSyncStatus('pending');
    let cancelled = false;
    let timer;
    const save = async () => {
      if (saveInFlightRef.current || resourceMutationCountRef.current) {
        timer = setTimeout(save, 120);
        return;
      }
      saveInFlightRef.current = true;
      try {
        const result = await api.saveWorkspace(snapshot, remoteVersionRef.current);
        remoteVersionRef.current = result.version;
        remoteRevisionRef.current = result.revision ?? remoteRevisionRef.current;
        const syncedSnapshot = applyRowVersions(appStateRef.current.S, result.rowVersions);
        const currentUser = appStateRef.current.me
          ? syncedSnapshot.users.find((item) => Number(item.id) === Number(appStateRef.current.me.id)) || appStateRef.current.me
          : null;
        appStateRef.current = { ...appStateRef.current, S: syncedSnapshot, me: currentUser, remoteVersion: result.version };
        lastSavedJsonRef.current = serialized;
        dispatch({ type: 'SYNC_REMOTE_VERSIONS', payload: { rowVersions: result.rowVersions, version: result.version } });
        if (!cancelled) {
          setSyncStatus('saved');
          setTimeout(() => setSyncStatus((current) => current === 'saved' ? 'idle' : current), 2000);
        }
      } catch (error) {
        if (!cancelled) {
          setSyncStatus(error.status === 409 ? 'conflict' : 'error');
          dispatch({ type: 'SHOW_TOAST', payload: `Could not save changes: ${error.message}` });
        }
      } finally {
        saveInFlightRef.current = false;
      }
    };
    timer = setTimeout(save, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [S, state.remoteStatus, state.remoteWorkspaceId, makeRemoteSnapshot]);

  useEffect(() => {
    if (!apiEnabled || state.remoteStatus !== 'ready' || !state.remoteWorkspaceId) return undefined;
    let cancelled = false;
    const pollVersion = async () => {
      if (cancelled || document.visibilityState === 'hidden' || saveInFlightRef.current || resourceMutationCountRef.current) return;
      try {
        const result = await api.workspaceVersion();
        if (cancelled || result.revision === remoteRevisionRef.current) return;
        const localSnapshot = makeRemoteSnapshot(S);
        if (JSON.stringify(localSnapshot) !== lastSavedJsonRef.current) {
          setSyncStatus('conflict');
          return;
        }
        await loadRemoteWorkspace(true);
      } catch (error) {
        if (cancelled) return;
        if (error.status === 401) {
          await api.logout().catch(() => {});
          dispatch({ type: 'LOGOUT' });
        } else if (error.status >= 500) {
          setSyncStatus('error');
        }
      }
    };
    const timer = window.setInterval(pollVersion, 10000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') pollVersion();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [S, state.remoteStatus, state.remoteWorkspaceId, makeRemoteSnapshot, loadRemoteWorkspace]);

  useEffect(() => {
    if (toastState.visible) {
      const timer = setTimeout(() => {
        dispatch({ type: 'HIDE_TOAST' });
      }, 2200);
      return () => clearTimeout(timer);
    }
  }, [toastState.visible, toastState.message]);

  // Notifications helper
  const note = useCallback(
    (m, to) => {
      dispatch({
        type: 'UPDATE_STATE_S',
        payload: (curr) => {
          const notif = [{ m, r: 0, to: to ?? (me ? me.id : curr.users?.[0]?.id) }, ...(curr.notif || [])];
          return { ...curr, notif };
        },
      });
      toast(m);
    },
    [me, toast]
  );

  // Activity logger helper
  const log = useCallback(
    (m, user, before, after) => {
      const u = user || me || S.users[0];
      const entry = Object.freeze({
        t: nw(),
        ym: dt(0).slice(0, 7),
        u: u.n,
        m,
        b: before == null ? '' : String(before),
        a: after == null ? '' : String(after),
        dv: dv(),
      });
      dispatch({
        type: 'UPDATE_STATE_S',
        payload: (curr) => ({ ...curr, alog: [entry, ...(curr.alog || [])] }),
      });
    },
    [me, S.users]
  );

  // Sync document title, logo, theme, accent color
  useEffect(() => {
    if (S.cfg && S.cfg.co) {
      document.title = `${S.cfg.co} - Workspace`;
    }
    if (S.cfg?.logo) {
      let icon = document.querySelector("link[rel~='icon']");
      if (!icon) {
        icon = document.createElement('link');
        icon.rel = 'icon';
        document.head.appendChild(icon);
      }
      icon.href = S.cfg.logo;
    }
    const ac = (me && me.ac) || S.cfg.ac;
    const rootEl = document.documentElement;
    let storedTheme = null;
    try {
      storedTheme = me ? window.localStorage.getItem(`orvexa.theme.${me.id}`) : null;
    } catch {
      // Private browsing or storage policy can disable local storage.
    }
    const theme = me?.th || storedTheme;
    if (theme === 'dark' || theme === 'light') rootEl.dataset.theme = theme;
    else delete rootEl.dataset.theme;
    if (ac) {
      rootEl.style.setProperty('--ac', ac);
      rootEl.style.setProperty('--sb', ac);

      // Calculate relative luminance for high-contrast text on bright/gold accents
      let isLightAccent = false;
      if (ac.startsWith('#')) {
        let hex = ac.replace('#', '');
        if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
        const r = parseInt(hex.substring(0, 2), 16);
        const g = parseInt(hex.substring(2, 4), 16);
        const b = parseInt(hex.substring(4, 6), 16);
        const yiq = (r * 299 + g * 587 + b * 114) / 1000;
        isLightAccent = yiq >= 155;
      }
      if (isLightAccent) {
        rootEl.style.setProperty('--ac-tx', '#0f1230');
        rootEl.style.setProperty('--sb-tx', '#0f1230');
        rootEl.style.setProperty('--sb-active-bg', '#0f1230');
        rootEl.style.setProperty('--sb-active-tx', '#ffffff');
        rootEl.style.setProperty('--sb-badge-bg', 'rgba(0, 0, 0, 0.08)');
        rootEl.style.setProperty('--sb-card-bg', 'rgba(0, 0, 0, 0.06)');
        rootEl.style.setProperty('--sb-card-border', 'rgba(0, 0, 0, 0.1)');
        rootEl.style.setProperty('--sb-btn-bg', '#0f1230');
        rootEl.style.setProperty('--sb-btn-tx', '#ffffff');
      } else {
        rootEl.style.removeProperty('--ac-tx');
        rootEl.style.removeProperty('--sb-tx');
        rootEl.style.removeProperty('--sb-active-bg');
        rootEl.style.removeProperty('--sb-active-tx');
        rootEl.style.removeProperty('--sb-badge-bg');
        rootEl.style.removeProperty('--sb-card-bg');
        rootEl.style.removeProperty('--sb-card-border');
        rootEl.style.removeProperty('--sb-btn-bg');
        rootEl.style.removeProperty('--sb-btn-tx');
      }
    } else {
      rootEl.style.removeProperty('--ac');
      rootEl.style.removeProperty('--sb');
      rootEl.style.removeProperty('--ac-tx');
      rootEl.style.removeProperty('--sb-tx');
      rootEl.style.removeProperty('--sb-active-bg');
      rootEl.style.removeProperty('--sb-active-tx');
      rootEl.style.removeProperty('--sb-badge-bg');
      rootEl.style.removeProperty('--sb-card-bg');
      rootEl.style.removeProperty('--sb-card-border');
      rootEl.style.removeProperty('--sb-btn-bg');
      rootEl.style.removeProperty('--sb-btn-tx');
    }
  }, [S.cfg, me]);

  // Route hash change listener
  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash.slice(1);
      if (hash && hash !== route) {
        dispatch({ type: 'SET_ROUTE', payload: hash });
      }
    };
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [route]);

  // Sync window.location.hash when route changes
  const navigate = useCallback((r) => {
    window.location.hash = r;
    dispatch({ type: 'SET_ROUTE', payload: r });
  }, []);

  // Global click to close dropdowns
  useEffect(() => {
    const handleGlobalClick = (e) => {
      if (!e.target.closest('.hw')) {
        dispatch({ type: 'CLOSE_DROPDOWNS' });
      }
    };
    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, []);

  // Global ESC to close modal or dropdowns
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (modal) {
          dispatch({ type: 'CLOSE_MODAL' });
        } else if (activeDropdown) {
          dispatch({ type: 'CLOSE_DROPDOWNS' });
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [modal, activeDropdown]);

  // Core Computed Helpers
  const un = useCallback((id) => (S.users.find((u) => u.id === id) || {}).n || '—', [S.users]);
  const pn = useCallback((id) => (S.projects.find((p) => p.id === id) || {}).n || '—', [S.projects]);
  const tn = useCallback((id) => (S.tasks.find((t) => t.id === id) || {}).t || '—', [S.tasks]);
  const can = useCallback(() => role === 'Admin' || role === 'Manager', [role]);
  const see = useCallback(() => role !== 'Employee', [role]);

  const cap = useCallback(
    (k) => {
      if (role === 'Admin') return true;
      const rolePerm = S.perm?.[role] || DEFAULT_ROLE_PERMISSIONS[role] || { cp: [] };
      return (rolePerm.cp || []).includes(k);
    },
    [role, S.perm]
  );

  const pa = useCallback(
    (k) => {
      if (role === 'Admin') return true;
      const targetKey = k === 'people' ? 'users' : k;
      const rolePerm = S.perm?.[role] || DEFAULT_ROLE_PERMISSIONS[role] || { pg: [] };
      const permPgs = rolePerm.pg || [];
      const userEx = (me && me.ex) || [];
      if (targetKey === 'users') {
        return ['Manager', 'CEO'].includes(role) || permPgs.includes('users') || userEx.includes('users');
      }
      return permPgs.includes(targetKey) || userEx.includes(targetKey);
    },
    [role, S.perm, me]
  );

  const mydeps = useCallback(() => {
    if (!me) return [];
    return [me.d, ...Object.keys(S.cfg.dh || {}).filter((d) => S.cfg.dh[d] === me.id)];
  }, [me, S.cfg.dh]);

  const vis = useCallback(
    (p) => {
      if (!me) return false;
      if (role === 'Employee') {
        return (p.team || []).includes(me.id) || S.tasks.some((t) => t.pr === p.id && t.a === me.id);
      }
      if (role !== 'Manager') return true; // Admin / CEO
      if (p.pm === me.id) return true;
      const deps = mydeps();
      return [p.pm, ...(p.team || [])].some((i) => deps.includes((S.users.find((u) => u.id === i) || {}).d));
    },
    [me, role, S.tasks, S.users, mydeps]
  );

  const vu = useCallback(
    (u) => {
      if (!me) return false;
      if (role === 'Employee') return u.d === me.d;
      if (role !== 'Manager') return true;
      return mydeps().includes(u.d);
    },
    [me, role, mydeps]
  );

  const vr = useCallback(
    (u) => {
      if (!me) return false;
      if (role === 'Employee') return u.id === me.id;
      return vu(u);
    },
    [me, role, vu]
  );

  const vp = useCallback(() => S.projects.filter(vis), [S.projects, vis]);

  const vt = useCallback(() => {
    if (!me) return [];
    return S.tasks.filter(
      (t) =>
        t.a === me.id ||
        (role !== 'Employee' && vis(S.projects.find((p) => p.id === t.pr) || { pm: 0, team: [] }))
    );
  }, [me, role, S.tasks, S.projects, vis]);

  const ld = useCallback(
    (u) => {
      if (!u) return 0;
      const openHours = S.tasks
        .filter((t) => t.a === u.id && t.s !== 'Done')
        .reduce((a, t) => a + (t.est || 8), 0);
      return Math.round((openHours / (u.cap || 40)) * 100);
    },
    [S.tasks]
  );

  const blk = useCallback(
    (t) => Boolean(t.dep && S.tasks.some((x) => x.id === t.dep && x.s !== 'Done')),
    [S.tasks]
  );

  const canP = useCallback(
    (p) => role === 'Admin' || (role === 'Manager' && me && p.pm === me.id),
    [role, me]
  );

  const canEditT = useCallback(
    (t) => can() || (role === 'Employee' && me && t.cr === me.id && t.a === me.id),
    [can, role, me]
  );

  const canApr = useCallback(
    (k, x) =>
      Boolean(
        x &&
          x.req &&
          (role === 'Admin' ||
            (role === 'CEO' && cap('approve')) ||
            (role === 'Manager' &&
              cap('approve') &&
              x.req.lv === 'm' &&
              vis(k === 't' ? S.projects.find((p) => p.id === x.pr) || { pm: 0, team: [] } : x)))
      ),
    [role, cap, vis, S.projects]
  );

  const cmOk = useCallback(
    (c) => Boolean(me && (role === 'Admin' || (c[4] ? c[4] === me.id : c[0] === me.n))),
    [role, me]
  );

  const nf = useCallback(() => {
    if (!me) return [];
    return (S.notif || []).filter((n) => !n.to || [].concat(n.to).includes(me.id));
  }, [S.notif, me]);

  // Modal helpers
  const openModal = useCallback((title, content, options = {}) => {
    dispatch({
      type: 'SET_MODAL',
      payload: { title, content, ...options },
    });
  }, []);

  const closeModal = useCallback((all = false) => {
    dispatch({ type: 'CLOSE_MODAL', payload: typeof all === 'boolean' ? { all } : all });
  }, []);

  const openConfirm = useCallback((message, onConfirm) => {
    dispatch({
      type: 'PUSH_CONFIRM',
      payload: {
        title: 'Please confirm',
        message,
        isConfirm: true,
        onConfirm,
      },
    });
  }, []);

  // Bulk actions on tasks
  const bkT = useCallback((id, checked) => {
    dispatch({
      type: 'SET_BULK_SELECTION',
      payload: checked ? [...new Set([...BK, id])] : BK.filter((x) => x !== id),
    });
  }, [BK]);

  const bkAll = useCallback((checked, ids) => {
    dispatch({
      type: 'SET_BULK_SELECTION',
      payload: checked ? [...new Set([...BK, ...ids])] : BK.filter((x) => !ids.includes(x)),
    });
  }, [BK]);

  const clearBulk = useCallback(() => {
    dispatch({ type: 'SET_BULK_SELECTION', payload: [] });
  }, []);

  const setFilter = useCallback((filters) => {
    dispatch({ type: 'SET_FILTERS', payload: filters });
  }, []);

  // Update State Mutations Helper
  const mutateS = useCallback((updater) => {
    dispatch({ type: 'UPDATE_STATE_S', payload: updater });
  }, []);

  // Actions
  const loginUser = useCallback(
    (user) => {
      dispatch({ type: 'LOGIN', payload: user });
      log('Signed in', user);
      checkReminders(
        { ...S, me: user, role: user.r },
        { vis, projects: S.projects, tasks: S.tasks },
        (notif) => {
          mutateS((curr) => ({ ...curr, notif: [notif, ...curr.notif] }));
        },
        toast
      );
    },
    [S, log, vis, mutateS, toast]
  );

  const logoutUser = useCallback(async () => {
    if (apiEnabled) {
      try {
        await api.logout();
      } catch (error) {
        toast(`Could not sign out: ${error.message}`);
        return;
      }
    } else {
      log('Signed out');
    }
    dispatch({ type: 'LOGOUT' });
    setSyncStatus('idle');
  }, [log, toast]);

  const resetAllData = useCallback(() => {
    if (apiEnabled) return;
    dispatch({ type: 'RESET_ALL_DATA' });
    toast('Demo data reset');
  }, [toast]);

  const value = useMemo(
    () => ({
      state,
      S,
      me,
      role,
      route,
      Fl,
      Q,
      TB,
      DR,
      BK,
      sidebarCollapsed,
      activeDropdown,
      modal,
      toastState,
      remoteMode: apiEnabled,
      remoteStatus: state.remoteStatus,
      remoteError: state.remoteError,
      syncStatus,
      loginRemote,
      registerRemote,
      acceptRemoteInvite,
      confirmRemoteEmail,
      createRemoteWorkspace,
      retryBootstrap,
      reloadRemoteWorkspace,
      inviteRemoteMember,
      resetRemoteMemberPassword,
      changeRemotePassword,
      createRemoteProject,
      updateRemoteProject,
      archiveRemoteProject,
      restoreRemoteProject,
      createRemoteTask,
      updateRemoteTask,
      archiveRemoteTask,
      restoreRemoteTask,
      updateRemoteMember,
      archiveRemoteMember,
      updateRemoteProfile,
      updateRemoteSettings,
      updateRemoteRole,
      uploadRemoteAttachment,
      getRemoteAttachmentUrl,
      retryRemoteSave,
      dispatch,
      setFilter,
      toast,
      note,
      log,
      navigate,
      openModal,
      closeModal,
      openConfirm,
      bkT,
      bkAll,
      clearBulk,
      mutateS,
      loginUser,
      logoutUser,
      resetAllData,
      // Computed helpers
      un,
      pn,
      tn,
      can,
      see,
      cap,
      pa,
      mydeps,
      vis,
      vu,
      vr,
      vp,
      vt,
      ld,
      blk,
      canP,
      canEditT,
      canApr,
      cmOk,
      nf,
      eff,
      fin,
      late,
      dif,
      fd,
      dt,
    }),
    [
      state,
      S,
      me,
      role,
      route,
      Fl,
      Q,
      TB,
      DR,
      BK,
      sidebarCollapsed,
      activeDropdown,
      modal,
      toastState,
      syncStatus,
      loginRemote,
      registerRemote,
      acceptRemoteInvite,
      confirmRemoteEmail,
      createRemoteWorkspace,
      retryBootstrap,
      reloadRemoteWorkspace,
      inviteRemoteMember,
      resetRemoteMemberPassword,
      changeRemotePassword,
      createRemoteProject,
      updateRemoteProject,
      archiveRemoteProject,
      restoreRemoteProject,
      createRemoteTask,
      updateRemoteTask,
      archiveRemoteTask,
      restoreRemoteTask,
      updateRemoteMember,
      archiveRemoteMember,
      updateRemoteProfile,
      updateRemoteSettings,
      updateRemoteRole,
      uploadRemoteAttachment,
      getRemoteAttachmentUrl,
      retryRemoteSave,
      setFilter,
      toast,
      note,
      log,
      navigate,
      openModal,
      closeModal,
      openConfirm,
      bkT,
      bkAll,
      clearBulk,
      mutateS,
      loginUser,
      logoutUser,
      resetAllData,
      un,
      pn,
      tn,
      can,
      see,
      cap,
      pa,
      mydeps,
      vis,
      vu,
      vr,
      vp,
      vt,
      ld,
      blk,
      canP,
      canEditT,
      canApr,
      cmOk,
      nf,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
