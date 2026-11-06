import React, { createContext, useReducer, useEffect, useCallback, useMemo } from 'react';
import { seed } from '../data/seed';
import { dt, fd, dif, nw, eff, fin, late } from '../utils/dateUtils';
import { dv } from '../utils/uiUtils';
import { checkReminders } from '../utils/authUtils';

export const AppContext = createContext(null);

const INITIAL_SEED = seed();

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
      const restoreParent = Boolean(state.modal?.isConfirm && state.modalStack.length);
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
            const w = t.reduce((a, x) => a + (x.est || 8), 0);
            return { ...project, p: Math.round(t.reduce((a, x) => a + x.p * (x.est || 8), 0) / w) };
          }
          return project;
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
  const { S, me, role, route, Fl, Q, TB, DR, BK, sidebarCollapsed, activeDropdown, modal, toast: toastState } = state;

  // Toast helper
  const toast = useCallback((msg) => {
    dispatch({ type: 'SHOW_TOAST', payload: msg });
  }, []);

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
    } else {
      rootEl.style.removeProperty('--ac');
      rootEl.style.removeProperty('--sb');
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
    (k) => role === 'Admin' || ((S.perm[role] || { cp: [] }).cp || []).includes(k),
    [role, S.perm]
  );

  const pa = useCallback(
    (k) => {
      if (role === 'Admin') return true;
      const permPgs = (S.perm[role] || { pg: [] }).pg || [];
      const userEx = (me && me.ex) || [];
      return (permPgs.includes(k) || userEx.includes(k)) && k !== 'users';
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
            role === 'CEO' ||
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
    return S.notif.filter((n) => !n.to || [].concat(n.to).includes(me.id));
  }, [S.notif, me]);

  // Modal helpers
  const openModal = useCallback((title, content, options = {}) => {
    dispatch({
      type: 'SET_MODAL',
      payload: { title, content, ...options },
    });
  }, []);

  const closeModal = useCallback(() => {
    dispatch({ type: 'CLOSE_MODAL' });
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

  const logoutUser = useCallback(() => {
    log('Signed out');
    dispatch({ type: 'LOGOUT' });
  }, [log]);

  const resetAllData = useCallback(() => {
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
