import { api, esc, icon, toast, header, footer, emptyState, dialog, closeDialog, confirmAction, formatNumber, formatTime, formatDate, errorMessage } from './ui.js';

const app = document.querySelector('#app');
const state = { authenticated: false, config: null, version: 0, savedActivityId: '', tab: 'overview', stageId: '', spotId: '', mode: 'correct', dirty: false, saving: false, error: '', participants: [], stats: {}, search: '', filter: 'all', monitorLink: '/monitor', monitorShared: false, lastUpdate: null };
let poll;
let bound = false;
let drag = null;
let busy = null;
let suppressBoardClickUntil = 0;
const stage = () => state.config?.stages.find(s => s.id === state.stageId) || state.config?.stages[0];
const spot = () => stage()?.hotspots.find(h => h.id === state.spotId);
const maxPoints = s => s.hotspots.filter(h => h.type === 'correct').reduce((sum, h) => sum + h.points, 0);
const statuses = { ready: ['พร้อมเริ่ม', 'gray'], playing: ['กำลังเล่น', 'orange'], between: ['รอด่านถัดไป', ''], learning: ['กำลังทำบทเรียน', 'orange'], completed: ['จบกิจกรรม', 'green'] };
const statusPill = value => `<span class="pill ${statuses[value]?.[1] || ''}">${esc(statuses[value]?.[0] || value)}</span>`;
const button = (action, label, symbol, cls = 'secondary', extra = '') => `<button type="button" class="button ${cls}" data-action="${action}" ${extra}>${symbol ? icon(symbol) : ''}${label}</button>`;
const marker = (h, index) => `<button type="button" class="edit-marker ${h.type} ${h.id === state.spotId ? 'selected' : ''}" data-spot="${esc(h.id)}" data-marker="${esc(h.id)}" style="left:${h.x * 100}%;top:${h.y * 100}%;width:${h.r * 200}%" aria-label="${esc(`จุด ${index + 1}: ${h.label} กดปุ่มลูกศรเพื่อขยับ`)}" title="${esc(h.label)}"><span>${index + 1}</span></button>`;
const targetInput = (name, label, value, options = '') => `<div class="field"><label for="spot-${name}">${label}</label><input id="spot-${name}" data-spot-field="${name}" value="${esc(value)}" ${options}></div>`;

function lockEditor(label, action) {
  if (busy) return null;
  if (drag) { toast('กรุณาวางจุดบนภาพให้เรียบร้อยก่อนทำรายการ', 'error'); return null; }
  const previousFocus = document.activeElement;
  const previousInert = app.inert;
  const previousBusy = app.getAttribute('aria-busy');
  closeDialog();
  const overlay = document.createElement('dialog');
  overlay.className = 'modal';
  overlay.setAttribute('aria-label', label);
  overlay.setAttribute('aria-modal', 'true');
  overlay.tabIndex = -1;
  Object.assign(overlay.style, { padding: '32px', maxWidth: '430px', textAlign: 'center' });
  overlay.innerHTML = `<div role="status" aria-live="polite" aria-atomic="true"><div class="login-symbol" style="margin:0 auto 18px">${icon(action === 'save' ? 'save' : 'upload')}</div><h2 style="font-size:22px">${esc(label)}</h2><p class="muted mt16" style="font-size:14px">โปรดรอสักครู่ ระบบจะเปิดให้แก้ไขต่อเมื่อรายการนี้เสร็จสิ้น</p><div class="loading-line" style="margin:20px auto 0" aria-hidden="true"></div></div>`;
  overlay.addEventListener('cancel', event => event.preventDefault());
  // A modal outside #app keeps progress visible while inert blocks every editable control.
  const lock = { overlay };
  busy = lock; app.inert = true; app.setAttribute('aria-busy', 'true');
  document.body.append(overlay); overlay.showModal(); overlay.focus();
  return () => {
    if (busy !== lock) return;
    overlay.close(); overlay.remove();
    app.inert = previousInert;
    if (previousBusy === null) app.removeAttribute('aria-busy'); else app.setAttribute('aria-busy', previousBusy);
    busy = null;
    const focus = previousFocus?.isConnected ? previousFocus : app.querySelector(`[data-action="${action}"]:not(:disabled)`) || app.querySelector('.admin-side button.active');
    focus?.focus({ preventScroll: true });
  };
}

function awaitOperation(promise, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason);
    signal.addEventListener('abort', aborted, { once: true });
    Promise.resolve(promise).then(value => { signal.removeEventListener('abort', aborted); resolve(value); }, error => { signal.removeEventListener('abort', aborted); reject(error); });
  });
}

export async function mountAdmin() {
  if (!bound) {
    bound = true;
    app.addEventListener('click', onClick);
    app.addEventListener('submit', onSubmit);
    app.addEventListener('input', onInput);
    app.addEventListener('change', onChange);
    app.addEventListener('pointerdown', onPointerDown);
    app.addEventListener('pointermove', onPointerMove);
    app.addEventListener('pointerup', onPointerUp);
    app.addEventListener('pointercancel', onPointerUp);
    app.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
  }
  try {
    const session = await api('/api/admin/session');
    if (!session.authenticated) return renderLogin(session.configured);
    await loadDashboard();
  } catch (error) { renderLogin(true, errorMessage(error)); }
}

function renderLogin(configured, message = '') {
  clearInterval(poll); state.authenticated = false;
  app.innerHTML = `${header('admin')}<main class="shell" id="main"><section class="card admin-login"><div class="login-symbol">${icon('lock')}</div><div class="eyebrow">ACTIVITY CONTROL</div><h1 class="mt8">ห้องควบคุมกิจกรรม</h1><p>จัดการภาพ จุดอันตราย และคะแนน<br>พร้อมติดตามผู้เข้าร่วมได้ในที่เดียว</p>${!configured ? `<div class="info warning">${icon('info')}<div><strong>ยังไม่ได้ตั้งค่าผู้ดูแล</strong><br>ให้เจ้าของเว็บไซต์ตั้ง ADMIN_PASSWORD อย่างน้อย 12 ตัวอักษร และ SESSION_SECRET อย่างน้อย 32 ตัวอักษรใน Netlify แล้วเผยแพร่เว็บไซต์อีกครั้ง</div></div><a class="button secondary full mt24" href="/">${icon('home')}กลับหน้ากิจกรรม</a>` : `<form id="admin-login-form" class="form-stack"><div class="field"><label for="admin-password">รหัสผ่านผู้ดูแล</label><input id="admin-password" name="password" type="password" autocomplete="current-password" required maxlength="1024" placeholder="กรอกรหัสผ่านของคุณ"></div><div id="login-error" class="error-message ${message ? '' : 'hidden'}" role="alert">${esc(message)}</div><button class="button full large" type="submit">${icon('lock')}เข้าสู่ระบบผู้ดูแล</button></form><p class="field-hint mt24">สำหรับผู้จัดกิจกรรมและเจ้าหน้าที่ SHE</p>`}</section></main>${footer()}`;
}

async function loadDashboard() {
  const [configuration, participants, monitor] = await Promise.all([api('/api/admin/config'), api('/api/admin/participants'), api('/api/admin/monitor-link')]);
  state.authenticated = true; state.config = configuration.config; state.version = configuration.version; state.savedActivityId = configuration.config.activityId;
  state.stageId ||= state.config.stages[0]?.id; state.participants = participants.participants; state.stats = participants.stats;
  state.monitorLink = monitor.url; state.monitorShared = monitor.shared; state.lastUpdate = Date.now(); state.dirty = false; state.error = '';
  render();
  clearInterval(poll); poll = setInterval(() => { if (!busy && state.authenticated && state.tab === 'overview' && !document.hidden) refreshParticipants(false); }, 10_000);
}

