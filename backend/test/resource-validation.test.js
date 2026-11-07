import assert from 'node:assert/strict';
import test from 'node:test';
import { validateProjectRecord, validateTaskDependencies, validateTaskRecord } from '../src/routes/resources.js';

test('project API validates required names and date order', () => {
  assert.doesNotThrow(() => validateProjectRecord({ n: 'Website', start: '2026-11-01', due: '2026-12-01' }));
  assert.throws(() => validateProjectRecord({ n: ' ', start: '2026-11-01', due: '2026-12-01' }), { code: 'INVALID_PROJECT' });
  assert.throws(() => validateProjectRecord({ n: 'Website', start: '2026-12-01', due: '2026-11-01' }), { code: 'INVALID_PROJECT_DATES' });
});

test('task API validates dates, estimates, and dependency cycles', () => {
  assert.doesNotThrow(() => validateTaskRecord({ t: 'Review copy', start: '2026-11-01', due: '2026-11-04', est: 4 }));
  assert.throws(() => validateTaskRecord({ t: 'Review copy', start: '2026-11-04', due: '2026-11-01', est: 4 }), { code: 'INVALID_TASK_DATES' });
  assert.throws(() => validateTaskRecord({ t: 'Review copy', start: '2026-11-01', due: '2026-11-04', est: -1 }), { code: 'INVALID_TASK_ESTIMATE' });
  assert.throws(() => validateTaskDependencies({ tasks: [{ id: 1, dep: 2 }, { id: 2, dep: 1 }] }), { code: 'INVALID_TASK_DEPENDENCY' });
});
