import { api, esc, icon, emptyState, formatNumber, formatDate, toast } from './ui.js';

const PAGE_SIZE = 12;
const POLL_MS = 5000;
let disposePrevious = null;

const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const displayNumber = value => formatNumber(number(value));

function statusBadge(status) {
  const labels = {
    playing: ['กำลังเล่น', 'green'],
    between: ['รอด่านถัดไป', 'orange'],
    learning: ['กำลังเรียนรู้', 'orange'],
    ready: ['พร้อมเริ่ม', 'orange'],
    completed: ['ครบทุกด่าน', 'green'],
  };
  const [label, colour] = labels[status] || ['รอเริ่ม', 'orange'];
  return `<span class="pill ${colour}">${status === 'playing' ? '<span class="live-dot" aria-hidden="true"></span>' : status === 'completed' ? icon('check') : ''}${label}</span>`;
}

function stageCell(state, stage) {
  if (!state) return `<td class="monitor-stage-cell"><span title="ไม่มีด่านนี้ในชุดที่ผู้เล่นเริ่ม" aria-label="ไม่มีด่านนี้ในชุดที่ผู้เล่นเริ่ม">—</span></td>`;
  const label = state.status === 'completed' ? 'จบด่านแล้ว' : state.status === 'playing' ? 'กำลังเล่น' : state.status === 'ready' ? 'พร้อมเริ่ม' : 'ยังไม่ถึงด่าน';
  const glyph = state.status === 'completed' ? 'check' : state.status === 'playing' ? 'play' : state.status === 'ready' ? 'target' : 'lock';
  const className = state.status === 'completed' ? 'done' : state.status === 'playing' ? 'playing' : '';
  const points = state.status === 'completed' || state.status === 'playing' ? `${displayNumber(state.score)} / ${displayNumber(state.maxScore)}` : '—';
  return `<td class="monitor-stage-cell"><span class="stage-state ${className}" title="${esc(stage.title)} · ${label} · ${esc(points)}" aria-label="${esc(stage.title)} ${label}${points !== '—' ? ` ${esc(points)} คะแนน` : ''}">${icon(glyph)}</span><div class="display-dept mono" aria-hidden="true">${points}</div></td>`;
}

function statCard(label, value, suffix, glyph, colour = '') {
  return `<div class="card stat-card ${colour}"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon(glyph)}</span></div><strong>${value}</strong><small>${suffix}</small></div>`;
}

function leaderboard(players) {
  if (!players.length) return emptyState('รอผู้ร่วมภารกิจ', 'อันดับคะแนนจะปรากฏเมื่อมีผู้ลงทะเบียน', 'trophy');
  const ranked = [...players].sort((a, b) => number(b.totalScore) - number(a.totalScore) || String(a.displayName || '').localeCompare(String(b.displayName || ''), 'th'));
  let priorScore = null;
  let rank = 0;
  return `<div class="leaderboard-list">${ranked.slice(0, 5).map((player, index) => {
    const score = number(player.totalScore);
    if (score !== priorScore) rank = index + 1;
    priorScore = score;
    const tied = ranked.filter(row => number(row.totalScore) === score).length > 1;
    return `<div class="leaderboard-row"><span class="rank ${rank === 1 ? 'gold' : ''}" aria-label="อันดับ ${rank}${tied ? ' ร่วม' : ''}" title="อันดับ ${rank}${tied ? ' ร่วม' : ''}">${rank}</span><div class="grow"><div class="rank-name">${esc(player.displayName || 'ผู้ร่วมกิจกรรม')}</div><div class="rank-dept">${esc(player.department || '—')}${tied ? ' · อันดับร่วม' : ''}</div></div><div class="text-right"><div class="rank-score">${displayNumber(player.totalScore)}</div><div class="rank-dept">/ ${displayNumber(player.maxScore)}</div></div></div>`;
  }).join('')}</div>`;
}

function stageProgress(stages) {
  if (!stages.length) return emptyState('ยังไม่มีด่าน', 'ผู้ดูแลสามารถเพิ่มด่านจากหน้าจัดการกิจกรรม', 'flag');
  return `<div class="stage-completion">${stages.map((stage, index) => {
    const completed = number(stage.completed);
    const total = number(stage.total);
    const percent = total > 0 ? Math.min(100, Math.max(0, completed / total * 100)) : 0;
    return `<div class="stage-completion-item"><div class="stage-completion-title"><div>${index + 1}. ${esc(stage.title)}</div><span>${displayNumber(completed)} / ${displayNumber(total)} คน</span></div><div class="progress-bar" role="progressbar" aria-label="ผู้เล่นที่จบด่าน ${esc(stage.title)}" aria-valuemin="0" aria-valuemax="${Math.max(1, total)}" aria-valuenow="${completed}" aria-valuetext="${displayNumber(completed)} จาก ${displayNumber(total)} คน"><div style="width:${percent}%"></div></div></div>`;
  }).join('')}</div>`;
}