function render() {
  if (!state.authenticated) return;
  const tabItems = [['overview', 'ภาพรวมกิจกรรม', 'chart'], ['editor', 'ออกแบบด่าน', 'target'], ['analytics', 'วิเคราะห์การเรียนรู้', 'chart'], ['settings', 'ตั้งค่ากิจกรรม', 'settings']];
  app.innerHTML = `${header('admin')}<main class="shell admin-wrap" id="main"><aside class="admin-side" aria-label="เมนูผู้ดูแล"><div class="sidebar-label">ห้องควบคุมกิจกรรม</div>${tabItems.map(([id, title, symbol]) => `<button type="button" data-tab="${id}" class="${state.tab === id ? 'active' : ''}" aria-current="${state.tab === id ? 'page' : 'false'}">${icon(symbol)}${title}</button>`).join('')}<button type="button" data-action="monitor">${icon('monitor')}เปิดจอแสดงสถานะ</button><div class="sidebar-label mt24">บัญชีผู้ดูแล</div><button type="button" data-action="logout">${icon('logout')}ออกจากระบบ</button><div class="sidebar-note">${icon('shield')}<strong>สร้างการเรียนรู้ที่ปลอดภัย</strong>ใช้ภาพหน้างานจริง พร้อมคำอธิบายแต่ละจุด เพื่อให้ทุกการค้นพบต่อยอดเป็นการป้องกัน</div></aside><section id="admin-main" class="grow">${state.tab === 'overview' ? overview() : state.tab === 'editor' ? editor() : state.tab === 'analytics' ? analytics() : settings()}</section></main>${footer()}`;
}

function heading(title, subtitle, tools = '') {
  return `<div class="admin-heading"><div><div class="eyebrow">SHE ACTIVITY MANAGER</div><h1>${title}</h1><p>${subtitle}</p></div><div class="admin-title-tools">${tools}</div></div>${state.error ? `<div class="error-message mb16" role="alert">${esc(state.error)}</div>` : ''}`;
}

function saveTools() {
  return `<span id="unsaved-label" class="unsaved ${state.dirty ? '' : 'hidden'}">${icon('edit')}ยังไม่บันทึก</span>${button('save', state.saving ? 'กำลังบันทึก…' : 'บันทึกการเปลี่ยนแปลง', 'save', '', state.saving || !state.dirty ? 'disabled' : '')}`;
}

function overview() {
  return `${heading('ภาพรวมกิจกรรม', 'ติดตามการเข้าร่วม คะแนน และความคืบหน้าของทุกด่าน', `${button('refresh', 'รีเฟรช', 'refresh', 'secondary small')}<a class="button small" href="${esc(state.monitorLink)}" target="_blank" rel="noopener">${icon('monitor')}เปิดจอแสดงผล</a>`)}<div id="admin-stats">${statsMarkup()}</div><section class="card"><div class="table-toolbar"><div class="search-field">${icon('search')}<input type="search" id="participant-search" placeholder="ค้นหาชื่อ รหัส หรือแผนก" value="${esc(state.search)}" aria-label="ค้นหาผู้เข้าร่วม"></div><select id="participant-filter" aria-label="กรองสถานะ"><option value="all" ${state.filter === 'all' ? 'selected' : ''}>ทุกสถานะ</option>${Object.entries(statuses).map(([key, [label]]) => `<option value="${key}" ${state.filter === key ? 'selected' : ''}>${label}</option>`).join('')}</select><span class="grow"></span>${button('export', 'ดาวน์โหลด CSV', 'download', 'secondary small')}</div><div id="participant-table">${participantsTable()}</div></section><div class="info mt24">${icon('info')}<div>ข้อมูลจะอัปเดตทุก 10 วินาทีขณะเปิดหน้านี้ · ผู้เข้าร่วม 1 คนต่อรหัสพนักงานต่อกิจกรรม<br>จอแสดงผลใช้ชื่อบนจอและแผนก ส่วนชื่อจริงและรหัสพนักงานจะแสดงเฉพาะผู้ดูแล</div></div>`;
}

function statsMarkup() {
  return `<div class="stats-grid">${[
    ['ผู้เข้าร่วมทั้งหมด', state.stats.registered || 0, 'คน', 'users', ''],
    ['กำลังเล่น', state.stats.active || 0, 'คน', 'play', 'orange'],
    ['จบกิจกรรมแล้ว', state.stats.completed || 0, 'คน', 'checkcircle', 'green'],
    ['คะแนนเฉลี่ย', state.stats.averageScore || 0, 'คะแนน', 'trophy', ''],
  ].map(([label, value, unit, symbol, color]) => `<div class="card stat-card ${color}"><div class="stat-top">${label}<span class="stat-icon">${icon(symbol)}</span></div><strong>${formatNumber(value)}</strong><small>${unit}</small></div>`).join('')}</div>`;
}

function participantsTable() {
  const query = state.search.trim().toLocaleLowerCase();
  const people = state.participants.filter(p => (state.filter === 'all' || p.status === state.filter) && (!query || [p.name, p.employeeId, p.department, p.displayName].some(v => String(v || '').toLocaleLowerCase().includes(query))));
  if (!people.length) return `${emptyState(state.participants.length ? 'ไม่พบผู้เข้าร่วมที่ตรงกับการค้นหา' : 'พร้อมสำหรับผู้เล่นคนแรก', state.participants.length ? 'ลองเปลี่ยนคำค้นหรือเลือกทุกสถานะ' : 'เมื่อพนักงานลงทะเบียน ข้อมูลและความคืบหน้าจะแสดงที่นี่', 'users')}<div class="table-footer"><span>ผู้เข้าร่วมทั้งหมด ${formatNumber(state.participants.length)} คน</span><span>กิจกรรม ${esc(state.config.activityId)}</span></div>`;
  return `<div class="table-scroll"><table class="data-table"><thead><tr><th>ผู้เข้าร่วม</th><th>แผนก</th><th>ความคืบหน้า</th><th>คะแนนสะสม</th><th>สถานะ</th><th></th></tr></thead><tbody>${people.map(p => `<tr><td><div class="name">${esc(p.name)}</div><div class="sub">${esc(p.employeeId)} · ${esc(p.displayName)}</div></td><td>${esc(p.department)}</td><td><div class="mini-progress" aria-label="จบ ${p.completedStages} จาก ${p.totalStages} ด่าน">${Array.from({ length: p.totalStages }, (_, i) => `<span class="${i < p.completedStages ? 'done' : i === p.currentStageIndex && p.status === 'playing' ? 'active' : ''}"></span>`).join('')}</div><div class="sub mt8">${p.completedStages}/${p.totalStages} ด่าน</div></td><td><strong class="blue-text mono">${formatNumber(p.totalScore)}</strong><span class="sub"> / ${formatNumber(p.maxScore)}</span></td><td>${statusPill(p.status)}</td><td><button type="button" class="button ghost icon-button" data-participant="${esc(p.id)}" aria-label="ดูรายละเอียด ${esc(p.name)}">${icon('eye')}</button></td></tr>`).join('')}</tbody></table></div><div class="table-footer"><span>แสดง ${formatNumber(people.length)} จาก ${formatNumber(state.participants.length)} คน</span><span>อัปเดต ${esc(state.lastUpdate ? new Date(state.lastUpdate).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Bangkok' }) : '–')}</span></div>`;
}

async function refreshParticipants(announce = true) {
  try {
    const result = await api('/api/admin/participants'); state.participants = result.participants; state.stats = result.stats; state.lastUpdate = Date.now();
    if (state.tab === 'overview') { document.querySelector('#admin-stats').innerHTML = statsMarkup(); document.querySelector('#participant-table').innerHTML = participantsTable(); }
    if (announce) toast('อัปเดตข้อมูลผู้เข้าร่วมแล้ว');
  } catch (error) { if (announce) handleError(error); }
}

