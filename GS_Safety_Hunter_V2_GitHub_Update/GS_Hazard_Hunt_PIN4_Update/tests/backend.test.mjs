import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApi, validateConfig } from '../server/api.mjs';
import { createMemoryStore, createMemoryFiles } from '../server/storage-memory.mjs';
import { createSqliteStore, createLocalFiles } from '../server/storage-sqlite.mjs';
import { defaultConfig } from '../server/default-config.mjs';

const ENV = { ADMIN_PASSWORD: 'test-password-123', SESSION_SECRET: 'test-session-secret-at-least-thirty-two-characters', MONITOR_TOKEN: 'test-monitor-secret-at-least-24' };
const ORIGIN = 'https://game.test';
const sampleConfig = () => ({
  activityId: 'test-campaign', title: 'Safety test', subtitle: 'ค้นหาอันตราย', registrationOpen: true, missPenalty: 2,
  stages: [
    { id: 'one', title: 'ด่าน 1', description: 'ตรวจพื้นที่', imageUrl: '/assets/scene-warehouse.svg', imageWidth: 1440, imageHeight: 900, timeLimit: 30,
      hotspots: [
        { id: 'a', type: 'correct', x: .2, y: .3, r: .04, points: 10, label: 'วัตถุกีดขวาง', explanation: 'จัดทางเดินให้โล่ง' },
        { id: 'b', type: 'correct', x: .6, y: .3, r: .04, points: 20, label: 'อันตรายอีกจุด', explanation: 'แก้ไขก่อนเริ่มงาน' },
        { id: 'c', type: 'wrong', x: .8, y: .8, r: .04, points: 5, label: 'จุดปลอดภัย', explanation: 'จุดนี้จัดไว้ถูกต้อง' },
      ] },
    { id: 'two', title: 'ด่าน 2', description: '', imageUrl: '/assets/scene-workshop.svg', imageWidth: 1440, imageHeight: 900, timeLimit: 60,
      hotspots: [{ id: 'd', type: 'correct', x: .4, y: .4, r: .05, points: 12, label: 'อีกพื้นที่', explanation: 'หยุดและแก้ไข' }] },
  ],
});
async function harness(options = {}) {
  const store = options.store || createMemoryStore();
  const files = options.files || createMemoryFiles();
  let time = 1_800_000_000_000;
  await store.insert('config', validateConfig(sampleConfig()));
  const api = createApi({ store, files, env: options.env || ENV, now: () => time, mode: 'local', deployment: options.deployment });
  async function call(path, { method = 'GET', data, cookie = '', origin = ORIGIN, headers = {}, form } = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    if (method !== 'GET' && origin !== null) h.origin = origin;
    let body;
    if (form) body = form;
    else if (data !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(data); }
    const response = await api(new Request(ORIGIN + path, { method, headers: h, body }));
    const contentType = response.headers.get('Content-Type') || '';
    const result = contentType.startsWith('application/json') ? await response.json() : await response.text();
    return { status: response.status, data: result, cookie: (response.headers.get('Set-Cookie') || '').split(';')[0], headers: response.headers };
  }
  const register = async (employeeId = 'GS001', extra = {}) => call('/api/register', { method: 'POST', data: { employeeId, name: 'สมชาย ทดสอบ', department: 'SHE', displayName: 'Safety player', acknowledge: true, pin: '5842', ...extra } });
  const login = () => call('/api/admin/login', { method: 'POST', data: { password: ENV.ADMIN_PASSWORD } });
  const tick = ms => { time += ms; };
  const click = (cookie, x, y, extra = {}) => { tick(200); return call('/api/player/click', { method: 'POST', cookie, data: { x, y, requestId: randomUUID(), ...extra } }); };
  return { store, files, call, register, login, tick, click };
}

test('demo configuration is valid with non-overlapping hotspots', () => {
  const config = validateConfig(defaultConfig);
  assert.equal(config.stages.length, 3);
  assert.ok(config.stages.every(s => s.hotspots.some(h => h.type === 'correct')));
});

