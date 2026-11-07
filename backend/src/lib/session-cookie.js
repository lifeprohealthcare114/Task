import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ApiError } from './errors.js';

const asBase64Url = (value) => value.toString('base64url');

export function encryptSession(session, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.from(JSON.stringify(session));
  const encrypted = Buffer.concat([cipher.update(body), cipher.final()]);
  return [asBase64Url(iv), asBase64Url(cipher.getAuthTag()), asBase64Url(encrypted)].join('.');
}

export function decryptSession(token, key) {
  try {
    const [ivText, tagText, bodyText] = token.split('.');
    if (!ivText || !tagText || !bodyText) throw new Error('Malformed session');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    const body = Buffer.concat([
      decipher.update(Buffer.from(bodyText, 'base64url')),
      decipher.final(),
    ]);
    const session = JSON.parse(body.toString('utf8'));
    if (!session.access_token || !session.refresh_token || !Number.isFinite(session.expires_at)) {
      throw new Error('Invalid session shape');
    }
    return session;
  } catch {
    throw new ApiError(401, 'SESSION_INVALID', 'Your session has expired. Sign in again.');
  }
}

export function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (options.sameSite) parts[3] = `SameSite=${options.sameSite[0].toUpperCase()}${options.sameSite.slice(1)}`;
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  if (options.secure) parts.push('Secure');
  if (options.sameSite && options.sameSite.toLowerCase() === 'none') parts.push('Partitioned');
  return parts.join('; ');
}

export function readCookie(header = '', name) {
  const entry = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!entry) return null;
  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return null;
  }
}