function questionEditor(kind,heading,q){
 return `<div class="learn-editor-group"><h3>${heading}</h3><div class="field"><label>คำถาม</label><textarea data-learning-field="${kind}.question" maxlength="300" required>${esc(q.question)}</textarea></div>${q.options.map((answer,i)=>`<div class="field"><label>ตัวเลือก ${i+1}</label><input data-learning-field="${kind}.options.${i}" value="${esc(answer)}" maxlength="200" required></div>`).join('')}<div class="field"><label>เฉลยที่ถูกต้อง</label><select data-learning-field="${kind}.correctIndex">${q.options.map((_,i)=>`<option value="${i}" ${q.correctIndex===i?'selected':''}>ตัวเลือก ${i+1}</option>`).join('')}</select></div><div class="field"><label>คำอธิบายเฉลย</label><textarea data-learning-field="${kind}.explanation" maxlength="800">${esc(q.explanation)}</textarea></div></div>`;
}
function learningEditor(stage){
 const l=stage.learning;
 return `<section class="card learning-editor card-pad"><div class="row spread wrap"><div><h2>Safety Learning Lab</h2><p class="section-note">คำถามเพิ่มคะแนนทักษะ 30 + 30 คะแนน หลังค้นหาจุดอันตราย</p></div><label class="row"><input id="learning-toggle" type="checkbox" ${l?'checked':''}> เปิดคำถามท้ายด่าน</label></div>${l?`<div class="field mt16"><label>หมวดอันตราย</label><input data-learning-field="category" maxlength="80" value="${esc(l.category)}"></div><div class="learning-editor-grid">${questionEditor('risk','02 · What’s the Risk?',l.risk)}${questionEditor('decision','03 · Safety Decision',l.decision)}</div>`:'<p class="section-note mt16">ปิดระบบคำถามสำหรับด่านนี้ ใช้เฉพาะเกมค้นหาจุดอันตราย</p>'}</section>`;
}
function analytics(){
 const a=state.analytics;
 if(!a)return `${heading('Learning Analytics','วิเคราะห์ความสามารถในการระบุอันตรายและเลือกมาตรการป้องกัน') }<div class="card card-pad">กำลังโหลดข้อมูล...</div>`;
 const pct=(n,d)=>d?Math.round(100*n/d):0;
 const bars=a.categories.map(c=>`<div class="analytic-row"><strong>${esc(c.category)}</strong><div><span>เข้าใจความเสี่ยง ${pct(c.riskCorrect,c.riskAttempts)}% (${c.riskAttempts})</span><div class="analytic-bar"><i style="width:${pct(c.riskCorrect,c.riskAttempts)}%"></i></div><span>เลือกการป้องกัน ${pct(c.decisionCorrect,c.decisionAttempts)}% (${c.decisionAttempts})</span><div class="analytic-bar teal"><i style="width:${pct(c.decisionCorrect,c.decisionAttempts)}%"></i></div></div></div>`).join('');
 return `${heading('Learning Analytics Dashboard','วิเคราะห์ประเด็นที่พนักงานยังมองข้าม เพื่อวางแผน Safety Talk และ Training',button('analytics-refresh','อัปเดตข้อมูล','refresh','secondary small'))}<div class="learning-stats"><div class="card card-pad"><small>ผู้เข้าร่วม</small><strong>${a.registered}</strong></div><div class="card card-pad"><small>จบกิจกรรม</small><strong>${a.completed}</strong></div><div class="card card-pad"><small>ผ่านบทเรียนแล้ว</small><strong>${a.learningComplete}</strong></div></div><section class="card card-pad"><h2>อัตราตอบถูกตามหมวดอันตราย</h2><p class="section-note">แยกการรับรู้ความเสี่ยงและการตัดสินใจ ใช้เฉพาะผู้ที่ตอบคำถามแล้ว</p>${bars||'<p class="section-note mt16">ยังไม่มีคำตอบของเกมเวอร์ชันใหม่</p>'}</section><section class="card card-pad mt24"><h2>จุดอันตรายที่มองไม่เห็นบ่อยที่สุด</h2><p class="section-note">วิเคราะห์จากด่านที่เล่นจบแล้ว ไม่ใช่ข้อบกพร่องจริงของพนักงาน</p><div class="table-scroll"><table class="data-table"><thead><tr><th>จุดอันตราย</th><th>พลาด / ครั้ง</th><th>อัตราพลาด</th></tr></thead><tbody>${a.missed.map(m=>`<tr><td>${esc(m.label)}</td><td>${m.missed} / ${m.attempts}</td><td>${pct(m.missed,m.attempts)}%</td></tr>`).join('')||'<tr><td colspan="3">ยังไม่มีข้อมูล</td></tr>'}</tbody></table></div></section><section class="card card-pad mt24"><h2>ข้อมูลระดับแผนก</h2><p class="section-note">แสดงเฉพาะแผนกที่มีผู้เข้าร่วมตั้งแต่ 5 คนขึ้นไป เพื่อหลีกเลี่ยงการเปิดเผยข้อมูลกลุ่มขนาดเล็ก</p><div class="table-scroll"><table class="data-table"><thead><tr><th>แผนก</th><th>ผู้เข้าร่วม</th><th>จบกิจกรรม</th><th>คะแนนทักษะเฉลี่ย/100</th></tr></thead><tbody>${a.departments.map(d=>`<tr><td>${esc(d.department)}</td><td>${d.participants}</td><td>${d.finished}</td><td>${d.averageTrainingScore??'—'}</td></tr>`).join('')||'<tr><td colspan="4">ยังไม่มีแผนกที่ครบเกณฑ์</td></tr>'}</tbody></table></div><p class="section-note mt16">ปกปิด ${a.suppressedDepartments} แผนกที่มีผู้เข้าร่วมน้อยกว่า 5 คน</p></section>`;
}
async function refreshAnalytics(){try{const data=await api('/api/admin/analytics');state.analytics=data;if(state.tab==='analytics')render();}catch(e){toast(errorMessage(e),'error');}}
function editor() {
  const s = stage(); state.stageId = s.id;
  return `${heading('ออกแบบด่านค้นหาอันตราย', 'เพิ่มภาพ เลือกตำแหน่ง และกำหนดคะแนนได้ด้วยตัวเอง', saveTools())}<div class="editor-layout"><nav class="stage-nav" aria-label="เลือกด่าน">${state.config.stages.map((item, index) => `<div class="stage-nav-item ${item.id === s.id ? 'selected' : ''}" data-stage="${esc(item.id)}" role="button" tabindex="0" aria-label="เลือกด่าน ${index + 1} ${esc(item.title)}">${item.imageUrl ? `<img src="${esc(item.imageUrl)}" alt="ภาพด่าน ${esc(item.title)}" draggable="false">` : `<div class="text-center mt8 mb16 muted">${icon('image')}</div>`}<div class="stage-nav-label">STAGE ${String(index + 1).padStart(2, '0')}</div><strong>${esc(item.title || 'ด่านใหม่')}</strong><p>${item.hotspots.filter(h => h.type === 'correct').length} จุดอันตราย · ${formatNumber(maxPoints(item))} คะแนน</p><div class="stage-actions"><button type="button" data-action="stage-up" data-id="${esc(item.id)}" ${index === 0 ? 'disabled' : ''} aria-label="เลื่อนด่านขึ้น">ย้ายขึ้น</button><button type="button" data-action="stage-down" data-id="${esc(item.id)}" ${index === state.config.stages.length - 1 ? 'disabled' : ''} aria-label="เลื่อนด่านลง">ย้ายลง</button></div></div>`).join('')}${button('add-stage', 'เพิ่มด่าน', 'plus', 'secondary full', state.config.stages.length >= 30 ? 'disabled' : '')}</nav><div class="editor-main"><section class="card editor-details"><div class="field"><label for="stage-title">ชื่อด่าน</label><input id="stage-title" data-stage-field="title" value="${esc(s.title)}" required maxlength="120" placeholder="เช่น คลังสินค้า"></div><div class="field"><label for="stage-time">เวลา (วินาที)</label><input id="stage-time" data-stage-field="timeLimit" type="number" min="10" max="3600" step="1" value="${s.timeLimit}" required></div><div class="field full"><label for="stage-description">คำแนะนำก่อนเริ่มด่าน</label><textarea id="stage-description" data-stage-field="description" maxlength="1000" placeholder="เช่น มองหาจุดที่อาจทำให้เกิดการสะดุด หกล้ม หรือสิ่งของตกหล่น">${esc(s.description)}</textarea></div></section>${learningEditor(s)}<section class="card editor-panel"><div class="editor-toolbar"><div class="segmented" aria-label="ประเภทจุดที่จะเพิ่ม"><button type="button" data-mode="correct" class="${state.mode === 'correct' ? 'active' : ''}">${icon('check')}จุดถูก · อันตราย</button><button type="button" data-mode="wrong" class="${state.mode === 'wrong' ? 'active' : ''}">${icon('x')}จุดผิด · ปลอดภัย</button></div><div class="row gap8">${button('add-center', 'เพิ่มจุด', 'plus', 'secondary small', !s.imageUrl ? 'disabled' : '')}${button('upload', s.imageUrl ? 'เปลี่ยนภาพ' : 'อัปโหลดภาพ', 'upload', 'soft small')}</div><input class="file-input" type="file" id="stage-upload" accept="image/jpeg,image/png,image/webp"></div>${s.imageUrl ? `<div class="editor-board" id="editor-board" tabindex="0" aria-label="คลิกบนภาพเพื่อเพิ่มจุด ${state.mode === 'correct' ? 'อันตราย' : 'ปลอดภัย'}"><img src="${esc(s.imageUrl)}" alt="ภาพสำหรับกำหนดจุด: ${esc(s.title)}" draggable="false"><div id="editor-markers">${s.hotspots.map(marker).join('')}</div></div><div class="editor-hint">${icon('info')} คลิกพื้นที่ว่างเพื่อเพิ่มจุด · คลิกวงกลมเพื่อเลือก · ลากวงกลมเพื่อย้าย · ปรับขนาดและคะแนนด้านล่าง<br>วงสีเขียว = จุดอันตรายที่ได้คะแนน · วงสีแดง = จุดปลอดภัยที่หักคะแนน</div>` : `<div class="editor-empty">${icon('image')}<strong>เริ่มจากภาพพื้นที่ที่ต้องการสำรวจ</strong><span>อัปโหลดภาพ JPEG, PNG หรือ WebP<br>ระบบจะย่อภาพให้เหมาะกับการเล่นบนโทรศัพท์</span>${button('upload', 'เลือกรูปภาพ', 'upload')}</div>`}</section><div class="hotspot-edit"><section class="card hotspot-list"><h3>จุดที่กำหนด <span class="muted">(${s.hotspots.length}/60)</span></h3><div id="spot-list">${spotList()}</div></section><section class="card spot-properties" id="spot-properties">${spotProperties()}</section></div><div class="stage-footer"><span id="stage-summary">${stageSummaryText(s)}</span>${button('delete-stage', 'ลบด่านนี้', 'trash', 'danger small', state.config.stages.length <= 1 ? 'disabled' : '')}</div><div class="info mt24">${icon('info')}<div>เมื่อบันทึก การตั้งค่าใหม่จะใช้กับผู้ที่ลงทะเบียนหลังจากนี้ ผู้ที่ลงทะเบียนไว้แล้วจะเล่นตามด่านและคะแนนชุดเดิมจนจบ</div></div></div></div>`;
}

