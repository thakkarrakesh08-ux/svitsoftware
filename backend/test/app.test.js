import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { allowRoles } from '../src/middleware/auth.js';

async function withServer(run) {
  const server = createApp({
    supabaseUrl: 'https://project.invalid',
    supabaseAnonKey: 'public-test-key',
    corsOrigins: [],
  }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('root endpoint reports that the API is running without authentication', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(baseUrl);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { message: 'EduTrack API is running.' });
  });
});

test('health endpoint is available without an authenticated session', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });
});

test('API routes reject missing Supabase bearer tokens', async () => {
  await withServer(async (baseUrl) => {
    for (const path of [
      '/api/me',
      '/api/dashboard/summary',
      '/api/students/123e4567-e89b-42d3-a456-426614174000',
      '/api/faculty/123e4567-e89b-42d3-a456-426614174000',
      '/api/timetable/123e4567-e89b-42d3-a456-426614174000',
      '/api/faculty-attendance',
      '/api/lesson-plans',
      '/api/notifications',
      '/api/assignments',
    ]) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: 'A Supabase access token is required.' });
    }
  });
});

test('role gate accepts the four configured roles and denies an unknown role', () => {
  const guard = allowRoles('university_admin', 'principal', 'hod', 'faculty');
  for (const role of ['university_admin', 'principal', 'hod', 'faculty']) {
    let continued = false;
    guard({ user: { role } }, {}, () => { continued = true; });
    assert.equal(continued, true, `${role} should be recognized`);
  }
  let status;
  const response = {
    status(code) { status = code; return this; },
    json() { return this; },
  };
  guard({ user: { role: 'student' } }, response, () => assert.fail('unknown role must not continue'));
  assert.equal(status, 403);
});