test('health diagnostics whitelist readiness and deployment metadata without exposing secret values or lengths', async () => {
  const env = { ADMIN_PASSWORD: '', SESSION_SECRET: 'private-short-value', MONITOR_TOKEN: 'private-monitor-value-with-enough-characters', UNRELATED_PRIVATE_VALUE: 'must-not-be-listed' };
  const h = await harness({ env, deployment: { id: 'test-deploy-id', context: 'production', published: true, skewProtectionToken: 'must-not-be-exposed' } });
  const health = await h.call('/api/health');
  assert.deepEqual(health.data, {
    ok: true, configured: false, adminConfigured: false, mode: 'local', storage: 'sqlite', monitorShareConfigured: true,
    environmentReadiness: { ADMIN_PASSWORD: 'missing', SESSION_SECRET: 'too_short', MONITOR_TOKEN: 'ready' },
    deployment: { id: 'test-deploy-id', context: 'production', published: true },
  });
  const serialized = JSON.stringify(health.data);
  for (const value of Object.values(env).filter(Boolean)) assert.ok(!serialized.includes(value));
  assert.ok(!serialized.includes('skewProtectionToken'));
  assert.ok(!serialized.includes('UNRELATED_PRIVATE_VALUE'));
  const missing = await harness({ env: {} });
  const missingHealth = await missing.call('/api/health');
  assert.deepEqual(missingHealth.data.environmentReadiness, { ADMIN_PASSWORD: 'missing', SESSION_SECRET: 'missing', MONITOR_TOKEN: 'missing' });
  assert.ok(!Object.hasOwn(missingHealth.data, 'deployment'));
  const ready = await harness();
  assert.deepEqual((await ready.call('/api/health')).data.environmentReadiness, { ADMIN_PASSWORD: 'ready', SESSION_SECRET: 'ready', MONITOR_TOKEN: 'ready' });
});

test('public configuration and pre-game state never expose answers or authentication data', async () => {
  const h = await harness();
  const config = await h.call('/api/config');
  assert.equal(config.status, 200);
  assert.equal(config.data.config.stages[0].correctCount, 2);
  assert.equal(config.data.config.stages[0].maxPoints, 30);
  assert.ok(!JSON.stringify(config.data).includes('hotspots'));
  const user = await h.register();
  assert.equal(user.status, 201);
  assert.equal(user.data.resumeCode, undefined);
  assert.equal(user.data.state.status, 'ready');
  const state = await h.call('/api/player/state', { cookie: user.cookie });
  assert.equal(state.status, 200);
  assert.ok(!JSON.stringify(state.data).match(/tokenHash|resumeHash|foundIds|hotspots|"x":/));
  assert.equal((await h.call('/api/player/state')).status, 401);
  assert.equal((await h.register()).status, 409);
});

test('scoring is server-authoritative, duplicates do not score, and stages unlock sequentially', async () => {
  const h = await harness(); const user = await h.register(); const cookie = user.cookie;
  assert.equal((await h.call('/api/player/start', { method: 'POST', cookie, data: { stageId: 'two' } })).status, 409);
  let result = await h.call('/api/player/start', { method: 'POST', cookie, data: { stageId: 'one' } });
  assert.equal(result.data.state.status, 'playing');
  const deadline = result.data.state.active.deadline;
  h.tick(1000);
  result = await h.call('/api/player/start', { method: 'POST', cookie, data: {} });
  assert.equal(result.data.state.active.deadline, deadline, 'refresh/repeated start cannot reset time');
  result = await h.click(cookie, .2, .3, { score: 999999 });
  assert.equal(result.data.state.totalScore, 10);
  result = await h.click(cookie, .2, .3);
  assert.equal(result.data.feedback.kind, 'duplicate');
  assert.equal(result.data.state.totalScore, 10);
  result = await h.click(cookie, .8, .8);
  assert.equal(result.data.state.totalScore, 5);
  result = await h.click(cookie, .01, .99);
  assert.equal(result.data.state.totalScore, 3);
  result = await h.click(cookie, .6, .3);
  assert.equal(result.data.state.totalScore, 23);
  assert.equal(result.data.state.status, 'between');
  assert.equal(result.data.state.results[0].reason, 'all_found');
  assert.equal(result.data.state.results[0].answers.length, 3);
  await h.call('/api/player/start', { method: 'POST', cookie, data: { stageId: 'two' } });
  assert.equal((await h.call('/api/player/finish', { method: 'POST', cookie, data: { stageId: 'one' } })).status, 409, 'delayed prior-stage finish does not affect current stage');
  result = await h.click(cookie, .4, .4, { stageId: 'two' });
  assert.equal(result.data.state.totalScore, 35);
  assert.equal(result.data.state.status, 'completed');
  result = await h.call('/api/player/start', { method: 'POST', cookie, data: {} });
  assert.equal(result.data.state.status, 'completed');
});