function stageSummaryText(s) { return `${s.hotspots.filter(h => h.type === 'correct').length} จุดอันตราย · ${s.hotspots.filter(h => h.type === 'wrong').length} จุดปลอดภัย · คะแนนเต็ม ${formatNumber(maxPoints(s))} · ${formatTime(s.timeLimit)}`; }

function spotList() {
  return stage().hotspots.length ? stage().hotspots.map((h, i) => `<button type="button" class="spot-row ${h.type} ${state.spotId === h.id ? 'active' : ''}" data-spot="${esc(h.id)}"><span class="spot-n">${i + 1}</span><span class="spot-name">${esc(h.label)}</span><span class="spot-points">${h.type === 'correct' ? '+' : '−'}${formatNumber(h.points)}</span></button>`).join('') : `<p class="field-hint">ยังไม่มีจุด กดบนภาพเพื่อเพิ่มจุดแรก</p>`;
}

function spotProperties() {
  const h = spot();
  if (!h) return `<div class="text-center muted" style="padding:26px 4px">${icon('target')}<h3 class="mt16">เลือกจุดเพื่อแก้ไข</h3><p class="field-hint">เลือกวงกลมบนภาพหรือรายการทางซ้าย<br>แล้วกำหนดชื่อ คำอธิบาย และคะแนน</p></div>`;
  const index = stage().hotspots.indexOf(h);
  return `<div class="row spread mb16"><h3 style="margin:0">รายละเอียดจุด ${index + 1}</h3>${button('delete-spot', 'ลบจุด', 'trash', 'danger small')}</div><div class="field"><label for="spot-type">ประเภทจุด</label><select id="spot-type" data-spot-field="type"><option value="correct" ${h.type === 'correct' ? 'selected' : ''}>จุดถูก — อันตรายที่ต้องค้นหา</option><option value="wrong" ${h.type === 'wrong' ? 'selected' : ''}>จุดผิด — จุดปลอดภัยที่ใช้ทดสอบ</option></select></div>${targetInput('label', 'ชื่อจุด', h.label, 'type="text" required maxlength="160" placeholder="เช่น วางสิ่งของกีดขวางทางเดิน"')}<div class="field-grid">${targetInput('points', h.type === 'correct' ? 'คะแนนที่ได้รับ' : 'คะแนนที่หัก', h.points, `type="number" min="${h.type === 'correct' ? 1 : 0}" max="1000" step="1" required`)}${targetInput('r', 'รัศมี (% ของความกว้างภาพ)', Math.round(h.r * 10000) / 100, 'type="number" min="0.8" max="25" step="0.01" required')}</div><div class="field"><label for="spot-radius-range">ปรับขนาดวงกลม</label><input id="spot-radius-range" data-spot-field="radiusRange" type="range" min="0.8" max="25" step="0.01" value="${Math.round(h.r * 10000) / 100}" aria-label="รัศมีวงกลม"></div><div class="field-grid">${targetInput('x', 'ตำแหน่งแนวนอน (%)', Math.round(h.x * 10000) / 100, 'type="number" min="0" max="100" step="0.01" required')}${targetInput('y', 'ตำแหน่งแนวตั้ง (%)', Math.round(h.y * 10000) / 100, 'type="number" min="0" max="100" step="0.01" required')}</div><div class="field"><label for="spot-explanation">คำอธิบายหลังเลือกจุดนี้</label><textarea id="spot-explanation" data-spot-field="explanation" maxlength="1000" placeholder="อธิบายอันตรายหรือวิธีป้องกันที่ถูกต้อง">${esc(h.explanation)}</textarea></div><p id="overlap-note" class="field-hint ${hasOverlap(stage(), h) ? 'red-text' : ''}">${hasOverlap(stage(), h) ? 'วงกลมนี้ซ้อนกับจุดอื่น กรุณาขยับหรือลดรัศมีก่อนบันทึก' : 'แต่ละจุดนับคะแนนได้ครั้งเดียว · วงกลมต้องไม่ซ้อนกัน'}</p>`;
}

