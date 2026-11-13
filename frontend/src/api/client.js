const rawBaseUrl = import.meta.env.VITE_API_BASE_URL || '';
export const API_BASE_URL = rawBaseUrl.trim().replace(/\/$/, '');
export const apiEnabled = Boolean(API_BASE_URL);

const TOKEN_KEY = 'orvexa_auth_token';

export const getStoredToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

export const setStoredToken = (token) => {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors in restrictive environments
  }
};

export class ApiClientError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', requestId = '', fields } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fields = fields;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(path, options = {}, { retryRead = false } = {}) {
  const attempts = retryRead ? 3 : 1;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const storedToken = getStoredToken();
      const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        cache: options.method && options.method !== 'GET' ? options.cache : 'no-store',
        credentials: 'include',
        headers: {
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          'X-Request-Id': globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          ...(storedToken ? { Authorization: `Bearer ${storedToken}`, 'X-Session-Token': storedToken } : {}),
          ...options.headers,
        },
      });
      if (response.status >= 500 && retryRead && attempt + 1 < attempts) {
        await sleep(150 * (2 ** attempt));
        continue;
      }
      if (response.status === 204) return null;
      const data = await response.json().catch(() => ({}));
      if (data?.token) {
        setStoredToken(data.token);
      }
      const sessionHeader = response.headers.get('X-Session-Token');
      if (sessionHeader) {
        setStoredToken(sessionHeader);
      }
      if (!response.ok) {
        if (response.status === 401) {
          setStoredToken(null);
        }
        const detail = data.error || {};
        throw new ApiClientError(detail.message || `Request failed (${response.status}).`, {
          status: response.status,
          code: detail.code,
          requestId: detail.requestId || response.headers.get('X-Request-Id') || '',
          fields: detail.fields,
        });
      }
      return data;
    } catch (error) {
      lastError = error instanceof ApiClientError
        ? error
        : new ApiClientError('Could not reach the backend. Check the API server and try again.');
      if (lastError.status || !retryRead || attempt + 1 >= attempts) throw lastError;
      await sleep(150 * (2 ** attempt));
    }
  }
  throw lastError;
}

const json = (method, body, headers = {}) => ({
  method,
  body: JSON.stringify(body),
  headers,
});
const versionHeader = (version) => ({ 'If-Match': `"${version}"` });
const resourceVersionHeaders = (version, recordVersion) => ({
  ...versionHeader(version),
  ...(recordVersion ? { 'If-Record-Match': `"${recordVersion}"` } : {}),
});

