import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApi, validateConfig } from '../server/api.mjs';
import { createMemoryStore, createMemoryFiles } from '../server/storage-memory.mjs';

const ORIGIN = 'https://review.test';
const ENV = { ADMIN_PASSWORD: 'review-password-12345', SESSION_SECRET: 'review-secret-longer-than-thirty-two-characters' };
const config = () => ({
  activityId: 'review', title: 'Review activity', subtitle: '', registrationOpen: true, missPenalty: 2,
  stages: [{
    id: 'one', title: 'First stage', description: '', imageUrl: '/assets/scene-warehouse.svg', imageWidth: 1440, imageHeight: 900, timeLimit: 10,
    hotspots: [
      { id: 'found', type: 'correct', x: .2, y: .3, r: .04, points: 10, label: 'Found hazard', explanation: 'Explanation' },
      { id: 'missed', type: 'correct', x: .6, y: .3, r: .04, points: 20, label: 'Missed hazard', explanation: 'Explanation' },
      { id: 'safe', type: 'wrong', x: .8, y: .8, r: .04, points: 5, label: 'Safe place', explanation: 'Explanation' },
    ],
  }, {
    id: 'two', title: 'Second stage', description: '', imageUrl: '/assets/scene-workshop.svg', imageWidth: 1440, imageHeight: 900, timeLimit: 10,
    hotspots: [{ id: 'future-answer', type: 'correct', x: .4, y: .4, r: .04, points: 15, label: 'Future answer', explanation: 'Explanation' }],
  }],
});

async function setup({ store = createMemoryStore(), settings = config(), env = ENV } = {}) {
  const clock = { value: 1_800_000_000_000 };
  await store.insert('config', validateConfig(settings));
  const handler = createApi({ store, files: createMemoryFiles(), env, now: () => clock.value, mode: 'local' });
  async function call(path, data, cookie = '') {
    const headers = cookie ? { cookie } : {};
    if (data !== undefined) Object.assign(headers, { 'content-type': 'application/json', origin: ORIGIN });
    const response = await handler(new Request(ORIGIN + path, {
      method: data === undefined ? 'GET' : 'POST', headers,
      body: data === undefined ? undefined : JSON.stringify(data),
    }));
    return { status: response.status, data: await response.json(), cookie: (response.headers.get('set-cookie') || '').split(';')[0] };
  }
  const register = () => call('/api/register', { employeeId: 'REVIEW001', name: 'Review participant', department: 'SHE', displayName: 'Review player', acknowledge: true, pin: '5842' });
  const click = (cookie, x, y, extra = {}) => { clock.value += 200; return call('/api/player/click', { stageId: 'one', x, y, requestId: randomUUID(), ...extra }, cookie); };
  return { call, register, click, clock, store };
}

test('completed answers retain found and selected state without disclosing future answers', async () => {
  const h = await setup(); const user = await h.register();
  await h.call('/api/player/start', { stageId: 'one' }, user.cookie);
  await h.click(user.cookie, .2, .3);
  await h.click(user.cookie, .8, .8);
  const beforeFinish = await h.call('/api/player/state', undefined, user.cookie);
  assert.ok(!JSON.stringify(beforeFinish.data).includes('future-answer'));
  const finished = await h.call('/api/player/finish', { stageId: 'one' }, user.cookie);
  const answers = finished.data.state.results[0].answers;
  assert.deepEqual(answers.map(({ id, found, selected }) => ({ id, found, selected })), [
    { id: 'found', found: true, selected: true },
    { id: 'missed', found: false, selected: false },
    { id: 'safe', found: false, selected: true },
  ]);
  const refreshed = await h.call('/api/player/state', undefined, user.cookie);
  assert.deepEqual(refreshed.data.state.results[0].answers, answers);
  assert.ok(!JSON.stringify(refreshed.data).includes('future-answer'));
});

test('an idempotency key replay cannot select a different target', async () => {
  const h = await setup(); const user = await h.register();
  await h.call('/api/player/start', { stageId: 'one' }, user.cookie);
  const requestId = randomUUID();
  await h.click(user.cookie, .2, .3, { requestId });
  const replay = await h.click(user.cookie, .6, .3, { requestId });
  assert.equal(replay.data.state.totalScore, 10);
  assert.equal(replay.data.state.active.foundCount, 1);
  assert.equal(replay.data.feedback.label, 'Found hazard');
});

test('a conflicted score mutation rechecks deadline before retrying', async () => {
  const base = createMemoryStore(); let inject = false; let clock;
  const store = {
    ...base,
    async cas(key, version, value) {
      if (inject && key.startsWith('p:') && value.active?.foundIds.includes('found')) {
        inject = false;
        const current = await base.get(key);
        assert.equal(await base.cas(key, current.version, current.value), true);
        clock.value += 200;
      }
      return base.cas(key, version, value);
    },
  };
  const h = await setup({ store }); clock = h.clock;
  const user = await h.register();
  const start = await h.call('/api/player/start', { stageId: 'one' }, user.cookie);
  clock.value = start.data.state.active.deadline - 100;
  inject = true;
  const result = await h.call('/api/player/click', { stageId: 'one', x: .2, y: .3, requestId: randomUUID() }, user.cookie);
  assert.equal(result.status, 200);
  assert.equal(result.data.feedback.kind, 'expired');
  assert.equal(result.data.state.totalScore, 0);
  assert.equal(result.data.state.results[0].finishedAt, start.data.state.active.deadline);
  assert.equal((await base.list('p:'))[0].value.active, null);
});

test('a concurrent resume invalidates an in-flight click from the old device', async () => {
  const base = createMemoryStore();
  let intercept = false;
  let enteredResolve, releaseResolve;
  const entered = new Promise(resolve => { enteredResolve = resolve; });
  const released = new Promise(resolve => { releaseResolve = resolve; });
  const store = {
    ...base,
    async cas(key, version, value) {
      if (intercept && key.startsWith('p:') && value.active?.foundIds.includes('found')) {
        intercept = false; enteredResolve(); await released;
      }
      return base.cas(key, version, value);
    },
  };
  const h = await setup({ store }); const user = await h.register();
  await h.call('/api/player/start', { stageId: 'one' }, user.cookie);
  intercept = true;
  const pendingClick = h.click(user.cookie, .2, .3);
  await entered;
  const resumed = await h.call('/api/player/resume', { employeeId: 'REVIEW001', pin: '5842' });
  releaseResolve();
  assert.equal(resumed.status, 200);
  assert.equal((await pendingClick).status, 401);
  const state = await h.call('/api/player/state', undefined, resumed.cookie);
  assert.equal(state.data.state.totalScore, 0);
  assert.equal(state.data.state.active.foundCount, 0);
});

test('registration fails closed until required administrator secrets are configured', async () => {
  const h = await setup({ env: {} });
  const user = await h.register();
  assert.equal(user.status, 503);
  assert.equal((await h.store.list('p:')).length, 0);
});

test('starting an expired final stage persists completion immediately', async () => {
  const settings = config(); settings.stages = [settings.stages[0]];
  const h = await setup({ settings }); const user = await h.register();
  const started = await h.call('/api/player/start', { stageId: 'one' }, user.cookie);
  h.clock.value = started.data.state.active.deadline;
  const result = await h.call('/api/player/start', { stageId: 'one' }, user.cookie);
  assert.equal(result.status, 200);
  assert.equal(result.data.state.status, 'completed');
  const stored = (await h.store.list('p:'))[0].value;
  assert.equal(stored.status, 'completed');
  assert.equal(stored.results.length, 1);
  assert.equal(stored.results[0].reason, 'time_up');
});