function settings() {
  const c = state.config;
  return `${heading('ตั้งค่ากิจกรรม', 'ปรับชื่อกิจกรรม การรับสมัคร และกติกาคะแนน', saveTools())}<section class="card settings-card"><h2 class="card-title">ข้อมูลกิจกรรม</h2><div class="form-stack mt24"><div class="field"><label for="setting-title">ชื่อกิจกรรม</label><input id="setting-title" data-setting="title" value="${esc(c.title)}" required maxlength="160"></div><div class="field"><label for="setting-subtitle">คำโปรย</label><textarea id="setting-subtitle" data-setting="subtitle" maxlength="500">${esc(c.subtitle)}</textarea></div><div class="field"><label for="setting-activityId">รหัสรอบกิจกรรม</label><input id="setting-activityId" data-setting="activityId" value="${esc(c.activityId)}" pattern="[a-zA-Z0-9_-]+" required maxlength="80"><p class="field-hint">เช่น gs-safety-2026 · ใช้อักษรอังกฤษ ตัวเลข - และ _</p><div class="info warning">${icon('info')}<div>เปลี่ยนรหัสนี้เมื่อต้องการเริ่มกิจกรรมรอบใหม่ พนักงานจะลงทะเบียนได้อีกครั้ง และรายงานจะแสดงรอบใหม่ ข้อมูลรอบเดิมยังคงเก็บอยู่และเรียกดูได้เมื่อเปลี่ยนกลับเป็นรหัสเดิม</div></div></div></div><hr class="rule-line"><h2 class="card-title">การเข้าร่วมและคะแนน</h2><div class="setting-row"><div><h3>เปิดรับผู้เข้าร่วมใหม่</h3><p>เมื่อปิด ผู้ที่ลงทะเบียนไว้แล้วยังคงเล่นและกลับเข้าเล่นต่อได้</p></div><label class="switch"><input type="checkbox" data-setting="registrationOpen" ${c.registrationOpen ? 'checked' : ''} aria-label="เปิดรับผู้เข้าร่วมใหม่"><span class="switch-slider"></span></label></div><div class="setting-row"><div><h3>หักคะแนนเมื่อคลิกพื้นที่อื่น</h3><p>คะแนนที่หักเมื่อคลิกนอกจุดที่กำหนด ตั้ง 0 เพื่อไม่หักคะแนน<br>คะแนนแต่ละด่านจะไม่ต่ำกว่า 0</p></div><input type="number" data-setting="missPenalty" value="${c.missPenalty}" min="0" max="1000" step="1" aria-label="คะแนนหักเมื่อคลิกพื้นที่อื่น" required></div><div class="setting-row"><div><h3>จอแสดงสถานะกิจกรรม</h3><p>${state.monitorShared ? 'เปิดลิงก์จอแสดงผลบนคอมพิวเตอร์หรือโทรทัศน์อีกเครื่องได้ ผู้มีลิงก์จะเห็นชื่อบนจอ แผนก และคะแนน' : 'เปิดได้ในเบราว์เซอร์ที่เข้าสู่ระบบผู้ดูแล หากต้องการเปิดอีกเครื่อง ให้ตั้ง MONITOR_TOKEN ใน Netlify'}</p></div>${button('copy-monitor', 'คัดลอกลิงก์', 'copy', 'secondary small')}</div><div class="info mt24">${icon('lock')}<div>รหัสผ่านผู้ดูแลตั้งค่าที่ Netlify และไม่เก็บในหน้าเว็บ<br>ระบบคำนวณคะแนนและตรวจเวลาให้อัตโนมัติ</div></div></section>`;
}

function dirty() {
  state.dirty = true; state.error = '';
  document.querySelector('#unsaved-label')?.classList.remove('hidden');
  const save = app.querySelector('[data-action="save"]'); if (save) save.disabled = state.saving;
}
function renderSpotUI(properties = true) {
  const s = stage();
  const markers = document.querySelector('#editor-markers'); if (markers) markers.innerHTML = s.hotspots.map(marker).join('');
  const list = document.querySelector('#spot-list'); if (list) list.innerHTML = spotList();
  if (properties) { const panel = document.querySelector('#spot-properties'); if (panel) panel.innerHTML = spotProperties(); }
  const summary = document.querySelector('#stage-summary'); if (summary) summary.textContent = stageSummaryText(s);
  const note = document.querySelector('#overlap-note');
  if (note && spot()) { const overlap = hasOverlap(s, spot()); note.textContent = overlap ? 'วงกลมนี้ซ้อนกับจุดอื่น กรุณาขยับหรือลดรัศมีก่อนบันทึก' : 'แต่ละจุดนับคะแนนได้ครั้งเดียว · วงกลมต้องไม่ซ้อนกัน'; note.classList.toggle('red-text', overlap); }
  updateStageNav();
}
function updateStageNav() {
  const s = stage(); const item = app.querySelector(`.stage-nav-item[data-stage="${CSS.escape(s.id)}"]`);
  if (item) { item.querySelector('strong').textContent = s.title || 'ด่านใหม่'; item.querySelector('p').textContent = `${s.hotspots.filter(h => h.type === 'correct').length} จุดอันตราย · ${formatNumber(maxPoints(s))} คะแนน`; }
  const count = app.querySelector('.hotspot-list h3 span'); if (count) count.textContent = `(${s.hotspots.length}/60)`;
}
function hasOverlap(s, selected) { return s.hotspots.some(h => h.id !== selected.id && Math.hypot(h.x - selected.x, (h.y - selected.y) * s.imageHeight / s.imageWidth) < h.r + selected.r - .00001); }

function addSpot(x, y) {
  const s = stage(); if (!s.imageUrl) return;
  if (s.hotspots.length >= 60) return toast('แต่ละด่านกำหนดได้ไม่เกิน 60 จุด', 'error');
  const maxRadius = s.hotspots.reduce((r, h) => Math.min(r, Math.hypot(x - h.x, (y - h.y) * s.imageHeight / s.imageWidth) - h.r - .002), .04);
  if (maxRadius < .008) return toast('ตำแหน่งนี้ใกล้จุดเดิมเกินไป กรุณาเลือกพื้นที่ว่าง', 'error');
  const h = { id: 'spot-' + crypto.randomUUID().slice(0, 12), type: state.mode, x, y, r: Math.min(.04, maxRadius), points: state.mode === 'correct' ? 10 : 5, label: `${state.mode === 'correct' ? 'จุดอันตราย' : 'จุดปลอดภัย'} ${s.hotspots.length + 1}`, explanation: '' };
  s.hotspots.push(h); state.spotId = h.id; dirty(); renderSpotUI();
  document.querySelector('#spot-label')?.focus();
}

