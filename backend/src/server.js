import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { config } from './config.js';
import { ApiError } from './lib/errors.js';
import { createAdminClient } from './lib/supabase.js';
import { csrfProtection } from './middleware/csrf.js';
import { authRouter } from './routes/auth.js';
import { workspaceRouter } from './routes/workspace.js';
import { attachmentRouter } from './routes/attachments.js';
import { resourceRouter } from './routes/resources.js';

const app = express();
app.locals.config = config;
app.disable('x-powered-by');
if (config.env === 'production') app.set('trust proxy', 1);

app.use(pinoHttp({
  genReqId: (req, res) => {
    const candidate = req.get('x-request-id') || '';
    const id = /^[A-Za-z0-9._:-]{1,100}$/.test(candidate) ? candidate : randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  redact: [
    'req.headers.cookie', 'req.headers.authorization', 'req.body.password', 'req.body.token',
    'req.body.accessToken', 'req.body.refreshToken',
  ],
  quietReqLogger: true,
}));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || config.origins.includes(origin)) return callback(null, true);
    return callback(new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'This request origin is not allowed.'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'If-Match', 'If-Record-Match', 'X-Request-Id', 'Authorization', 'X-Session-Token'],
  exposedHeaders: ['ETag', 'X-Request-Id', 'X-Session-Token'],
  maxAge: 600,
}));
app.use(express.json({ limit: '8mb', strict: true }));
app.use(csrfProtection(config));

app.get('/health/live', (_req, res) => res.json({ status: 'ok', service: 'orvexa-api' }));
app.get('/health/ready', async (_req, res) => {
  if (!config.supabaseReady) return res.status(503).json({ status: 'not_ready', supabase: false });
  try {
    const admin = createAdminClient(config);
    const { error } = await admin.from('workspaces').select('id').limit(1);
    if (error) return res.status(503).json({ status: 'not_ready', supabase: false });
    return res.json({ status: 'ready', supabase: true });
  } catch {
    return res.status(503).json({ status: 'not_ready', supabase: false });
  }
});

app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api/auth', authRouter(config));
app.use('/api/workspace/members/invite', rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use(['/api/employees/invitations', '/api/users/invitations'], rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use(['/api/employees/:id/password-reset', '/api/users/:id/password-reset', '/api/workspace/members/:legacyId/password-reset'], rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api', resourceRouter(config));
app.use('/api/workspace', workspaceRouter(config));
app.use('/api', attachmentRouter(config));

app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'This API route does not exist.')));
app.use((error, req, res, _next) => {
  if (error instanceof SyntaxError && 'body' in error) {
    error = new ApiError(400, 'INVALID_JSON', 'The request body must be valid JSON.');
  }
  const status = error.status && Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) req.log?.error({ err: error }, 'Request failed');
  else req.log?.warn({ status, code: error.code }, 'Request rejected');
  res.status(status).json({
    error: {
      code: error.code || 'INTERNAL_ERROR',
      message: status >= 500 ? 'Something went wrong. Try again or share the request ID with support.' : error.message,
      ...(error.fields ? { fields: error.fields } : {}),
      requestId: req.id,
    },
  });
});

const server = app.listen(config.port, () => {
  console.log(`Orvexa API listening on http://localhost:${config.port} (${config.env})`);
  if (!config.authReady) console.warn('Supabase auth is not configured. Set values in backend/.env before connecting the frontend.');
});

function shutdown(signal) {
  console.log(`${signal} received; closing HTTP server.`);
  server.close((error) => {
    if (error) process.exitCode = 1;
    process.exit();
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server };
