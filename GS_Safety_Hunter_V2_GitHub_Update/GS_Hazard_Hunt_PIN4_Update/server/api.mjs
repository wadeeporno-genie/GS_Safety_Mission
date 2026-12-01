import { createHash, createHmac, randomBytes, timingSafeEqual, scryptSync } from 'node:crypto';
import { defaultConfig } from './default-config.mjs';
import { withLearning, clientLearning, trainingScore, badgeFor } from './learning.mjs';

const DAY = 86_400_000;
const MAX_IMAGE = 4 * 1024 * 1024;
const COOKIE_PLAYER = 'gh_player';
const COOKIE_ADMIN = 'gh_admin';
const clone = value => structuredClone(value);
const hash = value => createHash('sha256').update(String(value)).digest('hex');
const validPin = value => typeof value === 'string' && /^[0-9]{4}$/.test(value) && !/^(\d)\1{3}$/.test(value) && !['1234', '4321', '0123', '9876'].includes(value);
const pinDigest = (pin, salt, secret) => scryptSync(pin, `${secret}:${salt}`, 32).toString('hex');

const constantEqual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export class ApiError extends Error {
  constructor(status, message, code = 'REQUEST_ERROR') { super(message); this.status = status; this.code = code; }
}
function fail(status, message, code) { throw new ApiError(status, message, code); }
function str(value, label, max = 160, optional = false) {
  if (typeof value !== 'string') {
    if (optional && (value === undefined || value === null)) return '';
    fail(400, `กรุณาระบุ${label}`, 'VALIDATION_ERROR');
  }
  const result = value.trim().normalize('NFC');
  if ((!optional && !result) || result.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result)) fail(400, `${label}ไม่ถูกต้องหรือยาวเกินกำหนด`, 'VALIDATION_ERROR');
  return result;
}
function num(value, label, min, max, integer = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) fail(400, `${label}ต้องอยู่ระหว่าง ${min}–${max}`, 'VALIDATION_ERROR');
  return value;
}
function slug(value, label) {
  const result = str(value, label, 80);
  if (!/^[a-zA-Z0-9_-]+$/.test(result)) fail(400, `${label}ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข - และ _`, 'VALIDATION_ERROR');
  return result;
}
function normalizeEmployee(value) {
  return str(value, 'รหัสพนักงาน', 40).toUpperCase();
}
function safeImageUrl(value) {
  const imageUrl = str(value, 'รูปภาพ', 240);
  if (!/^\/assets\/[a-zA-Z0-9_-]+\.(?:svg|jpg|jpeg|png|webp)$/.test(imageUrl) && !/^\/api\/images\/[a-f0-9]{40}\.(?:jpg|png|webp)$/.test(imageUrl)) fail(400, 'กรุณาอัปโหลดรูปภาพผ่านระบบ', 'INVALID_IMAGE');
  return imageUrl;
}

export function validateConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'การตั้งค่าไม่ถูกต้อง');
  if (!Array.isArray(input.stages) || !input.stages.length || input.stages.length > 30) fail(400, 'กำหนดได้ 1–30 ด่าน');
  const ids = new Set();
  const stages = input.stages.map(stage => {
    const id = slug(stage.id, 'รหัสด่าน');
    if (ids.has(id)) fail(400, 'รหัสด่านซ้ำกัน');
    ids.add(id);
    const imageWidth = num(stage.imageWidth, 'ความกว้างภาพ', 1, 16000, true);
    const imageHeight = num(stage.imageHeight, 'ความสูงภาพ', 1, 16000, true);
    if (!Array.isArray(stage.hotspots) || !stage.hotspots.length || stage.hotspots.length > 60) fail(400, 'แต่ละด่านต้องมีจุด 1–60 จุด');
    const hotspotIds = new Set();
    const hotspots = stage.hotspots.map(zone => {
      const zoneId = slug(zone.id, 'รหัสจุด');
      if (hotspotIds.has(zoneId)) fail(400, 'รหัสจุดภายในด่านซ้ำกัน');
      hotspotIds.add(zoneId);
      if (!['correct', 'wrong'].includes(zone.type)) fail(400, 'ชนิดจุดต้องเป็นถูกหรือผิด');
      return {
        id: zoneId, type: zone.type,
        x: num(zone.x, 'ตำแหน่ง X', 0, 1), y: num(zone.y, 'ตำแหน่ง Y', 0, 1),
        r: num(zone.r, 'รัศมีจุด', 0.008, 0.25),
        points: num(zone.points, 'คะแนนจุด', zone.type === 'correct' ? 1 : 0, 1000, true),
        label: str(zone.label, 'ชื่อจุด', 160), explanation: str(zone.explanation, 'คำอธิบาย', 1000, true),
      };
    });
    if (!hotspots.some(h => h.type === 'correct')) fail(400, 'แต่ละด่านต้องมีจุดอันตรายอย่างน้อย 1 จุด');
    for (let a = 0; a < hotspots.length; a++) for (let b = a + 1; b < hotspots.length; b++) {
      const distance = Math.hypot(hotspots[a].x - hotspots[b].x, (hotspots[a].y - hotspots[b].y) * imageHeight / imageWidth);
      if (distance < hotspots[a].r + hotspots[b].r - 0.00001) fail(400, `จุด “${hotspots[a].label}” กับ “${hotspots[b].label}” ในด่าน ${stage.title || id} ซ้อนกัน กรุณาขยับจุดหรือลดรัศมี`, 'OVERLAPPING_HOTSPOTS');
    }
    let learning = null;
    if (stage.learning) {
      const l = stage.learning;
      const checkQuestion = (q, label) => {
        if (!q || !Array.isArray(q.options) || q.options.length !== 3) fail(400, `${label}ต้องมีคำตอบ 3 ตัวเลือก`);
        return { question: str(q.question, `คำถาม${label}`, 300), options: q.options.map(v => str(v, `ตัวเลือก${label}`, 200)), correctIndex: num(q.correctIndex, `เฉลย${label}`, 0, 2, true), explanation: str(q.explanation, `คำอธิบาย${label}`, 800) };
      };
      learning = { category: str(l.category, 'ประเภทอันตราย', 80), risk: checkQuestion(l.risk, 'ความเสี่ยง'), decision: checkQuestion(l.decision, 'มาตรการป้องกัน') };
    }
    return {
      learning,
      id, title: str(stage.title, 'ชื่อด่าน', 120), description: str(stage.description, 'คำอธิบายด่าน', 1000, true),
      imageUrl: safeImageUrl(stage.imageUrl), imageWidth, imageHeight,
      timeLimit: num(stage.timeLimit, 'เวลาด่าน (วินาที)', 10, 3600, true), hotspots,
    };
  });
  if (typeof input.registrationOpen !== 'boolean') fail(400, 'สถานะรับสมัครไม่ถูกต้อง');
  return {
    learningVersion: input.learningVersion === 2 ? 2 : undefined,
    activityId: slug(input.activityId, 'รหัสกิจกรรม'), title: str(input.title, 'ชื่อกิจกรรม', 160),
    subtitle: str(input.subtitle, 'คำโปรย', 500, true), registrationOpen: input.registrationOpen,
    missPenalty: num(input.missPenalty, 'คะแนนหักเมื่อคลิกพื้นที่อื่น', 0, 1000, true), stages,
  };
}