async function onClick(event) {
  if (busy) { event.preventDefault(); return; }
  const target = event.target.closest('button,a,[data-stage]');
  if (target?.dataset.tab) { state.tab = target.dataset.tab; state.error = ''; render(); if (state.tab === 'overview') refreshParticipants(false); if(state.tab === 'analytics')refreshAnalytics(); return; }
  if (target?.dataset.action) {
    event.preventDefault();
    const action = target.dataset.action;
    try {
      if (action === 'save') return await saveConfig();
      if (action === 'refresh') return await refreshParticipants();
      if (action === 'analytics-refresh') return await refreshAnalytics();
      if (action === 'monitor') { window.open(state.monitorLink, '_blank', 'noopener'); return; }
      if (action === 'copy-monitor') return await copyMonitorLink();
      if (action === 'export') return await exportCsv(target);
      if (action === 'logout') {
        if (state.dirty && !await confirmAction('ยังมีการแก้ไขที่ไม่ได้บันทึก', 'ออกจากระบบโดยไม่บันทึกการเปลี่ยนแปลงหรือไม่', 'ออกจากระบบ')) return;
        await api('/api/admin/logout', { method: 'POST', body: {} }); state.dirty = false; renderLogin(true); return;
      }
      if (action === 'upload') { document.querySelector('#stage-upload')?.click(); return; }
      if (action === 'add-center') {
        let position = null;
        for (const [x, y] of [[.5,.5],[.25,.25],[.75,.25],[.25,.75],[.75,.75],[.1,.5],[.9,.5],[.5,.15],[.5,.85]]) if (!stage().hotspots.some(h => Math.hypot(h.x - x, (h.y - y) * stage().imageHeight / stage().imageWidth) < h.r + .015)) { position = [x, y]; break; }
        if (position) addSpot(...position); else toast('กรุณาคลิกพื้นที่ว่างบนภาพเพื่อเพิ่มจุด', 'error'); return;
      }
      if (action === 'add-stage') {
        const s = { id: 'stage-' + crypto.randomUUID().slice(0, 12), title: `ด่านที่ ${state.config.stages.length + 1}`, description: '', imageUrl: '', imageWidth: 1440, imageHeight: 900, timeLimit: 90, learning: null, hotspots: [] };
        state.config.stages.push(s); state.stageId = s.id; state.spotId = ''; dirty(); render(); return;
      }
      if (action === 'delete-stage') {
        if (state.config.stages.length <= 1) return;
        if (!await confirmAction('ลบด่านนี้หรือไม่', `ด่าน “${stage().title}” และจุดทั้งหมดในด่านจะถูกนำออกจากการตั้งค่า การเปลี่ยนแปลงจะมีผลเมื่อกดบันทึก`, 'ลบด่าน')) return;
        state.config.stages = state.config.stages.filter(s => s.id !== state.stageId); state.stageId = state.config.stages[0].id; state.spotId = ''; dirty(); render(); return;
      }
      if (action === 'delete-spot') {
        const h = spot(); if (!h) return;
        if (!await confirmAction('ลบจุดนี้หรือไม่', h.label, 'ลบจุด')) return;
        stage().hotspots = stage().hotspots.filter(h => h.id !== state.spotId); state.spotId = ''; dirty(); renderSpotUI(); return;
      }
      if (action === 'stage-up' || action === 'stage-down') {
        const current = state.config.stages.findIndex(s => s.id === target.dataset.id); const next = current + (action === 'stage-up' ? -1 : 1);
        if (next < 0 || next >= state.config.stages.length) return;
        [state.config.stages[current], state.config.stages[next]] = [state.config.stages[next], state.config.stages[current]]; dirty(); render(); return;
      }
    } catch (error) { handleError(error); }
    return;
  }
  if (target?.dataset.participant) return showParticipant(target.dataset.participant);
  if (target?.dataset.mode) { state.mode = target.dataset.mode; app.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === state.mode)); return; }
  if (target?.dataset.spot) { if (Date.now() < suppressBoardClickUntil) return; state.spotId = target.dataset.spot; renderSpotUI(); return; }
  if (target?.dataset.stage) { state.stageId = target.dataset.stage; state.spotId = ''; state.error = ''; render(); return; }
  const board = event.target.closest('#editor-board');
  if (board && Date.now() >= suppressBoardClickUntil && !event.target.closest('.edit-marker')) {
    const rect = board.getBoundingClientRect(); addSpot(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)));
  }
}

async function onSubmit(event) {
  if (busy) { event.preventDefault(); return; }
  if (event.target.id !== 'admin-login-form') return;
  event.preventDefault(); const form = event.target; const submit = form.querySelector('button[type="submit"]'); submit.disabled = true;
  const message = document.querySelector('#login-error'); message.classList.add('hidden');
  try { await api('/api/admin/login', { method: 'POST', body: { password: form.elements.password.value } }); form.reset(); await loadDashboard(); }
  catch (error) { message.textContent = errorMessage(error); message.classList.remove('hidden'); submit.disabled = false; }
}

function onInput(event) {
  if (busy) return;
  const target = event.target;
  if (target.id === 'participant-search') { state.search = target.value; document.querySelector('#participant-table').innerHTML = participantsTable(); return; }
  if (target.dataset.learningField) {
    const parts=target.dataset.learningField.split('.');let obj=stage().learning;
    for(let i=0;i<parts.length-1;i++)obj=obj[parts[i]];
    obj[parts.at(-1)]=parts.at(-1)==='correctIndex'?Number(target.value):target.value;
    dirty();return;
  }
  if (target.dataset.stageField) { stage()[target.dataset.stageField] = target.type === 'number' ? Number(target.value) : target.value; dirty(); updateStageNav(); return; }
  if (target.dataset.setting) { state.config[target.dataset.setting] = target.type === 'checkbox' ? target.checked : target.type === 'number' ? Number(target.value) : target.value; dirty(); return; }
  const field = target.dataset.spotField; const h = spot(); if (!field || !h) return;
  if (['x', 'y', 'r', 'radiusRange'].includes(field)) {
    const property = field === 'radiusRange' ? 'r' : field;
    if (!Number.isFinite(Number(target.value))) return;
    h[property] = Number(target.value) / 100;
    if (field === 'radiusRange') { const number = document.querySelector('#spot-r'); if (number) number.value = Number(target.value); }
    if (field === 'r') { const range = document.querySelector('#spot-radius-range'); if (range) range.value = Number(target.value); }
  } else h[field] = field === 'points' ? Number(target.value) : target.value;
  dirty(); renderSpotUI(false);
}

async function onChange(event) {
  if (busy) return;
  const target = event.target;
  if (target.id === 'learning-toggle') {
    if(target.checked) stage().learning={category:'General Safety',risk:{question:'อันตรายสำคัญในภาพคืออะไร?',options:['อันตรายที่อาจทำให้เกิดการบาดเจ็บ','ไม่พบอันตราย','ไม่มีความเสี่ยง'],correctIndex:0,explanation:'ระบุสาเหตุและผลกระทบจากสิ่งที่พบ'},decision:{question:'ควรทำอย่างไรเมื่อพบสภาพไม่ปลอดภัย?',options:['ทำงานต่อทันที','หยุดและแจ้งผู้รับผิดชอบเพื่อควบคุมความเสี่ยง','เพิกเฉย'],correctIndex:1,explanation:'หยุดเมื่อไม่ปลอดภัย แจ้งและควบคุมก่อนทำงาน'}};
    else stage().learning=null;
    dirty();render();return;
  }
  if (target.id === 'participant-filter') { state.filter = target.value; document.querySelector('#participant-table').innerHTML = participantsTable(); }
  if (target.dataset.spotField === 'type' && spot()) {
    spot().type = target.value; if (target.value === 'correct' && spot().points < 1) spot().points = 10; dirty(); renderSpotUI();
  }
  if (target.id === 'stage-upload' && target.files?.[0]) {
    const file = target.files[0]; target.value = '';
    try { await uploadImage(file); } catch (error) { handleError(error); }
  }
}

