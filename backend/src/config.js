import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGINS: z.string().default('http://localhost:5173'),
  SUPABASE_URL: z.string().url().transform((url) => url.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '')).optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SESSION_ENCRYPTION_KEY: z.string().optional(),
  SESSION_COOKIE_NAME: z.string().default('orvexa_session'),
  SESSION_COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  SUPABASE_STORAGE_BUCKET: z.string().default('task-attachments'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid backend configuration: ${z.prettifyError(parsed.error)}`);
}

const values = parsed.data;
const origins = values.APP_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean);
if (!origins.length) throw new Error('APP_ORIGINS must include at least one frontend origin');
for (const origin of origins) {
  let parsedOrigin;
  try { parsedOrigin = new URL(origin); } catch { throw new Error(`Invalid frontend origin in APP_ORIGINS: ${origin}`); }
  if (parsedOrigin.origin !== origin || parsedOrigin.username || parsedOrigin.password) {
    throw new Error(`APP_ORIGINS entries must be origins without paths or credentials: ${origin}`);
  }
}
const encryptionKey = values.SESSION_ENCRYPTION_KEY
  ? Buffer.from(values.SESSION_ENCRYPTION_KEY, 'base64')
  : null;
if (encryptionKey && encryptionKey.length !== 32) {
  throw new Error('SESSION_ENCRYPTION_KEY must be base64 for exactly 32 random bytes');
}
if (values.NODE_ENV === 'production') {
  if (!values.SUPABASE_URL || !values.SUPABASE_ANON_KEY || !values.SUPABASE_SERVICE_ROLE_KEY || !encryptionKey) {
    throw new Error('Production requires Supabase URL, anon key, service role key, and SESSION_ENCRYPTION_KEY');
  }
  if (new URL(values.SUPABASE_URL).protocol !== 'https:') throw new Error('SUPABASE_URL must use HTTPS in production');
  if (origins.some((origin) => {
    const hostname = new URL(origin).hostname;
    return new URL(origin).protocol !== 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
  })) throw new Error('Production APP_ORIGINS entries must use HTTPS and a public hostname');
}

export const config = Object.freeze({
  env: values.NODE_ENV,
  port: values.PORT,
  origins,
  supabaseUrl: values.SUPABASE_URL,
  supabaseAnonKey: values.SUPABASE_ANON_KEY,
  supabaseServiceKey: values.SUPABASE_SERVICE_ROLE_KEY,
  encryptionKey,
  cookieName: values.SESSION_COOKIE_NAME,
  cookieSameSite: values.SESSION_COOKIE_SAME_SITE,
  sessionTtlSeconds: values.SESSION_TTL_HOURS * 60 * 60,
  storageBucket: values.SUPABASE_STORAGE_BUCKET,
  supabaseReady: Boolean(values.SUPABASE_URL && values.SUPABASE_ANON_KEY && values.SUPABASE_SERVICE_ROLE_KEY),
  authReady: Boolean(values.SUPABASE_URL && values.SUPABASE_ANON_KEY && values.SUPABASE_SERVICE_ROLE_KEY && encryptionKey),
});