function stageSummary(stage) {
  return {
    id: stage.id, title: stage.title, description: stage.description, imageUrl: stage.imageUrl,
    imageWidth: stage.imageWidth, imageHeight: stage.imageHeight, timeLimit: stage.timeLimit,
    learning: clientLearning(stage),
    correctCount: stage.hotspots.filter(h => h.type === 'correct').length,
    maxPoints: stage.hotspots.filter(h => h.type === 'correct').reduce((sum, h) => sum + h.points, 0),
  };
}
function publicConfig(config) { return { ...config, stages: config.stages.map(stageSummary) }; }
function finishStage(player, time, reason) {
  if (!player.active) return;
  const stage = player.config.stages[player.currentStageIndex];
  const active = player.active;
  const summary = stageSummary(stage);
  const end = Math.min(time, active.deadline);
  player.results.push({
    stageId: stage.id, title: stage.title, score: active.score, maxScore: summary.maxPoints,
    foundCount: active.foundIds.length, correctCount: summary.correctCount, wrongCount: active.wrongCount,
    elapsedMs: Math.max(0, end - active.startedAt), finishedAt: end, reason,
    assessment: stage.learning ? { risk: null, decision: null } : undefined,
    answers: stage.hotspots.map(zone => ({
      ...clone(zone),
      found: zone.type === 'correct' && active.foundIds.includes(zone.id),
      selected: active.hitIds.includes(zone.id),
    })),
  });
  player.currentStageIndex += 1;
  player.active = null;
  player.status = stage.learning ? 'learning' : player.currentStageIndex >= player.config.stages.length ? 'completed' : 'between';
  player.updatedAt = time;
}
function expire(player, time) {
  if (player.active && time >= player.active.deadline) { finishStage(player, player.active.deadline, 'time_up'); return true; }
  return false;
}
function total(player) { return player.results.reduce((sum, result) => sum + result.score, 0) + (player.active?.score || 0); }
function maximum(player) { return player.config.stages.reduce((sum, stage) => sum + stageSummary(stage).maxPoints, 0); }
function ownerState(player, time) {
  return {
    serverNow: time,
    player: { id: player.id, employeeId: player.employeeId, name: player.name, department: player.department, displayName: player.displayName, registeredAt: player.registeredAt },
    status: player.status, currentStageIndex: player.currentStageIndex, totalScore: total(player), maxScore: maximum(player),
    learningStageIndex: player.status === 'learning' ? player.currentStageIndex - 1 : null,
    trainingScore: player.results.reduce((sum, r) => sum + (trainingScore(r) ?? 0), 0),
    trainingMax: player.config.stages.filter(s => s.learning).length * 100,
    badge: badgeFor(player.results.filter(r => r.assessment?.decision).length ? Math.round(player.results.filter(r => r.assessment?.decision).reduce((sum,r)=>sum + trainingScore(r),0)/player.results.filter(r => r.assessment?.decision).length) : 0),
    stages: player.config.stages.map(stageSummary),
    active: player.active ? {
      stageId: player.active.stageId, startedAt: player.active.startedAt, deadline: player.active.deadline,
      score: player.active.score, foundCount: player.active.foundIds.length,
      correctCount: stageSummary(player.config.stages[player.currentStageIndex]).correctCount,
      wrongCount: player.active.wrongCount, clicks: clone(player.active.clicks),
    } : null,
    results: clone(player.results),
  };
}
function summary(player) {
  return {
    id: player.id, employeeId: player.employeeId, name: player.name, department: player.department,
    displayName: player.displayName, status: player.status, totalScore: total(player), maxScore: maximum(player),
    completedStages: player.results.length, totalStages: player.config.stages.length,
    currentStageIndex: player.currentStageIndex, registeredAt: player.registeredAt, updatedAt: player.updatedAt,
    results: clone(player.results), hasPin: Boolean(player.pinHash),
    trainingScore: player.results.reduce((sum,r)=>sum+(trainingScore(r)??0),0), trainingCompleted: player.results.filter(r=>r.assessment?.decision).length,
  };
}
function stats(players) {
  return {
    registered: players.length, active: players.filter(p => p.status === 'playing').length,
    completed: players.filter(p => p.status === 'completed').length,
    averageScore: players.length ? Math.round(players.reduce((sum, p) => sum + total(p), 0) / players.length * 10) / 10 : 0,
  };
}
function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\s\uFEFF]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
function csvExport(players, config) {
  const stageIds = [...new Set([...config.stages.map(s => s.id), ...players.flatMap(p => p.config.stages.map(s => s.id))])];
  const headers = ['รหัสพนักงาน', 'ชื่อ-สกุล', 'แผนก', 'ชื่อบนจอ', 'สถานะ', 'คะแนนรวม', 'คะแนนเต็ม', 'คะแนนทักษะที่ทำแล้ว', 'บทเรียนครบ', 'จบด่าน', 'จำนวนด่าน', 'ลงทะเบียน (เวลาไทย)', 'เวลารวม (วินาที)', ...stageIds.flatMap(id => [`${id}: คะแนน`, `${id}: พบ/ทั้งหมด`, `${id}: เวลาที่ใช้ (วินาที)`])];
  const dateThai = time => new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(time));
  const statusThai = { ready: 'พร้อมเริ่ม', playing: 'กำลังเล่น', between: 'รอเริ่มด่านต่อไป', learning: 'กำลังเรียนรู้', completed: 'จบกิจกรรม' };
  const rows = players.map(p => [p.employeeId, p.name, p.department, p.displayName, statusThai[p.status], total(p), maximum(p), p.results.reduce((sum,r)=>sum+(trainingScore(r)??0),0), p.results.filter(r=>r.assessment?.decision).length, p.results.length, p.config.stages.length, dateThai(p.registeredAt), Math.round(p.results.reduce((sum, r) => sum + r.elapsedMs, 0) / 1000), ...stageIds.flatMap(id => {
    const r = p.results.find(result => result.stageId === id);
    return r ? [r.score, `${r.foundCount}/${r.correctCount}`, Math.round(r.elapsedMs / 1000)] : ['', '', ''];
  })]);
  return '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