test('deadline is enforced at the exact boundary and expired sessions are persisted', async () => {
  const h = await harness(); const user = await h.register(); const cookie = user.cookie;
  const started = await h.call('/api/player/start', { method: 'POST', cookie, data: {} });
  h.tick(30_000);
  const result = await h.call('/api/player/click', { method: 'POST', cookie, data: { x: .2, y: .3, requestId: randomUUID() } });
  assert.equal(result.data.feedback.kind, 'expired');
  assert.equal(result.data.state.totalScore, 0);
  assert.equal(result.data.state.results[0].finishedAt, started.data.state.active.deadline);
  assert.equal(result.data.state.results[0].elapsedMs, 30_000);
  assert.equal(result.data.state.results[0].reason, 'time_up');
  const state = await h.call('/api/player/state', { cookie });
  assert.equal(state.data.state.currentStageIndex, 1);
});

test('simultaneous retried requests atomically award one hit', async () => {
  const h = await harness(); const user = await h.register(); const cookie = user.cookie;
  await h.call('/api/player/start', { method: 'POST', cookie, data: {} });
  const requestId = randomUUID();
  const results = await Promise.all(Array.from({ length: 12 }, () => h.call('/api/player/click', { method: 'POST', cookie, data: { x: .2, y: .3, requestId } })));
  assert.ok(results.every(r => r.status === 200));
  const state = (await h.call('/api/player/state', { cookie })).data.state;
  assert.equal(state.totalScore, 10);
  assert.equal(state.active.foundCount, 1);
  assert.equal(state.active.clicks.length, 1);
});

test('wrong selections never make score negative and target radius uses image width', async () => {
  const h = await harness(); const user = await h.register(); const cookie = user.cookie;
  await h.call('/api/player/start', { method: 'POST', cookie, data: {} });
  let result = await h.click(cookie, .8, .8);
  assert.equal(result.data.state.totalScore, 0);
  result = await h.click(cookie, .01, .99);
  assert.equal(result.data.state.totalScore, 0);
  // dy .05 maps to a width-relative distance .03125 for a 1440x900 image, within radius .04.
  result = await h.click(cookie, .2, .35);
  assert.equal(result.data.feedback.kind, 'correct');
  assert.equal(result.data.state.totalScore, 10);
});

test('resume by employee ID and PIN preserves progress and rotates player session without resetting timer', async () => {
  const h = await harness(); const user = await h.register();
  const start = await h.call('/api/player/start', { method: 'POST', cookie: user.cookie, data: {} });
  h.tick(5000);
  let result = await h.call('/api/player/resume', { method: 'POST', data: { employeeId: 'MISSING001', pin: '5842' } });
  assert.equal(result.status, 401);
  result = await h.call('/api/player/resume', { method: 'POST', data: { employeeId: 'gs001', pin: '5842' } });
  assert.equal(result.status, 200);
  assert.equal(result.data.state.active.deadline, start.data.state.active.deadline);
  assert.notEqual(result.cookie, user.cookie);
  assert.equal((await h.call('/api/player/state', { cookie: user.cookie })).status, 401);
  assert.equal((await h.call('/api/player/state', { cookie: result.cookie })).status, 200);
});

test('admin endpoints require authentication and reject cross-site mutation', async () => {
  const h = await harness();
  assert.equal((await h.call('/api/admin/config')).status, 401);
  assert.equal((await h.call('/api/admin/participants')).status, 401);
  assert.equal((await h.call('/api/admin/export')).status, 401);
  assert.equal((await h.call('/api/admin/login', { method: 'POST', origin: 'https://evil.test', data: { password: ENV.ADMIN_PASSWORD } })).status, 403);
  assert.equal((await h.call('/api/admin/login', { method: 'POST', origin: null, data: { password: ENV.ADMIN_PASSWORD } })).status, 403);
  assert.equal((await h.call('/api/admin/login', { method: 'POST', data: { password: 'wrong' } })).status, 401);
  const admin = await h.login();
  assert.equal(admin.status, 200);
  assert.match(admin.headers.get('Set-Cookie'), /HttpOnly; SameSite=Strict/);
  assert.match(admin.headers.get('Set-Cookie'), /Secure/);
  assert.equal((await h.call('/api/admin/config', { cookie: admin.cookie })).status, 200);
  const disabled = await harness({ env: {} });
  assert.equal((await disabled.call('/api/admin/session')).data.configured, false);
  assert.equal((await disabled.login()).status, 503);
});