function onPointerDown(event) {
  if (busy) return;
  const element = event.target.closest('[data-marker]'); if (!element || event.button !== 0) return;
  const h = stage().hotspots.find(h => h.id === element.dataset.marker); if (!h) return;
  state.spotId = h.id;
  drag = { id: h.id, element, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: h.x, y: h.y, moved: false, bounds: document.querySelector('#editor-board').getBoundingClientRect() };
  element.setPointerCapture(event.pointerId); event.preventDefault();
  app.querySelectorAll('.edit-marker').forEach(el => el.classList.toggle('selected', el.dataset.marker === h.id));
}
function onPointerMove(event) {
  if (busy) return;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const h = stage().hotspots.find(h => h.id === drag.id); if (!h) return;
  if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3) drag.moved = true;
  if (!drag.moved) return;
  h.x = Math.max(0, Math.min(1, drag.x + (event.clientX - drag.startX) / drag.bounds.width));
  h.y = Math.max(0, Math.min(1, drag.y + (event.clientY - drag.startY) / drag.bounds.height));
  drag.element.style.left = `${h.x * 100}%`; drag.element.style.top = `${h.y * 100}%`;
}
function onPointerUp(event) {
  if (busy) return;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const h = stage().hotspots.find(h => h.id === drag.id);
  if (drag.moved && h) {
    if (hasOverlap(stage(), h)) { h.x = drag.x; h.y = drag.y; toast('ตำแหน่งใหม่ซ้อนกับจุดอื่น กรุณาลองขยับอีกครั้ง', 'error'); }
    else dirty();
  }
  if (drag.element.hasPointerCapture(event.pointerId)) drag.element.releasePointerCapture(event.pointerId);
  drag = null; suppressBoardClickUntil = Date.now() + 250; renderSpotUI();
}
function onKeyDown(event) {
  if (busy) { event.preventDefault(); return; }
  const stageButton = event.target.closest('[data-stage]');
  if (stageButton && event.target === stageButton && ['Enter', ' '].includes(event.key)) { event.preventDefault(); state.stageId = stageButton.dataset.stage; state.spotId = ''; render(); return; }
  const markerElement = event.target.closest('[data-marker]'); if (!markerElement || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault(); const h = stage().hotspots.find(h => h.id === markerElement.dataset.marker); const old = { x: h.x, y: h.y }; const step = event.shiftKey ? .02 : .005;
  if (event.key === 'ArrowLeft') h.x = Math.max(0, h.x - step); if (event.key === 'ArrowRight') h.x = Math.min(1, h.x + step);
  if (event.key === 'ArrowUp') h.y = Math.max(0, h.y - step); if (event.key === 'ArrowDown') h.y = Math.min(1, h.y + step);
  if (hasOverlap(stage(), h)) { h.x = old.x; h.y = old.y; return; }
  state.spotId = h.id; dirty(); renderSpotUI(); app.querySelector(`[data-marker="${CSS.escape(h.id)}"]`)?.focus();
}

async function uploadImage(file) {
  if (busy) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('กรุณาเลือกไฟล์ JPEG, PNG หรือ WebP');
  if (file.size > 30 * 1024 * 1024) throw new Error('กรุณาใช้ภาพต้นฉบับขนาดไม่เกิน 30 MB');
  const currentStage = stage();
  if (currentStage.hotspots.length && !await confirmAction('เปลี่ยนรูปภาพของด่าน', 'การเปลี่ยนภาพจะล้างจุดเดิมทั้งหมด เพื่อให้กำหนดตำแหน่งใหม่ได้ตรงกับภาพ ยืนยันการเปลี่ยนภาพหรือไม่', 'เปลี่ยนภาพ')) return;
  // A pending confirmation must never update an object removed or replaced in the meantime.
  if (!state.config.stages.includes(currentStage)) throw new Error('ด่านนี้มีการเปลี่ยนแปลงแล้ว กรุณาเลือกด่านและอัปโหลดรูปภาพอีกครั้ง');
  const unlock = lockEditor('กำลังเตรียมและอัปโหลดรูปภาพ', 'upload');
  if (!unlock) return;
  const signal = AbortSignal.timeout(30_000);
  let objectUrl;
  try {
    const image = new Image(); objectUrl = URL.createObjectURL(file); image.src = objectUrl; await awaitOperation(image.decode(), signal);
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('ไฟล์นี้ไม่ใช่รูปภาพที่อ่านได้');
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale)), height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height); context.drawImage(image, 0, 0, width, height);
    let blob = await awaitOperation(new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .86)), signal);
    if (!blob) throw new Error('เตรียมภาพไม่สำเร็จ กรุณาเลือกรูปภาพอีกครั้ง');
    if (blob.size > 3.8 * 1024 * 1024) blob = await awaitOperation(new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .68)), signal);
    if (!blob || blob.size > 4 * 1024 * 1024) throw new Error('ภาพยังมีขนาดใหญ่เกิน 4 MB กรุณาใช้รูปที่เล็กลง');
    const form = new FormData(); form.append('file', blob, 'hazard-scene.jpg');
    const result = await awaitOperation(api('/api/admin/upload', { method: 'POST', body: form, signal }), signal);
    signal.throwIfAborted();
    if (!state.config.stages.includes(currentStage)) throw new Error('ด่านนี้มีการเปลี่ยนแปลงแล้ว กรุณาเลือกด่านและอัปโหลดรูปภาพอีกครั้ง');
    currentStage.imageUrl = result.imageUrl; currentStage.imageWidth = width; currentStage.imageHeight = height; currentStage.hotspots = [];
    state.stageId = currentStage.id; state.spotId = ''; dirty(); render(); toast('อัปโหลดภาพแล้ว คลิกบนภาพเพื่อเพิ่มจุดอันตราย');
  } catch (error) {
    if (signal.aborted) throw new Error('อัปโหลดรูปภาพใช้เวลานานเกินไป รูปและจุดเดิมยังอยู่ กรุณาลองใหม่');
    throw error;
  } finally { if (objectUrl) URL.revokeObjectURL(objectUrl); unlock(); }
}