export async function mountMonitor() {
  disposePrevious?.();
  const app = document.getElementById('app');
  if (!app) return;
  document.body.classList.add('monitor-body');
  document.title = 'จอสถานะกิจกรรม | GS Hazard Hunt';

  // The shared read-only token stays in the fragment/in-memory only. It is never
  // placed in an API query, browser storage, DOM text, or application logs.
  let monitorToken = new URLSearchParams(location.hash.slice(1)).get('token') || '';
  let data = null;
  let timer = null;
  let timeout = null;
  let requestController = null;
  let inFlight = false;
  let stopped = false;
  let suspended = false;
  let unauthorized = false;
  let page = 0;
  let lastSuccess = null;
  let connection = 'loading';

  app.innerHTML = `<main class="monitor-shell" id="main" tabindex="-1">
    <header class="monitor-top">
      <a class="brand" href="/" aria-label="กลับหน้ากิจกรรม"><span class="brand-mark">${icon('shield')}</span><span class="brand-copy"><span class="brand-title">GS Hazard Hunt</span><span class="brand-sub">SAFETY WORKPLACE · LIVE BOARD</span></span></a>
      <div class="row gap8 wrap">
        <a class="button secondary small" href="/admin" title="หน้าผู้ดูแล">${icon('settings')}<span>ผู้ดูแล</span></a>
        <button class="button secondary icon-button" id="monitor-refresh" type="button" aria-label="อัปเดตข้อมูลตอนนี้" title="อัปเดตข้อมูลตอนนี้">${icon('refresh')}</button>
        <button class="button secondary icon-button" id="monitor-fullscreen" type="button" aria-label="แสดงเต็มจอ" title="แสดงเต็มจอ">${icon('expand')}</button>
      </div>
    </header>
    <div class="monitor-title"><div><div class="eyebrow">LIVE ACTIVITY BOARD</div><h1>ทุกภารกิจ ทุกความก้าวหน้า</h1><p id="monitor-event-title">สถานะการค้นหาอันตรายสะสมรายด่าน</p></div><div class="text-right"><div id="monitor-connection" role="status" aria-live="polite"></div><div class="monitor-meta mt8" id="monitor-updated">กำลังโหลดข้อมูลกิจกรรม</div></div></div>
    <div id="monitor-alert" class="hidden mb16" role="alert"></div>
    <div id="monitor-content"><div class="stats-grid">${statCard('ลงทะเบียนแล้ว', '—', 'คน', 'users')}${statCard('กำลังทำภารกิจ', '—', 'คน', 'play', 'green')}${statCard('จบครบทุกด่าน', '—', 'คน', 'checkcircle', 'green')}${statCard('คะแนนเฉลี่ยทุกคน', '—', 'คะแนน', 'trophy', 'orange')}</div><section class="monitor-panel">${emptyState('กำลังเชื่อมต่อกิจกรรม', 'ข้อมูลการเข้าร่วมและความคืบหน้าจะปรากฏที่นี่', 'monitor')}</section></div>
    <footer class="monitor-bottom"><span class="row gap8">${icon('refresh')} อัปเดตทุก 5 วินาที</span><span class="row gap8">${icon('shield')} แสดงชื่อในเกม ไม่แสดงรหัสพนักงาน</span></footer>
  </main>`;

  const connectionNode = document.getElementById('monitor-connection');
  const updatedNode = document.getElementById('monitor-updated');
  const contentNode = document.getElementById('monitor-content');
  const alertNode = document.getElementById('monitor-alert');
  const refreshButton = document.getElementById('monitor-refresh');
  const fullscreenButton = document.getElementById('monitor-fullscreen');
  const skipLink = document.querySelector('.skip-link');

  function updateConnection(next) {
    connection = next;
    const states = {
      loading: ['กำลังเชื่อมต่อ', 'orange', 'refresh'],
      online: ['LIVE · เชื่อมต่อแล้ว', 'green', null],
      retrying: ['กำลังเชื่อมต่อใหม่', 'orange', 'refresh'],
      offline: ['ออฟไลน์ · ข้อมูลล่าสุด', 'orange', 'info'],
      paused: ['พักการอัปเดตชั่วคราว', 'orange', 'clock'],
      unauthorized: ['สำหรับผู้ดูแลกิจกรรม', 'orange', 'lock'],
    };
    const [text, colour, glyph] = states[next] || states.loading;
    connectionNode.innerHTML = `<span class="pill ${colour}">${glyph ? icon(glyph) : '<span class="live-dot" aria-hidden="true"></span>'}${text}</span>`;
    updatedNode.textContent = lastSuccess ? `อัปเดตล่าสุด ${new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Bangkok' }).format(new Date(lastSuccess))} น.` : next === 'unauthorized' ? 'กรุณาใช้สิทธิ์เข้าถึงจอสถานะ' : 'ยังไม่ได้รับข้อมูลกิจกรรม';
    updatedNode.title = lastSuccess ? formatDate(lastSuccess) : '';
  }

  function showAlert(message) {
    alertNode.className = message ? 'info warning mb16' : 'hidden mb16';
    alertNode.innerHTML = message ? `${icon('info')}<span>${esc(message)}</span>` : '';
  }

  function renderData() {
    if (!data) return;
    const players = Array.isArray(data.players) ? data.players : [];
    const stages = Array.isArray(data.stages) ? data.stages : [];
    const columns = stages.map(stage => ({ id: stage.id, title: stage.title }));
    const knownIds = new Set(columns.map(stage => stage.id));
    // A running player keeps the stages they started. Retain those historical
    // columns if the organiser has since edited the activity's stage list.
    for (const player of players) for (const state of player.stageStates || []) {
      if (!knownIds.has(state.stageId)) {
        columns.push({ id: state.stageId, title: `ด่านจากชุดเดิม ${columns.length + 1}` });
        knownIds.add(state.stageId);
      }
    }
    const priority = { playing: 0, learning: 1, between: 2, ready: 3, completed: 4 };
    const ordered = [...players].sort((a, b) => (priority[a.status] ?? 4) - (priority[b.status] ?? 4) || number(b.completedStages) - number(a.completedStages) || number(b.totalScore) - number(a.totalScore) || String(a.displayName || '').localeCompare(String(b.displayName || ''), 'th'));
    const pageCount = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
    page = Math.min(page, pageCount - 1);
    const visible = ordered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const stats = data.stats || {};
    document.getElementById('monitor-event-title').textContent = `${data.title || 'GS Hazard Hunt'} · สถานะการค้นหาอันตรายสะสมรายด่าน`;
    document.title = `จอสถานะกิจกรรม | ${data.title || 'GS Hazard Hunt'}`;
    const table = players.length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="ตารางความคืบหน้าผู้ร่วมกิจกรรม เลื่อนด้านข้างเพื่อดูทุกด่าน"><table class="monitor-table"><thead><tr><th scope="col">ผู้ร่วมภารกิจ</th>${columns.map((stage, index) => `<th scope="col" class="monitor-stage-cell"><div class="mono">STAGE ${String(index + 1).padStart(2, '0')}</div><div>${esc(stage.title)}</div></th>`).join('')}<th scope="col">คะแนนสะสม</th><th scope="col">สถานะ</th></tr></thead><tbody>${visible.map(player => `<tr${player.status === 'playing' ? ' style="background:#1b3152"' : ''}><td><div class="display-name">${esc(player.displayName || 'ผู้ร่วมกิจกรรม')}</div><div class="display-dept">${esc(player.department || '—')}</div></td>${columns.map(stage => stageCell((player.stageStates || []).find(item => item.stageId === stage.id), stage)).join('')}<td><div class="points">${displayNumber(player.totalScore)}<span class="display-dept"> / ${displayNumber(player.maxScore)}</span></div><div class="display-dept">จบ ${displayNumber(player.completedStages)} / ${displayNumber(player.totalStages)} ด่าน</div></td><td>${statusBadge(player.status)}</td></tr>`).join('')}</tbody></table></div>${pageCount > 1 ? `<div class="monitor-panel-heading"><span>หน้า ${page + 1} / ${pageCount} · ${displayNumber(players.length)} คน</span><div class="row gap8"><button class="button secondary small" type="button" data-monitor-page="previous" ${page === 0 ? 'disabled' : ''}>ก่อนหน้า</button><button class="button secondary small" type="button" data-monitor-page="next" ${page >= pageCount - 1 ? 'disabled' : ''}>ถัดไป</button></div></div>` : ''}` : emptyState('รอผู้เล่นคนแรกของกิจกรรม', 'เมื่อมีผู้ลงทะเบียน จอนี้จะแสดงคะแนนและความก้าวหน้าในแต่ละด่านโดยอัตโนมัติ', 'users');
    contentNode.innerHTML = `<div class="stats-grid">${statCard('ลงทะเบียนแล้ว', displayNumber(stats.registered), 'คน', 'users')}${statCard('กำลังทำภารกิจ', displayNumber(stats.active), 'คน', 'play', 'green')}${statCard('จบครบทุกด่าน', displayNumber(stats.completed), 'คน', 'checkcircle', 'green')}${statCard('คะแนนเฉลี่ยทุกคน', displayNumber(stats.averageScore), 'คะแนน', 'trophy', 'orange')}</div><div class="monitor-content"><section class="monitor-panel" aria-labelledby="monitor-progress-title"><div class="monitor-panel-heading"><h2 id="monitor-progress-title">ความก้าวหน้ารายด่าน</h2><span>${displayNumber(players.length)} ผู้ร่วมภารกิจ</span></div>${table}<div class="monitor-panel-heading"><span class="row wrap gap8"><span class="stage-state done">${icon('check')}</span> จบด่าน <span class="stage-state playing">${icon('play')}</span> กำลังเล่น <span class="stage-state">${icon('lock')}</span> ยังไม่ถึงด่าน</span></div></section><aside class="monitor-secondary"><section class="monitor-panel"><div class="monitor-panel-heading"><h2>คะแนนสะสมสูงสุด</h2><span>${icon('trophy')}</span></div>${leaderboard(players)}${players.length ? '<div class="monitor-panel-heading"><span>แสดง 5 รายชื่อ · คะแนนเท่ากันเป็นอันดับร่วม</span></div>' : ''}</section><section class="monitor-panel mt24"><div class="monitor-panel-heading"><h2>ผู้เล่นที่จบแต่ละด่าน</h2><span>${icon('flag')}</span></div>${stageProgress(stages)}</section></aside></div>`;
  }

  function renderUnauthorized() {
    contentNode.innerHTML = `<section class="monitor-login"><div class="login-symbol">${icon('lock')}</div><div class="eyebrow">ACTIVITY MONITOR</div><h1>เปิดจอด้วยสิทธิ์ผู้ดูแล</h1><p>เข้าสู่ระบบผู้ดูแลในเบราว์เซอร์นี้ แล้วกลับมาอัปเดตจอสถานะ หรือเปิดลิงก์จอสถานะที่ผู้ดูแลจัดให้สำหรับอีกเครื่อง</p><div class="row wrap mt24"><a class="button" href="/admin">${icon('lock')} เข้าสู่ระบบผู้ดูแล</a><button class="button secondary" type="button" data-monitor-retry>${icon('refresh')} ลองอีกครั้ง</button></div><div class="info">${icon('monitor')}<span>จอนี้แสดงเฉพาะความคืบหน้าและชื่อในเกม การแก้ไขภาพ จุดอันตราย และคะแนนทำได้จากหน้าผู้ดูแล</span></div></section>`;
  }

  function schedule() {
    clearTimeout(timer);
    if (!stopped && !suspended && !document.hidden && !unauthorized && navigator.onLine !== false) timer = setTimeout(() => refresh(), POLL_MS);
  }

  async function refresh(manual = false) {
    if (stopped || suspended || inFlight) return;
    if (document.hidden && !manual) return;
    if (navigator.onLine === false) {
      updateConnection('offline');
      showAlert('อุปกรณ์นี้ออฟไลน์ ข้อมูลบนจอเป็นข้อมูลที่ได้รับล่าสุด ระบบจะอัปเดตอีกครั้งเมื่อเชื่อมต่ออินเทอร์เน็ต');
      return;
    }
    clearTimeout(timer);
    inFlight = true;
    refreshButton.disabled = true;
    refreshButton.setAttribute('aria-busy', 'true');
    requestController = new AbortController();
    timeout = setTimeout(() => requestController?.abort(), 12000);
    try {
      const result = await api('/api/monitor', {
        headers: monitorToken ? { 'X-Monitor-Token': monitorToken } : {},
        signal: requestController.signal,
      });
      if (stopped) return;
      data = result;
      lastSuccess = Number.isFinite(Number(result.serverNow)) ? Number(result.serverNow) : Date.now();
      unauthorized = false;
      showAlert('');
      renderData();
      updateConnection(document.hidden ? 'paused' : 'online');
    } catch (error) {
      if (stopped) return;
      if (error.status === 401 || error.status === 403) {
        unauthorized = true;
        data = null;
        lastSuccess = null;
        showAlert('');
        renderUnauthorized();
        updateConnection('unauthorized');
      } else {
        updateConnection(navigator.onLine === false ? 'offline' : 'retrying');
        showAlert(data ? 'การเชื่อมต่อขัดข้อง กำลังลองใหม่ ข้อมูลบนจอยังคงเป็นข้อมูลที่ได้รับล่าสุด' : 'ยังเชื่อมต่อกิจกรรมไม่ได้ ระบบกำลังลองใหม่ คุณสามารถกดปุ่มอัปเดตเพื่อลองอีกครั้ง');
        if (!data) contentNode.innerHTML = `<section class="monitor-panel">${emptyState('กำลังเชื่อมต่อกิจกรรมใหม่', 'ยังไม่มีข้อมูลที่ยืนยันจากระบบ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต', 'refresh')}<div class="text-center mb16"><button class="button" type="button" data-monitor-retry>${icon('refresh')} ลองอีกครั้ง</button></div></section>`;
      }
    } finally {
      clearTimeout(timeout);
      inFlight = false;
      requestController = null;
      refreshButton.disabled = false;
      refreshButton.removeAttribute('aria-busy');
      schedule();
    }
  }

  function handleContentClick(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.hasAttribute('data-monitor-retry')) refresh(true);
    const direction = button.dataset.monitorPage;
    if (direction) {
      page = Math.max(0, page + (direction === 'next' ? 1 : -1));
      renderData();
    }
  }

  function handleVisibility() {
    clearTimeout(timer);
    if (document.hidden) {
      if (data) updateConnection('paused');
    } else {
      refresh();
    }
  }

  function handleOnline() { refresh(); }
  function handleOffline() {
    clearTimeout(timer);
    updateConnection('offline');
    showAlert('อุปกรณ์นี้ออฟไลน์ ข้อมูลบนจอเป็นข้อมูลที่ได้รับล่าสุด ระบบจะอัปเดตอีกครั้งเมื่อเชื่อมต่ออินเทอร์เน็ต');
  }
  function handleHashChange() {
    const params = new URLSearchParams(location.hash.slice(1));
    if (!params.has('token')) return;
    monitorToken = params.get('token') || '';
    unauthorized = false;
    refresh(true);
  }
  function handleSkipLink(event) {
    // Keep the shared token fragment intact while honoring keyboard navigation.
    event.preventDefault();
    const main = document.getElementById('main');
    main?.focus({ preventScroll: true });
    main?.scrollIntoView();
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else toast('เบราว์เซอร์นี้ไม่รองรับการแสดงเต็มจอ');
    } catch {
      toast('ยังเปิดเต็มจอไม่ได้ กรุณาลองอีกครั้ง', 'error');
    }
  }
  function syncFullscreenLabel() {
    const label = document.fullscreenElement ? 'ออกจากเต็มจอ' : 'แสดงเต็มจอ';
    fullscreenButton.setAttribute('aria-label', label);
    fullscreenButton.title = label;
  }
  function handlePageHide(event) {
    if (!event.persisted) return cleanup();
    suspended = true;
    clearTimeout(timer);
    requestController?.abort();
  }
  function handlePageShow(event) {
    if (!event.persisted) return;
    suspended = false;
    refresh();
  }
  const manualRefresh = () => refresh(true);
  function cleanup() {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(timeout);
    requestController?.abort();
    document.removeEventListener('visibilitychange', handleVisibility);
    document.removeEventListener('fullscreenchange', syncFullscreenLabel);
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('hashchange', handleHashChange);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('pageshow', handlePageShow);
    contentNode.removeEventListener('click', handleContentClick);
    refreshButton.removeEventListener('click', manualRefresh);
    fullscreenButton.removeEventListener('click', toggleFullscreen);
    skipLink?.removeEventListener('click', handleSkipLink);
    document.body.classList.remove('monitor-body');
    if (disposePrevious === cleanup) disposePrevious = null;
  }

  disposePrevious = cleanup;
  refreshButton.addEventListener('click', manualRefresh);
  fullscreenButton.addEventListener('click', toggleFullscreen);
  skipLink?.addEventListener('click', handleSkipLink);
  contentNode.addEventListener('click', handleContentClick);
  document.addEventListener('visibilitychange', handleVisibility);
  document.addEventListener('fullscreenchange', syncFullscreenLabel);
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  window.addEventListener('hashchange', handleHashChange);
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('pageshow', handlePageShow);
  updateConnection('loading');
  await refresh();
  return cleanup;
}