test('config edits use optimistic concurrency and preserve existing player snapshots', async () => {
  const h = await harness(); const old = await h.register('OLD'); const admin = await h.login();
  const config = await h.call('/api/admin/config', { cookie: admin.cookie });
  const changed = structuredClone(config.data.config); changed.stages[0].hotspots[0].points = 99;
  const put = await h.call('/api/admin/config', { method: 'PUT', cookie: admin.cookie, data: { config: changed, version: config.data.version } });
  assert.equal(put.status, 200);
  assert.equal((await h.call('/api/admin/config', { method: 'PUT', cookie: admin.cookie, data: { config: changed, version: config.data.version } })).status, 409);
  const fresh = await h.register('NEW');
  assert.equal(old.data.state.maxScore, 42);
  assert.equal(fresh.data.state.maxScore, 131);
  await h.call('/api/player/start', { method: 'POST', cookie: old.cookie, data: {} });
  assert.equal((await h.click(old.cookie, .2, .3)).data.state.totalScore, 10);
  const bad = structuredClone(changed); bad.stages[0].hotspots[1].x = .2;
  assert.equal((await h.call('/api/admin/config', { method: 'PUT', cookie: admin.cookie, data: { config: bad, version: put.data.version } })).status, 400);
});

test('monitor requires admin or token and hides private identity and answers', async () => {
  const h = await harness(); await h.register();
  assert.equal((await h.call('/api/monitor')).status, 401);
  const result = await h.call('/api/monitor', { headers: { 'X-Monitor-Token': ENV.MONITOR_TOKEN } });
  assert.equal(result.status, 200);
  assert.equal(result.data.stats.registered, 1);
  const serialized = JSON.stringify(result.data);
  assert.ok(!serialized.includes('GS001'));
  assert.ok(!serialized.includes('สมชาย'));
  assert.ok(!serialized.match(/resumeHash|tokenHash|hotspots|answers/));
  const admin = await h.login();
  const link = await h.call('/api/admin/monitor-link', { cookie: admin.cookie });
  assert.ok(link.data.url.startsWith('/monitor#token='));
});

test('image upload accepts actual PNG data and rejects SVG or invalid magic', async () => {
  const h = await harness(); const admin = await h.login();
  let form = new FormData(); form.set('file', new File(['<svg onload="alert(1)"></svg>'], 'test.png', { type: 'image/png' }));
  assert.equal((await h.call('/api/admin/upload', { method: 'POST', cookie: admin.cookie, form })).status, 415);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XGQAAAAASUVORK5CYII=', 'base64');
  form = new FormData(); form.set('file', new File([png], 'test.png', { type: 'image/png' }));
  const uploaded = await h.call('/api/admin/upload', { method: 'POST', cookie: admin.cookie, form });
  assert.equal(uploaded.status, 201);
  assert.match(uploaded.data.imageUrl, /^\/api\/images\/[a-f0-9]{40}\.png$/);
  const loaded = await h.call(uploaded.data.imageUrl);
  assert.equal(loaded.status, 200);
  assert.equal(loaded.headers.get('Content-Type'), 'image/png');
  assert.equal(loaded.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('CSV includes Thai headers, UTF8 content, and guards spreadsheet formula injection', async () => {
  const h = await harness(); await h.register('001', { name: '=1+1', displayName: '@danger' }); const admin = await h.login();
  const result = await h.call('/api/admin/export', { cookie: admin.cookie });
  assert.equal(result.status, 200);
  assert.ok(result.data.includes('รหัสพนักงาน'));
  assert.ok(result.data.includes('"\'=1+1"'));
  assert.ok(result.data.includes('"\'@danger"'));
  assert.match(result.headers.get('Content-Type'), /charset=utf-8/);
});

test('login rate limiting is persisted and invalid payloads do not write records', async () => {
  const h = await harness();
  for (let i = 0; i < 10; i++) assert.equal((await h.call('/api/admin/login', { method: 'POST', data: { password: 'wrong' } })).status, 401);
  assert.equal((await h.login()).status, 429);
  h.tick(15 * 60_000);
  assert.equal((await h.login()).status, 200);
  assert.equal((await h.register('GS001', { acknowledge: false })).status, 400);
  assert.equal((await h.store.list('p:')).length, 0);
});

test('local SQLite records and uploaded images survive an adapter restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gs-hazard-test-'));
  let store = createSqliteStore(join(directory, 'game.sqlite'));
  let files = createLocalFiles(join(directory, 'images'));
  try {
    const h = await harness({ store, files }); const user = await h.register('PERSIST');
    await h.call('/api/player/start', { method: 'POST', cookie: user.cookie, data: {} });
    await h.click(user.cookie, .2, .3);
    store.close();
    store = createSqliteStore(join(directory, 'game.sqlite'));
    files = createLocalFiles(join(directory, 'images'));
    const h2 = await harness({ store, files });
    const recovered = await h2.call('/api/player/state', { cookie: user.cookie });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.data.state.totalScore, 10);
    assert.equal(recovered.data.state.active.foundCount, 1);
  } finally { store.close(); await rm(directory, { recursive: true, force: true }); }
});