async function saveConfig() {
  if (busy || state.saving || !state.dirty) return;
  const invalid = [...app.querySelectorAll('input,textarea,select')].find(element => element.willValidate && !element.checkValidity());
  if (invalid) { invalid.reportValidity(); return; }
  for (const s of state.config.stages) {
    if (!s.imageUrl) return toast(`กรุณาเพิ่มรูปภาพในด่าน “${s.title}”`, 'error');
    if (!s.hotspots.some(h => h.type === 'correct')) return toast(`ด่าน “${s.title}” ต้องมีจุดอันตรายอย่างน้อย 1 จุด`, 'error');
    if (s.hotspots.some(h => hasOverlap(s, h))) return toast(`มีจุดซ้อนกันในด่าน “${s.title}” กรุณาขยับหรือลดรัศมี`, 'error');
  }
  const activityIdToSave = state.config.activityId;
  if (activityIdToSave !== state.savedActivityId && !await confirmAction('เปลี่ยนรอบกิจกรรม', `กำลังเปลี่ยนจาก “${state.savedActivityId}” เป็น “${activityIdToSave}” รายงานจะเปลี่ยนไปแสดงผู้เข้าร่วมของรหัสใหม่ ยืนยันหรือไม่`, 'เปลี่ยนรอบและบันทึก')) return;
  if (state.config.activityId !== activityIdToSave) return toast('รหัสกิจกรรมมีการเปลี่ยนแปลง กรุณาตรวจสอบและกดบันทึกอีกครั้ง', 'error');
  const unlock = lockEditor('กำลังบันทึกการตั้งค่ากิจกรรม', 'save');
  if (!unlock) return;
  const signal = AbortSignal.timeout(30_000);
  const configToSave = structuredClone(state.config);
  const versionToSave = state.version;
  let conflict = false;
  let saved = false;
  state.saving = true; state.error = ''; const save = app.querySelector('[data-action="save"]'); if (save) { save.disabled = true; save.innerHTML = `${icon('save')}กำลังบันทึก…`; }
  try {
    const result = await awaitOperation(api('/api/admin/config', { method: 'PUT', body: { config: configToSave, version: versionToSave }, signal }), signal);
    state.config = result.config; state.version = result.version; state.savedActivityId = result.config.activityId; state.dirty = false; toast('บันทึกการตั้งค่ากิจกรรมแล้ว');
    saved = true;
  } catch (error) {
    if (error.code === 'CONFIG_CONFLICT') {
      state.error = 'การตั้งค่าถูกแก้ไขจากหน้าต่างอื่น ข้อมูลที่คุณแก้ไขยังอยู่ในหน้านี้ กรุณาตรวจสอบก่อนโหลดเวอร์ชันล่าสุด';
      conflict = true;
    } else { state.error = signal.aborted ? 'การบันทึกใช้เวลานานเกินไป ข้อมูลที่แก้ไขยังอยู่ในหน้านี้ กรุณาลองบันทึกอีกครั้ง หากมีเวอร์ชันใหม่ ระบบจะแจ้งให้ตรวจสอบ' : errorMessage(error); toast(state.error, 'error'); }
  } finally { state.saving = false; try { render(); } finally { unlock(); } }
  if (conflict) {
    const modal = dialog({ title: 'มีการตั้งค่าเวอร์ชันใหม่', body: '<p>มีการบันทึกจากอีกหน้าต่างหนึ่ง คุณสามารถอยู่หน้านี้เพื่อจดการแก้ไขไว้ หรือโหลดเวอร์ชันล่าสุด การโหลดใหม่จะทิ้งการแก้ไขที่ยังไม่บันทึกในหน้านี้</p>', actions: '<button type="button" class="button secondary" id="conflict-stay">อยู่หน้านี้</button><button type="button" class="button" id="conflict-reload">โหลดเวอร์ชันล่าสุด</button>' });
    modal.querySelector('#conflict-stay').addEventListener('click', closeDialog);
    modal.querySelector('#conflict-reload').addEventListener('click', async () => { closeDialog(); state.dirty = false; await loadDashboard().catch(handleError); });
  }
  if (saved) refreshParticipants(false);
}

function showParticipant(id) {
  const p = state.participants.find(person => person.id === id); if (!p) return;
  const modal = dialog({ title: 'รายละเอียดผู้เข้าร่วม', body: `<div class="row spread"><div><h3>${esc(p.name)}</h3><p>${esc(p.employeeId)} · ${esc(p.department)}</p></div>${statusPill(p.status)}</div><p class="mt16">ชื่อบนจอ: ${esc(p.displayName)}<br>ลงทะเบียน: ${esc(formatDate(p.registeredAt))}</p><div class="detail-stats"><div class="detail-stat"><strong>${formatNumber(p.totalScore)}</strong><span>คะแนนสะสม</span></div><div class="detail-stat"><strong>${formatNumber(p.maxScore)}</strong><span>คะแนนเต็ม</span></div><div class="detail-stat"><strong>${p.completedStages}/${p.totalStages}</strong><span>ด่านที่จบ</span></div></div>${p.results.length ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>ด่าน</th><th>คะแนน</th><th>ค้นพบ</th><th>เวลาที่ใช้</th></tr></thead><tbody>${p.results.map(r => `<tr><td>${esc(r.title)}<div class="sub">${r.reason === 'all_found' ? 'ค้นพบครบ' : r.reason === 'time_up' ? 'หมดเวลา' : 'ส่งคำตอบ'}</div></td><td>${r.score}/${r.maxScore}</td><td>${r.foundCount}/${r.correctCount}</td><td>${formatTime(Math.ceil(r.elapsedMs / 1000))}</td></tr>`).join('')}</tbody></table></div>` : `<div class="info">${icon('info')}ยังไม่มีด่านที่เล่นจบ</div>`}`, actions: '<button type="button" class="button secondary" id="participant-close">ปิดรายละเอียด</button>' });
  const resetWrap = document.createElement('div');
  resetWrap.className = 'field mt16';
  resetWrap.innerHTML = `<label for="admin-reset-pin">${p.hasPin?'รีเซ็ต PIN (กรณีลืม)':'ตั้ง PIN สำหรับผู้สมัครเดิม'}</label><input id="admin-reset-pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="PIN 4 หลัก"><span class="field-hint">ตรวจสอบตัวตนพนักงานก่อนตั้ง PIN ใหม่ แล้วแจ้งพนักงานให้เปลี่ยน PIN หลังเข้าเล่น</span><button type="button" class="button secondary" id="admin-reset-pin-button">ตั้ง / รีเซ็ต PIN</button>`;
  const closeButton = modal.querySelector('#participant-close');
  closeButton.parentElement.parentElement.insertBefore(resetWrap, closeButton.parentElement);
  resetWrap.querySelector('#admin-reset-pin-button').addEventListener('click',async()=>{
    const input=resetWrap.querySelector('input');const pin=input.value;
    if(!/^[0-9]{4}$/.test(pin)){toast('ระบุ PIN ตัวเลข 4 หลัก','error');return;}
    if(!await confirmAction('ตั้งหรือรีเซ็ต PIN', `ยืนยันว่าตรวจสอบตัวตนพนักงาน ${p.employeeId} แล้ว และต้องการตั้ง PIN ใหม่?`, 'ยืนยัน'))return;
    try{await api('/api/admin/player-pin',{method:'POST',body:{employeeId:p.employeeId,pin}});input.value='';closeDialog();await refreshParticipants(false);toast('ตั้ง PIN แล้ว โปรดแจ้งให้พนักงานเปลี่ยน PIN หลังเข้าสู่ระบบ');}catch(e){toast(errorMessage(e),'error');}
  });
  modal.querySelector('#participant-close').addEventListener('click', closeDialog);
}

async function copyMonitorLink() {
  const url = new URL(state.monitorLink, location.origin).href;
  try { await navigator.clipboard.writeText(url); toast('คัดลอกลิงก์จอแสดงผลแล้ว'); }
  catch {
    const modal = dialog({ title: 'ลิงก์จอแสดงผล', body: `<p>${state.monitorShared ? 'คัดลอกลิงก์นี้ไปเปิดบนเครื่องที่ต้องการแสดงผล' : 'ลิงก์นี้ใช้ได้ในเบราว์เซอร์ที่เข้าสู่ระบบผู้ดูแล'}</p><div class="field mt16"><label for="monitor-copy-input">ลิงก์</label><input readonly id="monitor-copy-input" value="${esc(url)}"></div>`, actions: '<button type="button" class="button secondary" id="monitor-copy-close">ปิด</button>' });
    const input = modal.querySelector('#monitor-copy-input'); input.focus(); input.select(); modal.querySelector('#monitor-copy-close').addEventListener('click', closeDialog);
  }
}

async function exportCsv(element) {
  element.disabled = true;
  try {
    const response = await fetch('/api/admin/export', { credentials: 'same-origin' });
    if (!response.ok) { let data; try { data = await response.json(); } catch {} throw new Error(data?.error || 'ดาวน์โหลดรายงานไม่สำเร็จ'); }
    const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `GS_Hazard_Hunt_${state.savedActivityId}.csv`; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); toast('ดาวน์โหลดรายงาน CSV แล้ว');
  } finally { element.disabled = false; }
}

function handleError(error) {
  if (error.status === 401) { if (state.dirty) toast('เซสชันหมดอายุ โปรดเข้าสู่ระบบอีกครั้ง ข้อมูลที่ยังไม่บันทึกอาจสูญหายเมื่อโหลดใหม่', 'error'); else renderLogin(true, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง'); return; }
  toast(errorMessage(error), 'error');
}