export const api = {
  session: () => request('/api/auth/session', {}, { retryRead: true }),
  login: (email, password) => request('/api/auth/login', json('POST', { email, password })),
  register: (fullName, email, password) => request('/api/auth/register', json('POST', { fullName, email, password })),
  acceptInvite: (accessToken, refreshToken, password) => request('/api/auth/accept-invite', json('POST', { accessToken, refreshToken, password })),
  confirmEmail: (accessToken, refreshToken) => request('/api/auth/confirm-email', json('POST', { accessToken, refreshToken })),
  getInviteInfo: (token) => request(`/api/auth/invite-info?token=${encodeURIComponent(token)}`, {}, { retryRead: true }),
  logout: async () => {
    try {
      return await request('/api/auth/logout', json('POST', {}));
    } finally {
      setStoredToken(null);
    }
  },
  resetPassword: (email) => request('/api/auth/password-reset', json('POST', { email })),
  changePassword: (password) => request('/api/auth/password', json('PUT', { password })),
  workspace: () => request('/api/workspace', {}, { retryRead: true }),
  workspaceVersion: () => request('/api/workspace/version', {}, { retryRead: true }),
  activity: (params = '') => request(`/api/activity${params ? `?${params}` : ''}`, {}, { retryRead: true }),
  reportSummary: () => request('/api/reports/summary', {}, { retryRead: true }),
  getSettings: () => request('/api/settings', {}, { retryRead: true }),
  updateSettings: (patch, version) => request('/api/settings', json('PATCH', patch, versionHeader(version))),
  getRoles: () => request('/api/roles', {}, { retryRead: true }),
  updateRole: (role, permission, version) => request(`/api/roles/${encodeURIComponent(role)}`, json('PATCH', { permission }, versionHeader(version))),
  createWorkspace: (name, state) => request('/api/workspace', json('POST', { name, state })),
  saveWorkspace: (state, version) => request('/api/workspace', json('PUT', { state }, { 'If-Match': `"${version}"` })),
  listProjects: (params = '') => request(`/api/projects${params ? `?${params}` : ''}`, {}, { retryRead: true }),
  getProject: (id) => request(`/api/projects/${id}`, {}, { retryRead: true }),
  createProject: (project, version) => request('/api/projects', json('POST', { project }, versionHeader(version))),
  updateProject: (id, project, version, recordVersion) => request(`/api/projects/${id}`, json('PATCH', { project }, resourceVersionHeaders(version, recordVersion))),
  archiveProject: (id, version, recordVersion) => request(`/api/projects/${id}`, { method: 'DELETE', headers: resourceVersionHeaders(version, recordVersion) }),
  restoreProject: (id, version, recordVersion) => request(`/api/projects/${id}/restore`, json('POST', {}, resourceVersionHeaders(version, recordVersion))),
  listTasks: (params = '') => request(`/api/tasks${params ? `?${params}` : ''}`, {}, { retryRead: true }),
  getTask: (id) => request(`/api/tasks/${id}`, {}, { retryRead: true }),
  createTask: (task, version) => request('/api/tasks', json('POST', { task }, versionHeader(version))),
  updateTask: (id, task, version, recordVersion) => request(`/api/tasks/${id}`, json('PATCH', { task }, resourceVersionHeaders(version, recordVersion))),
  archiveTask: (id, version, recordVersion) => request(`/api/tasks/${id}`, { method: 'DELETE', headers: resourceVersionHeaders(version, recordVersion) }),
  restoreTask: (id, version, recordVersion) => request(`/api/tasks/${id}/restore`, json('POST', {}, resourceVersionHeaders(version, recordVersion))),
  listUsers: (params = '') => request(`/api/employees${params ? `?${params}` : ''}`, {}, { retryRead: true }),
  listEmployees: (params = '') => request(`/api/employees${params ? `?${params}` : ''}`, {}, { retryRead: true }),
  getUser: (id) => request(`/api/employees/${id}`, {}, { retryRead: true }),
  updateUser: (id, patch, version, recordVersion) => request(`/api/employees/${id}`, json('PATCH', patch, resourceVersionHeaders(version, recordVersion))),
  updateMyProfile: (patch, version, recordVersion) => request('/api/employees/me', json('PATCH', patch, resourceVersionHeaders(version, recordVersion))),
  archiveUser: (id, version, recordVersion) => request(`/api/employees/${id}`, { method: 'DELETE', headers: resourceVersionHeaders(version, recordVersion) }),
  inviteMember: (member) => request('/api/employees/invitations', json('POST', {
    ...member,
    displayName: member.displayName || member.name,
  })),
  resetMemberPassword: (id) => request(`/api/employees/${id}/password-reset`, json('POST', {})),
  createAttachmentUpload: (taskId, file) => request(`/api/tasks/${taskId}/attachments`, json('POST', {
    name: file.name,
    type: file.type || 'application/octet-stream',
    size: file.size,
  })),
  uploadAttachment: async (taskId, file) => {
    const upload = await api.createAttachmentUpload(taskId, file);
    const response = await fetch(upload.url, {
      method: 'PUT',
      credentials: 'omit',
      headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' },
      body: file,
    });
    if (!response.ok) throw new ApiClientError('File upload failed. Try again.', { status: response.status, code: 'UPLOAD_FAILED' });
    return request(`/api/tasks/${taskId}/attachments/${upload.id}/complete`, json('POST', {}));
  },
  attachmentDownload: async (taskId, attachmentId) => {
    const { url } = await request(`/api/tasks/${taskId}/attachments/${attachmentId}/download`, {}, { retryRead: true });
    return url;
  },
};
