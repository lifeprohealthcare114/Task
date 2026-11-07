import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { resourceRouter } from '../src/routes/resources.js';

test('employee resource routes and their users compatibility alias are registered behind auth', async (t) => {
  const app = express();
  app.use('/api', resourceRouter({ authReady: false, supabaseReady: false }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))));
  const address = server.address();

  for (const route of ['/api/employees', '/api/users', '/api/settings', '/api/projects', '/api/tasks', '/api/roles', '/api/activity', '/api/reports/summary']) {
    const response = await fetch(`http://127.0.0.1:${address.port}${route}`);
    assert.equal(response.status, 503, `${route} should reach the auth/configuration guard`);
    assert.equal((await response.json()).error.code, 'BACKEND_NOT_CONFIGURED');
  }
});
