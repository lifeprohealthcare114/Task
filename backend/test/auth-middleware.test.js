import assert from 'node:assert/strict';
import test from 'node:test';
import { authenticateRequest } from '../src/middleware/auth.js';

test('session restoration returns a configuration error before touching Supabase when secrets are missing', async () => {
  let receivedError;
  await authenticateRequest(
    { headers: {} },
    { setHeader() {} },
    (error) => { receivedError = error; },
    { authReady: false },
  );

  assert.equal(receivedError?.status, 503);
  assert.equal(receivedError?.code, 'BACKEND_NOT_CONFIGURED');
});