export function createApi({ store, files, env = {}, now = () => Date.now(), ip = () => 'local', mode = 'netlify', deployment }) {
  if (!store || !files) throw new Error('A record store and file store are required');
  const secret = String(env.SESSION_SECRET || '');
  const password = String(env.ADMIN_PASSWORD || '');
  const configured = password.length >= 12 && secret.length >= 32;
  const monitorToken = String(env.MONITOR_TOKEN || '');
  const readiness = (value, minimum) => value === '' ? 'missing' : value.length < minimum ? 'too_short' : 'ready';
  // Expose fixed readiness categories only. Never expose secret contents, hashes or lengths.
  const environmentReadiness = {
    ADMIN_PASSWORD: readiness(password, 12),
    SESSION_SECRET: readiness(secret, 32),
    MONITOR_TOKEN: readiness(monitorToken, 24),
  };
  const publicDeployment = deployment && typeof deployment === 'object' ? {
    id: typeof deployment.id === 'string' ? deployment.id : undefined,
    context: typeof deployment.context === 'string' ? deployment.context : undefined,
    published: typeof deployment.published === 'boolean' ? deployment.published : undefined,
  } : undefined;
  const sign = value => createHmac('sha256', secret).update(value).digest('base64url');
  const cookieValue = (request, name) => {
    const raw = (request.headers.get('cookie') || '').split(';').find(v => v.trim().startsWith(name + '='));
    return raw ? raw.trim().slice(name.length + 1) : '';
  };
  const cookie = (request, name, value, age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
  const isAdmin = request => {
    if (!configured) return false;
    try {
      const [payload, signature, extra] = cookieValue(request, COOKIE_ADMIN).split('.');
      if (!payload || !signature || extra || !constantEqual(sign(payload), signature)) return false;
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return data.role === 'admin' && typeof data.exp === 'number' && data.exp > now();
    } catch { return false; }
  };
  const requireAdmin = request => {
    if (!configured) fail(503, 'กรุณาตั้ง ADMIN_PASSWORD อย่างน้อย 12 ตัวอักษร และ SESSION_SECRET อย่างน้อย 32 ตัวอักษรใน Netlify', 'ADMIN_NOT_CONFIGURED');
    if (!isAdmin(request)) fail(401, 'กรุณาเข้าสู่ระบบผู้ดูแล', 'ADMIN_REQUIRED');
  };
  async function body(request, max = 2 * 1024 * 1024) {
    const length = Number(request.headers.get('content-length') || 0);
    if (length > max) fail(413, 'ข้อมูลมีขนาดใหญ่เกินกำหนด');
    if (!request.headers.get('content-type')?.startsWith('application/json')) fail(415, 'ต้องส่งข้อมูลแบบ JSON');
    const text = await request.text();
    if (Buffer.byteLength(text) > max) fail(413, 'ข้อมูลมีขนาดใหญ่เกินกำหนด');
    try { const data = JSON.parse(text); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(); return data; }
    catch { fail(400, 'รูปแบบข้อมูลไม่ถูกต้อง', 'INVALID_JSON'); }
  }
  async function getConfig() {
    let row = await store.get('config');
    if (!row) {
      await store.insert('config', validateConfig(defaultConfig));
      row = await store.get('config');
    }
    return { ...row, value: withLearning(row.value) };
  }
  async function mutate(key, change) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const row = await store.get(key);
      if (!row) fail(404, 'ไม่พบข้อมูล', 'NOT_FOUND');
      const value = clone(row.value);
      const result = change(value);
      if (result?.unchanged) return { value, result, version: row.version };
      if (await store.cas(key, row.version, value)) return { value, result, version: row.version + 1 };
    }
    fail(409, 'มีการอัปเดตพร้อมกัน กรุณาลองอีกครั้ง', 'CONCURRENT_UPDATE');
  }
  async function rate(request, category, limit, interval, additional = '') {
    const identifier = hash(`${ip(request)}|${additional}`);
    const key = `rate:${category}:${identifier}`;
    const time = now();
    await store.insert(key, { count: 0, until: time + interval });
    const row = await mutate(key, value => {
      if (time >= value.until) { value.count = 0; value.until = time + interval; }
      if (value.count >= limit) fail(429, 'ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองอีกครั้ง', 'RATE_LIMITED');
      value.count += 1;
    });
    return row;
  }
  const participantKey = (activityId, employeeId) => 'p:' + hash(activityId + '\n' + employeeId);
  async function authenticatedPlayer(request) {
    const raw = cookieValue(request, COOKIE_PLAYER);
    const [id, token, extra] = raw.split('.');
    if (extra || !/^[a-f0-9]{64}$/.test(id || '') || !/^[A-Za-z0-9_-]{40,60}$/.test(token || '')) fail(401, 'กรุณาลงทะเบียนหรือใช้รหัสกลับเข้าเล่น', 'PLAYER_REQUIRED');
    const row = await store.get('p:' + id);
    if (!row || !constantEqual(row.value.tokenHash, hash(token)) || row.value.sessionExpiresAt <= now()) fail(401, 'เซสชันหมดอายุ กรุณาใช้รหัสกลับเข้าเล่น', 'PLAYER_REQUIRED');
    return row;
  }
  async function withPlayer(request, change) {
    const auth = await authenticatedPlayer(request);
    return mutate(auth.key, player => {
      // Revalidate inside CAS retry so a concurrently rotated resume token cannot mutate the old session.
      if (!constantEqual(player.tokenHash, auth.value.tokenHash) || player.sessionExpiresAt <= now()) fail(401, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง', 'PLAYER_REQUIRED');
      return change(player);
    });
  }
  async function getPlayers() {
    const config = (await getConfig()).value;
    const rows = (await store.list('p:')).filter(row => row.value.config.activityId === config.activityId);
    const result = [];
    for (const row of rows) {
      if (row.value.active && now() >= row.value.active.deadline) {
        const updated = await mutate(row.key, player => { if (!expire(player, now())) return { unchanged: true }; });
        result.push(updated.value);
      } else result.push(row.value);
    }
    return { players: result.sort((a, b) => b.registeredAt - a.registeredAt), config };
  }
  function response(data, status = 200, headers = {}) {
    return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers } });
  }

  return async function handle(request) {
    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/$/, '') || '/';
      const method = request.method;
      if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD'].includes(method)) fail(405, 'ไม่รองรับวิธีเรียกนี้');
      if (!['GET', 'HEAD'].includes(method)) {
        const origin = request.headers.get('origin');
        if (!origin || origin !== url.origin) fail(403, 'ไม่อนุญาตให้ส่งข้อมูลจากเว็บไซต์อื่น', 'ORIGIN_MISMATCH');
      }
      if (path === '/api/health' && method === 'GET') return response({ ok: true, configured, adminConfigured: configured, mode, storage: mode === 'local' ? 'sqlite' : 'netlify-database', monitorShareConfigured: monitorToken.length >= 24, environmentReadiness, deployment: publicDeployment });
      if (path === '/api/config' && method === 'GET') return response({ config: publicConfig((await getConfig()).value), serverNow: now() });
      if (path === '/api/admin/session' && method === 'GET') return response({ authenticated: isAdmin(request), configured });

      if (path === '/api/admin/login' && method === 'POST') {
        if (!configured) fail(503, 'ยังไม่ได้ตั้งรหัสผู้ดูแลและ SESSION_SECRET', 'ADMIN_NOT_CONFIGURED');
        await rate(request, 'admin', 10, 15 * 60_000);
        const data = await body(request, 8192);
        if (typeof data.password !== 'string' || data.password.length > 1024 || !constantEqual(hash(data.password), hash(password))) fail(401, 'รหัสผ่านไม่ถูกต้อง', 'INVALID_PASSWORD');
        const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: now() + 8 * 60 * 60_000, nonce: randomBytes(12).toString('hex') })).toString('base64url');
        return response({ ok: true }, 200, { 'Set-Cookie': cookie(request, COOKIE_ADMIN, `${payload}.${sign(payload)}`, 8 * 60 * 60) });
      }
      if (path === '/api/admin/logout' && method === 'POST') return response({ ok: true }, 200, { 'Set-Cookie': cookie(request, COOKIE_ADMIN, '', 0) });

      if (path === '/api/register' && method === 'POST') {
        if (!configured) fail(503, 'ระบบกิจกรรมยังไม่พร้อม กรุณาให้ผู้ดูแลตั้งค่ารหัสผ่านและ SESSION_SECRET ก่อนเปิดรับผู้เล่น', 'ADMIN_NOT_CONFIGURED');
        await rate(request, 'register', 600, 10 * 60_000);
        const data = await body(request, 16_384);
        const config = (await getConfig()).value;
        if (!config.registrationOpen) fail(403, 'กิจกรรมนี้ปิดรับผู้เข้าร่วมใหม่แล้ว', 'REGISTRATION_CLOSED');
        if (data.acknowledge !== true) fail(400, 'กรุณารับทราบการบันทึกข้อมูลกิจกรรม');
        const employeeId = normalizeEmployee(data.employeeId);
        if (!validPin(data.pin)) fail(400, 'PIN ต้องเป็นตัวเลข 4 หลักและไม่ใช้เลขเรียงหรือเลขซ้ำทั้งหมด', 'INVALID_PIN');
        const name = str(data.name, 'ชื่อ-สกุล', 160);
        const department = str(data.department, 'แผนก', 120);
        const displayName = str(data.displayName, 'ชื่อที่แสดงบนจอ', 40, true) || `ผู้เล่น ${employeeId.slice(-3).padStart(3, '•')}`;
        const token = randomBytes(32).toString('base64url');
        const key = participantKey(config.activityId, employeeId);
        const time = now();
        const pinSalt = randomBytes(16).toString('hex');
        const player = {
          id: randomBytes(10).toString('hex'), employeeId, name, department, displayName, pinSalt, pinHash: pinDigest(data.pin, pinSalt, secret),
          registeredAt: time, updatedAt: time, tokenHash: hash(token), sessionExpiresAt: time + 14 * DAY,
          config: clone(config), status: 'ready', currentStageIndex: 0, active: null, results: [],
        };
        if (!await store.insert(key, player)) fail(409, 'รหัสพนักงานนี้ลงทะเบียนแล้ว กรุณาเลือก “กลับเข้าเล่น” พร้อมใส่ PIN ที่เคยตั้งไว้', 'ALREADY_REGISTERED');
        return response({ state: ownerState(player, time) }, 201, { 'Set-Cookie': cookie(request, COOKIE_PLAYER, `${key.slice(2)}.${token}`, 14 * 86400) });
      }
      if (path === '/api/player/resume' && method === 'POST') {
        const data = await body(request, 8192);
        const employeeId = normalizeEmployee(data.employeeId);
        // Four-digit PIN: enforce strict per-ID and per-network online rate limits.
        await rate(request, 'resume-ip', 30, 30 * 60_000);
        await rate(request, 'resume-user', 5, 30 * 60_000, employeeId);
        const pin = data.pin;
        const config = (await getConfig()).value;
        const key = participantKey(config.activityId, employeeId);
        const row = await store.get(key);
        if (!row || !row.value.pinHash || typeof pin !== 'string' || !/^[0-9]{4}$/.test(pin) || !constantEqual(row.value.pinHash, pinDigest(pin, row.value.pinSalt, secret))) fail(401, 'รหัสพนักงานหรือ PIN ไม่ถูกต้อง หากไม่เคยตั้ง PIN หรือจำไม่ได้ กรุณาติดต่อผู้ดูแล', 'INVALID_CREDENTIALS');
        const token = randomBytes(32).toString('base64url');
        const result = await mutate(key, player => {
          expire(player, now());
          player.tokenHash = hash(token); player.sessionExpiresAt = now() + 14 * DAY; player.updatedAt = now();
        });
        return response({ state: ownerState(result.value, now()) }, 200, { 'Set-Cookie': cookie(request, COOKIE_PLAYER, `${key.slice(2)}.${token}`, 14 * 86400) });
      }
      if (path === '/api/player/change-pin' && method === 'POST') {
        const data = await body(request, 8192);
        if (!validPin(data.newPin)) fail(400, 'PIN ใหม่ต้องเป็นตัวเลข 4 หลักและไม่ใช้เลขเรียงหรือเลขซ้ำทั้งหมด', 'INVALID_PIN');
        await rate(request, 'pin-change', 5, 30 * 60_000);
        const result = await withPlayer(request, player => {
          if (!player.pinHash || typeof data.currentPin !== 'string' || !/^[0-9]{4}$/.test(data.currentPin) || !constantEqual(player.pinHash, pinDigest(data.currentPin, player.pinSalt, secret))) fail(401, 'PIN ปัจจุบันไม่ถูกต้อง', 'INVALID_PIN');
          const salt = randomBytes(16).toString('hex');
          player.pinSalt = salt; player.pinHash = pinDigest(data.newPin, salt, secret); player.updatedAt = now();
        });
        return response({ ok: true });
      }
      if (path === '/api/player/logout' && method === 'POST') return response({ ok: true }, 200, { 'Set-Cookie': cookie(request, COOKIE_PLAYER, '', 0) });
      if (path === '/api/player/state' && method === 'GET') {
        const result = await withPlayer(request, player => { if (!expire(player, now())) return { unchanged: true }; });
        return response({ state: ownerState(result.value, now()) });
      }
      if (path === '/api/player/start' && method === 'POST') {
        const data = await body(request, 8192);
        const result = await withPlayer(request, player => {
          const expired = expire(player, now());
          if (player.status === 'learning') fail(409, 'กรุณาทำคำถามความเสี่ยงและมาตรการป้องกันให้ครบก่อนเริ่มด่านต่อไป', 'LEARNING_REQUIRED');
          if (player.status === 'completed') return expired ? {} : { unchanged: true };
          const stage = player.config.stages[player.currentStageIndex];
          if (data.stageId && data.stageId !== stage.id) fail(409, 'ด่านนี้ไม่ใช่ด่านปัจจุบัน กรุณาโหลดสถานะใหม่', 'STAGE_MISMATCH');
          if (player.active) return { unchanged: true };
          const time = now();
          player.active = { stageId: stage.id, startedAt: time, deadline: time + stage.timeLimit * 1000, score: 0, foundIds: [], hitIds: [], wrongCount: 0, clicks: [], requestFeedback: {}, lastClickAt: 0 };
          player.status = 'playing'; player.updatedAt = time;
        });
        return response({ state: ownerState(result.value, now()) });
      }
      if (path === '/api/player/click' && method === 'POST') {
        const data = await body(request, 8192);
        const x = num(data.x, 'ตำแหน่ง X', 0, 1), y = num(data.y, 'ตำแหน่ง Y', 0, 1);
        const requestId = str(data.requestId, 'รหัสคำขอ', 80);
        if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId) || ['__proto__', 'prototype', 'constructor'].includes(requestId)) fail(400, 'รหัสคำขอไม่ถูกต้อง');
        const result = await withPlayer(request, player => {
          const time = now();
          if (expire(player, time)) return { feedback: { kind: 'expired', delta: 0, label: 'หมดเวลาแล้ว', explanation: '', x, y } };
          if (!player.active) {
            return { unchanged: true, feedback: { kind: 'expired', delta: 0, label: 'ด่านนี้สิ้นสุดแล้ว', explanation: '', x, y } };
          }
          const active = player.active;
          if (data.stageId && data.stageId !== active.stageId) fail(409, 'ด่านนี้ไม่ใช่ด่านปัจจุบัน', 'STAGE_MISMATCH');
          if (Object.hasOwn(active.requestFeedback, requestId)) return { unchanged: true, feedback: active.requestFeedback[requestId] };
          if (Object.keys(active.requestFeedback).length >= 600) fail(429, 'คลิกครบจำนวนสูงสุดสำหรับด่านนี้แล้ว กรุณาจบด่าน', 'TOO_MANY_CLICKS');
          if (active.lastClickAt && time - active.lastClickAt < 100) fail(429, 'กรุณารอสักครู่ก่อนเลือกจุดถัดไป', 'CLICK_TOO_FAST');
          const stage = player.config.stages[player.currentStageIndex];
          const target = stage.hotspots.find(h => Math.hypot(x - h.x, (y - h.y) * stage.imageHeight / stage.imageWidth) <= h.r);
          let feedback;
          if (target && active.hitIds.includes(target.id)) {
            feedback = { kind: 'duplicate', delta: 0, label: 'เลือกจุดนี้ไปแล้ว', explanation: '', x, y };
          } else {
            const kind = target?.type || 'miss';
            const change = kind === 'correct' ? target.points : -(target?.points ?? player.config.missPenalty);
            const before = active.score;
            active.score = Math.max(0, active.score + change);
            feedback = { kind, delta: active.score - before, label: target?.label || 'จุดนี้ไม่ใช่จุดอันตรายที่กำหนด', explanation: target?.explanation || '', x, y };
            if (target) active.hitIds.push(target.id);
            if (kind === 'correct') active.foundIds.push(target.id);
            else active.wrongCount += 1;
            active.clicks.push({ id: target?.id || requestId, ...feedback });
          }
          active.requestFeedback[requestId] = feedback;
          active.lastClickAt = time; player.updatedAt = time;
          if (active.foundIds.length === stageSummary(stage).correctCount) finishStage(player, time, 'all_found');
          return { feedback };
        });
        return response({ state: ownerState(result.value, now()), feedback: result.result.feedback });
      }
      if (path === '/api/player/learning' && method === 'POST') {
        const data = await body(request, 8192);
        if (!['risk','decision'].includes(data.kind)) fail(400, 'ประเภทคำถามไม่ถูกต้อง');
        const choice = num(data.choice, 'ตัวเลือก', 0, 2, true);
        const result = await withPlayer(request, player => {
          if (player.status !== 'learning') fail(409, 'ไม่อยู่ในขั้นตอบคำถาม', 'NOT_LEARNING');
          const index = player.currentStageIndex - 1;
          const stage = player.config.stages[index], record = player.results[index];
          if (!stage?.learning || !record?.assessment) fail(409, 'ไม่พบข้อมูลบทเรียน', 'NOT_LEARNING');
          if (data.stageId !== stage.id) fail(409, 'บทเรียนไม่ตรงกับด่าน', 'STAGE_MISMATCH');
          if (data.kind === 'decision' && !record.assessment.risk) fail(409, 'ต้องทำคำถามความเสี่ยงก่อน', 'RISK_REQUIRED');
          if (record.assessment[data.kind]) return { unchanged: true, feedback: record.assessment[data.kind] };
          const question = stage.learning[data.kind];
          const feedback = { choice, correct: choice === question.correctIndex, correctIndex: question.correctIndex, explanation: question.explanation, points: choice === question.correctIndex ? 30 : 0 };
          record.assessment[data.kind] = feedback;
          player.updatedAt = now();
          if (data.kind === 'decision') player.status = player.currentStageIndex >= player.config.stages.length ? 'completed' : 'between';
          return { feedback };
        });
        return response({ state: ownerState(result.value, now()), feedback: result.result.feedback });
      }
      if (path === '/api/player/finish' && method === 'POST') {
        const data = await body(request, 8192);
        const result = await withPlayer(request, player => {
          if (data.stageId && player.active && data.stageId !== player.active.stageId) fail(409, 'ด่านนี้ไม่ใช่ด่านปัจจุบัน', 'STAGE_MISMATCH');
          if (!player.active) return { unchanged: true };
          if (!expire(player, now())) finishStage(player, now(), 'submitted');
        });
        return response({ state: ownerState(result.value, now()) });
      }

      if (path.startsWith('/api/admin/')) {
        requireAdmin(request);
        if (path === '/api/admin/config' && method === 'GET') { const row = await getConfig(); return response({ config: row.value, version: row.version }); }
        if (path === '/api/admin/config' && method === 'PUT') {
          const data = await body(request);
          const config = validateConfig(data.config);
          const version = num(data.version, 'เวอร์ชัน', 1, Number.MAX_SAFE_INTEGER, true);
          if (!await store.cas('config', version, config)) fail(409, 'มีผู้ดูแลบันทึกการตั้งค่าก่อนหน้านี้ กรุณาโหลดใหม่แล้วตรวจการแก้ไขของคุณ', 'CONFIG_CONFLICT');
          return response({ config, version: version + 1 });
        }
        if (path === '/api/admin/upload' && method === 'POST') {
          if (Number(request.headers.get('content-length') || 0) > MAX_IMAGE + 16_384) fail(413, 'รูปภาพต้องมีขนาดไม่เกิน 4 MB');
          if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) fail(415, 'กรุณาเลือกไฟล์รูปภาพ');
          const uploadBody = await request.arrayBuffer();
          if (uploadBody.byteLength > MAX_IMAGE + 16_384) fail(413, 'รูปภาพต้องมีขนาดไม่เกิน 4 MB');
          const form = await new Response(uploadBody, { headers: { 'Content-Type': request.headers.get('Content-Type') } }).formData();
          const file = form.get('file');
          if (!file || typeof file.arrayBuffer !== 'function' || file.size <= 0 || file.size > MAX_IMAGE) fail(400, 'รูปภาพต้องมีขนาดไม่เกิน 4 MB');
          const bytes = Buffer.from(await file.arrayBuffer());
          let extension; let contentType;
          if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.subarray(12,16).toString('ascii') === 'IHDR') { extension = 'png'; contentType = 'image/png'; }
          else if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217) { extension = 'jpg'; contentType = 'image/jpeg'; }
          else if (bytes.length >= 20 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') { extension = 'webp'; contentType = 'image/webp'; }
          else fail(415, 'รองรับเฉพาะไฟล์ JPEG, PNG และ WebP เท่านั้น', 'INVALID_IMAGE');
          const id = randomBytes(20).toString('hex') + '.' + extension;
          await files.put(id, bytes, contentType);
          return response({ imageUrl: '/api/images/' + id }, 201);
        }
        if (path === '/api/admin/player-pin' && method === 'POST') {
          // Administrator-assisted enrolment for legacy accounts, or recovery for forgotten PINs.
          const data = await body(request, 8192);
          const employeeId = normalizeEmployee(data.employeeId);
          if (!validPin(data.pin)) fail(400, 'PIN ต้องเป็นตัวเลข 4 หลักและไม่ใช้เลขเรียงหรือเลขซ้ำทั้งหมด', 'INVALID_PIN');
          const config = (await getConfig()).value;
          const key = participantKey(config.activityId, employeeId);
          const salt = randomBytes(16).toString('hex');
          await mutate(key, player => { player.pinSalt = salt; player.pinHash = pinDigest(data.pin, salt, secret); player.updatedAt = now(); });
          return response({ ok: true });
        }
        if (path === '/api/admin/analytics' && method === 'GET') {
          const { players, config } = await getPlayers();
          const categories = new Map(), missed = new Map(), departments = new Map();
          for (const p of players) {
            const d = departments.get(p.department) || { department: p.department, participants: 0, finished: 0, trainingScore: 0, trainingCount: 0 };
            d.participants += 1; if (p.status === 'completed') d.finished += 1;
            for (const r of p.results) {
              if (r.assessment?.decision) { d.trainingScore += trainingScore(r); d.trainingCount += 1; }
              for (const h of r.answers || []) if (h.type === 'correct') {
                const key = `${r.stageId}:${h.id}`;
                const m = missed.get(key) || { stageId: r.stageId, label: h.label, attempts: 0, missed: 0 };
                m.attempts += 1; if (!h.found) m.missed += 1; missed.set(key,m);
              }
              const st = p.config.stages.find(s => s.id === r.stageId);
              const category = st?.learning?.category;
              if (!category || !r.assessment) continue;
              const c = categories.get(category) || { category, riskAttempts: 0, riskCorrect: 0, decisionAttempts: 0, decisionCorrect: 0 };
              for (const kind of ['risk','decision']) if (r.assessment[kind]) { c[kind+'Attempts']++; if (r.assessment[kind].correct) c[kind+'Correct']++; }
              categories.set(category,c);
            }
            departments.set(p.department,d);
          }
          return response({
            registered: players.length, completed: players.filter(p=>p.status==='completed').length,
            learningComplete: players.filter(p=>p.results.some(r=>r.assessment?.decision)).length,
            categories: [...categories.values()].sort((a,b)=>a.category.localeCompare(b.category)),
            missed: [...missed.values()].sort((a,b)=>(b.missed/b.attempts)-(a.missed/a.attempts)).slice(0,20),
            // Privacy threshold: small departments suppressed on the learning dashboard.
            departments: [...departments.values()].filter(d=>d.participants>=5).map(d=>({ department:d.department, participants:d.participants, finished:d.finished, averageTrainingScore:d.trainingCount?Math.round(d.trainingScore/d.trainingCount):null })),
            suppressedDepartments: [...departments.values()].filter(d=>d.participants<5).length,
          });
        }
        if (path === '/api/admin/participants' && method === 'GET') {
          const { players } = await getPlayers();
          return response({ participants: players.map(summary), stats: stats(players) });
        }
        if (path === '/api/admin/export' && method === 'GET') {
          const { players, config } = await getPlayers();
          return new Response(csvExport(players, config), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="GS_Hazard_Hunt_${config.activityId}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
        }
        if (path === '/api/admin/monitor-link' && method === 'GET') return response({ url: monitorToken.length >= 24 ? `/monitor#token=${encodeURIComponent(monitorToken)}` : '/monitor', shared: monitorToken.length >= 24 });
      }

      if (path === '/api/monitor' && method === 'GET') {
        const token = request.headers.get('X-Monitor-Token') || url.searchParams.get('token') || '';
        if (!isAdmin(request) && !(monitorToken.length >= 24 && constantEqual(token, monitorToken))) fail(401, 'จอสถานะต้องเปิดจากบัญชีผู้ดูแล หรือลิงก์จอที่ผู้ดูแลจัดให้', 'MONITOR_REQUIRED');
        const { players, config } = await getPlayers();
        return response({
          title: config.title, serverNow: now(), stats: stats(players),
          stages: config.stages.map(stage => ({ id: stage.id, title: stage.title, completed: players.filter(p => p.results.some(r => r.stageId === stage.id)).length, total: players.filter(p => p.config.stages.some(s => s.id === stage.id)).length })),
          players: players.map(player => ({
            id: player.id, displayName: player.displayName, department: player.department, status: player.status,
            totalScore: total(player), maxScore: maximum(player), completedStages: player.results.length,
            totalStages: player.config.stages.length, currentStageIndex: player.currentStageIndex,
            stageStates: player.config.stages.map((stage, index) => {
              const result = player.results.find(r => r.stageId === stage.id);
              return { stageId: stage.id, status: result ? 'completed' : player.active?.stageId === stage.id ? 'playing' : index === player.currentStageIndex ? 'ready' : 'locked', score: result?.score ?? (player.active?.stageId === stage.id ? player.active.score : 0), maxScore: stageSummary(stage).maxPoints };
            }),
          })),
        });
      }
      if (path.startsWith('/api/images/') && method === 'GET') {
        const id = path.slice('/api/images/'.length);
        if (!/^[a-f0-9]{40}\.(?:png|jpg|webp)$/.test(id)) fail(404, 'ไม่พบรูปภาพ');
        const file = await files.get(id);
        if (!file) fail(404, 'ไม่พบรูปภาพ');
        return new Response(file.bytes, { headers: { 'Content-Type': file.contentType, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
      }
      fail(404, 'ไม่พบรายการที่เรียก', 'NOT_FOUND');
    } catch (error) {
      if (error instanceof ApiError) return response({ error: error.message, code: error.code }, error.status);
      console.error('Hazard API failure:', error?.code || error?.name || 'Error');
      return response({ error: 'ระบบบันทึกข้อมูลขัดข้อง กรุณาลองใหม่ หากยังมีปัญหาให้ติดต่อผู้ดูแล', code: 'INTERNAL_ERROR' }, 500);
    }
  };
}
