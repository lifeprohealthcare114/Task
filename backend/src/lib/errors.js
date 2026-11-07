export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function assertSupabaseConfigured(config, needsAuth = true) {
  const ready = needsAuth ? config.authReady : config.supabaseReady;
  if (!ready) {
    throw new ApiError(503, 'BACKEND_NOT_CONFIGURED', 'The Supabase backend is not configured yet. Add the required values to backend/.env.');
  }
}

export function throwSupabaseError(error, fallback = 'The request could not be completed.') {
  if (!error) return;
  if (error.code === '23505') throw new ApiError(409, 'ALREADY_EXISTS', 'A record with those details already exists.');
  if (error.code === 'PGRST116') throw new ApiError(404, 'NOT_FOUND', 'The requested record was not found.');
  if (error.message?.includes('VERSION_CONFLICT') || error.message?.includes('ROW_VERSION_CONFLICT') || error.message?.includes('DOCUMENT_VERSION_CONFLICT')) {
    throw new ApiError(409, 'VERSION_CONFLICT', 'This record changed elsewhere. Reload it and review the latest data.');
  }
  if (error.message?.includes('ATTACHMENT_NOT_PENDING')) throw new ApiError(409, 'ATTACHMENT_NOT_PENDING', 'This upload is no longer available. Upload the file again.');
  if (error.message?.includes('ATTACHMENT_NOT_OWNER')) throw new ApiError(403, 'FORBIDDEN', 'Only the member who uploaded this file can complete the upload.');
  if (error.message?.includes('NOT_AUTHORIZED')) throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to do that.');
  throw new ApiError(400, 'SUPABASE_REQUEST_FAILED', fallback);
}