test('PIN enrolment requires four acceptable digits and never exposes verifier in player or admin data', async () => {
  const h = await harness();
  for (const pin of ['1234', '0000', '1111', '12ab', '12345', '']) {
    const result = await h.register('BAD' + pin, { pin });
    assert.equal(result.status, 400);
  }
  const newPlayer = await h.register('GSSECURE', {pin:'5842'});
  assert.equal(newPlayer.status, 201);
  const snapshot = JSON.stringify(newPlayer.data);
  assert.ok(!snapshot.includes('5842'));
  assert.ok(!snapshot.includes('pinHash'));
  const admin = await h.login();
  const players = await h.call('/api/admin/participants', {cookie:admin.cookie});
  assert.equal(players.data.participants[0].hasPin,true);
  assert.ok(!JSON.stringify(players.data).includes('pinHash'));
  assert.ok(!JSON.stringify(players.data).includes('pinSalt'));
});

test('PIN protects resume, rate limits guesses, and allows player PIN change', async () => {
  const h = await harness(); const original = await h.register('GSTEST');
  let wrong = await h.call('/api/player/resume',{method:'POST',data:{employeeId:'GSTEST',pin:'9998'}});
  assert.equal(wrong.status,401);
  let correct = await h.call('/api/player/resume',{method:'POST',data:{employeeId:'GSTEST',pin:'5842'}});
  assert.equal(correct.status,200);
  const changed = await h.call('/api/player/change-pin',{method:'POST',cookie:correct.cookie,data:{currentPin:'5842',newPin:'6739'}});
  assert.equal(changed.status,200);
  assert.equal((await h.call('/api/player/resume',{method:'POST',data:{employeeId:'GSTEST',pin:'5842'}})).status,401);
  assert.equal((await h.call('/api/player/resume',{method:'POST',data:{employeeId:'GSTEST',pin:'6739'}})).status,200);
  for(let i=0;i<2;i++) await h.call('/api/player/resume',{method:'POST',data:{employeeId:'GSTEST',pin:'9998'}});
  assert.equal((await h.call('/api/player/resume',{method:'POST',data:{employeeId:'GSTEST',pin:'6739'}})).status,429);
  h.tick(30*60_000);
  assert.equal((await h.call('/api/player/resume',{method:'POST',data:{employeeId:'GSTEST',pin:'6739'}})).status,200);
});

test('legacy player history is preserved and requires admin-assigned PIN before resume', async () => {
  const h = await harness(); const original = await h.register('LEGACY');
  const start = await h.call('/api/player/start',{method:'POST',cookie:original.cookie,data:{}});
  const config = (await h.call('/api/config')).data.config;
  const key = 'p:' + (await import('node:crypto')).createHash('sha256').update(config.activityId+'\n'+'LEGACY').digest('hex');
  const record = await h.store.get(key);
  const old = structuredClone(record.value); delete old.pinHash;delete old.pinSalt;
  assert.equal(await h.store.cas(key,record.version,old),true);
  assert.equal((await h.call('/api/player/resume',{method:'POST',data:{employeeId:'LEGACY',pin:'5842'}})).status,401);
  const admin = await h.login();
  const reset = await h.call('/api/admin/player-pin',{method:'POST',cookie:admin.cookie,data:{employeeId:'LEGACY',pin:'6739'}});
  assert.equal(reset.status,200);
  const resumed = await h.call('/api/player/resume',{method:'POST',data:{employeeId:'LEGACY',pin:'6739'}});
  assert.equal(resumed.status,200);
  assert.equal(resumed.data.state.active.deadline,start.data.state.active.deadline);
  assert.equal((await h.call('/api/admin/player-pin',{method:'POST',data:{employeeId:'LEGACY',pin:'6759'}})).status,401);
});
