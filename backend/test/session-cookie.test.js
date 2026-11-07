import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptSession, encryptSession, readCookie, serializeCookie } from '../src/lib/session-cookie.js';

const key = Buffer.alloc(32, 9);
const session = { access_token: 'access', refresh_token: 'refresh', expires_at: 1_900_000_000 };

test('encrypted sessions round-trip without exposing tokens in the cookie value', () => {
  const token = encryptSession(session, key);
  assert.deepEqual(decryptSession(token, key), session);
  assert.ok(!token.includes('access'));
  assert.ok(!token.includes('refresh'));
});

test('tampered or malformed session cookies are rejected', () => {
  const token = encryptSession(session, key);
  assert.throws(() => decryptSession(`${token.slice(0, -2)}xx`, key), { code: 'SESSION_INVALID' });
  assert.throws(() => decryptSession('invalid', key), { code: 'SESSION_INVALID' });
});

test('session cookie is HttpOnly and reads its encoded value safely', () => {
  const header = serializeCookie('orvexa_session', 'abc.def', { secure: true, sameSite: 'lax', maxAge: 3600 });
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  assert.equal(readCookie(header, 'orvexa_session'), 'abc.def');
});
