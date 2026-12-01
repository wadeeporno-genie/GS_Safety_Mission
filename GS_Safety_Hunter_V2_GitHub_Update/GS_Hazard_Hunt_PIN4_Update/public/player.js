import {api,esc,icon,toast,header,footer,emptyState,formatNumber,formatTime,formatDate,dialog,closeDialog,confirmAction,errorMessage,buttonBusy} from './ui.js';

const app=document.getElementById('app');
let config,state=null,registrationTab='new',lastFeedback=null,zoom=1,clickBusy=false,refreshBusy=false,expiryBusy=false,serverAtSync=0,perfAtSync=0;
let pointerStart=null,keyPosition={x:.5,y:.5},registrationError='';
const departments=['CASTING','PART CASTING','PASTING','LEAD POWDER','PLATE FINISHING','EXPANSION','LEAD SHEET','ASSEMBLY','ACID CIRCULATION','FORMATION','CHARGE','PD SUPPORT','PC&PCR','IC','FG','TD','Maintenance','QA','SD','AF','IT','HR&AD','SHE','GS Sale','Executive Secretary'];
const stageOf=()=>state?.stages?.[state.currentStageIndex];
const totalMax=()=>config.stages.reduce((s,v)=>s+v.maxPoints,0);
const totalTargets=()=>config.stages.reduce((s,v)=>s+v.correctCount,0);
const clockNow=()=>serverAtSync+(performance.now()-perfAtSync);

export async function mountPlayer(){
 document.body.classList.remove('monitor-body');
 const results=await Promise.allSettled([api('/api/config'),api('/api/player/state')]);
 if(results[0].status==='rejected')throw results[0].reason;
 config=results[0].value.config;
 document.title=`${config.title} · ภารกิจค้นหาอันตราย`;
 if(results[1].status==='fulfilled')setState(results[1].value.state,false);
 else if(results[1].reason.status!==401)throw results[1].reason;
 render();
 app.addEventListener('click',onClick);app.addEventListener('submit',onSubmit);app.addEventListener('keydown',onKey);
 app.addEventListener('pointerdown',event=>{const wrap=event.target.closest('#game-image');if(!wrap||clickBusy)return;pointerStart={id:event.pointerId,x:event.clientX,y:event.clientY};});
 app.addEventListener('pointerup',event=>{const wrap=event.target.closest('#game-image');const p=pointerStart;pointerStart=null;if(!wrap||!p||p.id!==event.pointerId||Math.hypot(event.clientX-p.x,event.clientY-p.y)>8)return;const r=wrap.getBoundingClientRect();sendClick((event.clientX-r.left)/r.width,(event.clientY-r.top)/r.height);});
 app.addEventListener('pointercancel',()=>{pointerStart=null;});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)refreshState();});
 document.addEventListener('fullscreenchange',fitFullscreenBoard);
 window.addEventListener('resize',fitFullscreenBoard);
 window.addEventListener('online',()=>{if(state)refreshState();});
 setInterval(tick,200);
 setInterval(()=>{if(state?.status==='playing'&&!document.hidden&&!clickBusy)refreshState(false);},10000);
}

function setState(next,update=true){
 const sameGame=state?.status==='playing'&&next.status==='playing'&&state.active.stageId===next.active.stageId;
 state=next;serverAtSync=next.serverNow;perfAtSync=performance.now();
 if(update){if(sameGame&&document.getElementById('game-image'))updateGame();else{zoom=1;lastFeedback=null;render();window.scrollTo({top:0,behavior:'instant'});}}
}
function render(){
 const content=!state?landing():state.status==='playing'?game():state.status==='ready'?ready():state.status==='learning'?learningView():resultsView();
 app.innerHTML=`${header('player')}<main class="shell" id="main">${content}</main>${footer()}`;
 if(state?.status==='playing'){updateGame();const img=document.querySelector('#game-image img');img.addEventListener('error',()=>{toast('โหลดภาพไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต เวลาในด่านยังเดินอยู่','error');},{once:true});}
}
function miniStage(stage,index){return `<article class="card stage-card"><img class="stage-thumbnail" src="${esc(stage.imageUrl)}" alt="ภาพด่าน ${esc(stage.title)}" loading="lazy"><div><div class="stage-num">MISSION ${String(index+1).padStart(2,'0')}</div><h3>${esc(stage.title)}</h3><div class="stage-mini-meta"><span>${icon('target')}${stage.correctCount} จุด</span><span>${icon('clock')}${formatTime(stage.timeLimit)}</span><span>${icon('trophy')}${stage.maxPoints} แต้ม</span></div></div></article>`;}
function landing(){
 const first=config.stages[0];
 return `<section class="intro"><div><div class="eyebrow">${esc(config.title)} · SAFETY WORKPLACE CHALLENGE</div><h1>มองให้รอบ <span>ค้นหาให้เจอ.</span></h1><p class="subtitle">ฝึกสายตาค้นหาอันตรายรอบตัว พร้อมสะสมคะแนนไปทีละด่าน</p></div><div class="intro-metrics"><div class="intro-metric"><strong>${config.stages.length}</strong><span>ด่านท้าทาย</span></div><div class="intro-metric"><strong>${totalTargets()}</strong><span>จุดอันตราย</span></div><div class="intro-metric"><strong>${formatNumber(totalMax())}</strong><span>คะแนนเต็ม</span></div></div></section>
 <section class="landing-grid"><article class="card mission-preview"><div class="preview-heading"><div class="row spread"><span class="eyebrow">YOUR SAFETY MISSION</span><span class="pill ${config.registrationOpen?'green':'orange'}">${config.registrationOpen?'<span class="live-dot"></span> เปิดรับผู้เข้าร่วม':'ปิดรับผู้เข้าร่วมใหม่'}</span></div><h2>${esc(config.subtitle||'ภารกิจค้นหาอันตราย')}</h2><p>อันตรายซ่อนอยู่ตรงไหน… คุณเห็นครบหรือยัง?</p></div><div class="preview-visual"><img src="${esc(first.imageUrl)}" alt="ตัวอย่างภาพสถานการณ์ในพื้นที่ ${esc(first.title)}"><span class="image-tag">MISSION 01 · ${esc(first.title)}</span></div><div class="preview-bottom"><div class="row"><span class="preview-medal">${icon('shield')}</span><span>ทุกจุดที่มองเห็น คือโอกาสป้องกันอุบัติเหตุ</span></div><span>GS SAFETY</span></div></article>
 <section class="card register-card" aria-labelledby="register-title"><div class="register-title"><h2 id="register-title">${registrationTab==='new'?'พร้อมรับภารกิจ?':'กลับมาเล่นต่อ'}</h2><p>${registrationTab==='new'?'ลงทะเบียนก่อนเริ่ม แล้วไปค้นหาอันตรายกัน':'คะแนนและความคืบหน้าของคุณยังอยู่'}</p></div><div class="register-switch" role="tablist" aria-label="เลือกการเข้าร่วม"><button type="button" role="tab" aria-selected="${registrationTab==='new'}" class="${registrationTab==='new'?'active':''}" data-action="register-tab" data-tab="new">เข้าร่วมครั้งแรก</button><button type="button" role="tab" aria-selected="${registrationTab==='resume'}" class="${registrationTab==='resume'?'active':''}" data-action="register-tab" data-tab="resume">กลับเข้าเล่น</button></div>
 ${registrationTab==='new'?`<form id="register-form" class="form-stack"><div class="field-grid"><div class="field"><label for="employee-id">รหัสพนักงาน <span class="required">*</span></label><input id="employee-id" name="employeeId" autocomplete="username" placeholder="เช่น GS00123" required maxlength="40"></div><div class="field"><label for="department">แผนก <span class="required">*</span></label><input id="department" name="department" list="departments" placeholder="เลือกหรือพิมพ์แผนก" required maxlength="120"><datalist id="departments">${departments.map(d=>`<option value="${esc(d)}"></option>`).join('')}</datalist></div></div><div class="field"><label for="full-name">ชื่อ–นามสกุล <span class="required">*</span></label><input id="full-name" name="name" autocomplete="name" placeholder="กรอกชื่อและนามสกุล" required maxlength="160"></div><div class="field"><label for="signup-pin">ตั้ง PIN 4 หลัก <span class="required">*</span></label><input id="signup-pin" name="pin" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{4}" minlength="4" maxlength="4" required placeholder="••••"><span class="field-hint">ใช้กลับเข้าเล่นร่วมกับรหัสพนักงาน หลีกเลี่ยง 1234 และเลขซ้ำทั้งหมด</span></div><div class="field"><label for="signup-pin-confirm">ยืนยัน PIN 4 หลัก <span class="required">*</span></label><input id="signup-pin-confirm" name="confirmPin" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{4}" minlength="4" maxlength="4" required placeholder="••••"></div><div class="field"><label for="display-name">ชื่อที่แสดงบนจอกิจกรรม <span class="muted">(ไม่บังคับ)</span></label><input id="display-name" name="displayName" placeholder="ชื่อเล่นหรือชื่อในเกม" maxlength="40"><span class="field-hint">เว้นว่าง ระบบจะตั้งชื่อผู้เล่นให้โดยอัตโนมัติ</span></div><label class="check-label"><input type="checkbox" name="acknowledge" required><span>รับทราบว่าระบบบันทึกข้อมูลการเข้าร่วมและคะแนนสำหรับกิจกรรมความปลอดภัย ผู้ดูแลสามารถดูและส่งออกข้อมูลได้</span></label><div id="register-error" ${registrationError?'':'hidden'} class="error-message">${esc(registrationError)}</div><button class="button large full" type="submit" ${config.registrationOpen?'':'disabled'}>${icon('play')}ลงทะเบียนรับภารกิจ</button><div class="text-center muted" style="font-size:11px">ลงทะเบียนได้ 1 ครั้งต่อรหัสพนักงานในกิจกรรมนี้</div></form>`:
 `<form id="resume-form" class="form-stack"><div class="field"><label for="resume-id">รหัสพนักงาน</label><input id="resume-id" name="employeeId" autocomplete="username" placeholder="รหัสที่ใช้ลงทะเบียน" required maxlength="40"></div><div class="field"><label for="resume-pin">PIN 4 หลัก</label><input id="resume-pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" pattern="[0-9]{4}" minlength="4" maxlength="4" required placeholder="••••"></div><div class="info">${icon('info')}<span>ใช้รหัสพนักงานและ PIN ที่ตั้งไว้ครั้งแรกเพื่อกลับเข้าเล่น คะแนนและเวลาเดิมยังอยู่ หากลืม PIN ให้ติดต่อผู้ดูแลกิจกรรม</span></div><div id="register-error" ${registrationError?'':'hidden'} class="error-message">${esc(registrationError)}</div><button class="button large full" type="submit">${icon('play')}กลับเข้าเล่น</button></form>`}</section></section>
 <section class="stage-section"><div class="row spread wrap"><div><h2 class="section-title">เส้นทางภารกิจของคุณ</h2><p class="section-note">สังเกต คลิกจุดอันตราย และเก็บคะแนนให้ครบทุกด่าน</p></div><span class="pill gray">${config.stages.length} ด่าน · ${formatTime(config.stages.reduce((s,v)=>s+v.timeLimit,0))} นาทีรวม</span></div><div class="stage-cards">${config.stages.map(miniStage).join('')}</div></section>
 <section class="howto" id="how-to"><div class="howto-title"><h3>เล่นอย่างไร?</h3><p class="section-note">เริ่มง่าย ๆ ใน 3 ขั้นตอน</p></div><div class="how-step"><div class="how-icon">${icon('users')}</div><h4>ลงทะเบียนรับภารกิจ</h4><p>กรอกรหัสพนักงานและตั้ง PIN 4 หลัก เพื่อใช้กลับมาเล่นต่อ</p></div><div class="how-step"><div class="how-icon">${icon('target')}</div><h4>คลิกจุดอันตรายในภาพ</h4><p>จุดถูกได้คะแนน จุดผิดหักคะแนน พื้นที่อื่นหัก ${config.missPenalty} คะแนน</p></div><div class="how-step"><div class="how-icon">${icon('flag')}</div><h4>สะสมคะแนนทีละด่าน</h4><p>ค้นหาครบหรือหมดเวลา ดูเฉลยแล้วไปต่อ</p></div></section>`;
}
function playerTop(title,eyebrow='YOUR SAFETY JOURNEY'){
 return `<div class="player-top"><div><div class="eyebrow">${eyebrow}</div><h1>${esc(title)}</h1></div><div class="player-meta"><span class="avatar">${esc((state.player.displayName||state.player.name).slice(0,1))}</span><div><strong>${esc(state.player.displayName)}</strong><div class="muted">${esc(state.player.department)}</div><button type="button" class="text-button" style="font-size:11px" data-action="change-pin">เปลี่ยน PIN</button> <button type="button" class="text-button" style="font-size:11px" data-action="logout-player">ออกจากระบบ</button></div></div></div>`;
}
function journey(){return `<nav class="journey" aria-label="ความคืบหน้าของคุณ">${state.stages.map((s,i)=>{const done=i<state.currentStageIndex;const current=i===state.currentStageIndex;return `<div class="journey-step ${done?'done':current?'current':''}"><span class="journey-badge">${done?icon('check',15):String(i+1).padStart(2,'0')}</span><span class="journey-label"><strong>${esc(s.title)}</strong>${done?`${state.results[i]?.score||0} / ${s.maxPoints} คะแนน`:current?'ภารกิจปัจจุบัน':'ยังไม่เริ่ม'}</span>${i<state.stages.length-1?'<span class="journey-line"></span>':''}</div>`;}).join('')}</nav>`;}
function missionMap(){
 const done=state.results.length-(state.status==='learning'?1:0), total=state.stages.length;
 const pct=Math.round(100*done/total);
 const score=state.trainingScore||0;
 return `<section class="mission-road card"><div class="row spread wrap"><div><div class="eyebrow">GS SAFETY HUNTER · MISSION MAP</div><h2>แผนที่ภารกิจนักล่าอันตราย</h2><p class="section-note">ค้นหา → วิเคราะห์ความเสี่ยง → เลือกการป้องกัน</p></div><div class="badge-big">🏅 ${esc(state.badge||'Safety Rookie')}</div></div><div class="road-track"><div style="width:${pct}%"></div></div><div class="row spread"><span class="muted">${done} / ${total} ด่าน</span><strong>ทักษะความปลอดภัย ${score} / ${state.trainingMax||0}</strong></div><div class="mission-tiles">${state.stages.map((stage,i)=>{const r=state.results[i];const started=i===state.currentStageIndex;const locked=i>state.currentStageIndex;const completed=Boolean(r)&&state.status!=='learning' || (Boolean(r)&&i < (state.learningStageIndex??state.currentStageIndex)); const learn=i===state.learningStageIndex;return `<article class="mission-tile ${completed?'done':started||learn?'current':'locked'}"><div class="mission-tile-number">${completed?'✓':locked?'🔒':String(i+1).padStart(2,'0')}</div><div><strong>${esc(stage.title)}</strong><small>${completed?'เรียนรู้ครบ':learn?'กำลังวิเคราะห์ความเสี่ยง':started?'ด่านปัจจุบัน':'ยังไม่ปลดล็อก'}</small></div><span>${r?`${r.score} จุด`:stage.correctCount+' จุด'}</span></article>`}).join('')}</div></section>`;
}
function learningView(){
 const index=state.learningStageIndex, stage=state.stages[index], result=state.results[index], lesson=stage.learning;
 const kind=result.assessment?.risk?'decision':'risk'; const question=lesson[kind], answered=result.assessment?.risk;
 return `${playerTop('เรียนรู้หลังค้นพบอันตราย','SAFETY LEARNING')}${missionMap()}<section class="learning-hero card card-pad"><div class="eyebrow">${kind==='risk'?'STEP 02 · WHAT’S THE RISK?':'STEP 03 · SAFETY DECISION'}</div><h2>${kind==='risk'?'อันตรายนี้ส่งผลอย่างไร?':'คุณจะป้องกันอย่างไร?'}</h2><p class="section-note">${esc(stage.title)} · ตอบได้เพียงครั้งเดียวต่อคำถาม ระบบจะเฉลยและบันทึกอัตโนมัติ</p>${answered?`<div class="learn-feedback mt16 ${answered.correct?'good':'review'}"><strong>${answered.correct?'✓ ตอบถูกต้อง': 'บทเรียนที่ควรทบทวน'} · ${answered.points} / 30 คะแนน</strong><p>${esc(answered.explanation)}</p></div>`:''}<div class="learning-card"><span class="pill">${esc(lesson.category)}</span><h3>${esc(question.question)}</h3><div class="choice-list">${question.options.map((choice,i)=>`<button class="choice" type="button" data-action="answer-learning" data-kind="${kind}" data-choice="${i}"><span>${'ABC'[i]}</span>${esc(choice)}</button>`).join('')}</div></div></section>`;
}
function resumeBanner(){return '';}
function ready(){
 const s=stageOf();return `${playerTop('ภารกิจของคุณเริ่มที่นี่')}${resumeBanner()}${missionMap()}<div class="ready-grid"><div class="card ready-scene"><img src="${esc(s.imageUrl)}" alt="ภาพด่าน ${esc(s.title)}"><div class="ready-caption"><div><span class="eyebrow">MISSION ${String(state.currentStageIndex+1).padStart(2,'0')}</span><h2>${esc(s.title)}</h2></div><span class="pill">พร้อมเริ่ม</span></div></div><div class="card mission-detail"><span class="pill green" style="align-self:flex-start">${icon('shield',14)}ค้นหาให้ครบทุกจุด</span><h2>สายตาพร้อมหรือยัง?</h2><p>${esc(s.description)}</p><div class="detail-stats"><div class="detail-stat"><strong>${s.correctCount}</strong><span>จุดอันตราย</span></div><div class="detail-stat"><strong>${formatTime(s.timeLimit)}</strong><span>เวลาต่อด่าน</span></div><div class="detail-stat"><strong>${s.maxPoints}</strong><span>คะแนนเต็ม</span></div></div><div class="info">${icon('clock')}<span>เวลาเริ่มเมื่อกดปุ่มด้านล่างและเดินต่อแม้ออกจากหน้าเกม คะแนนและการค้นหาจะบันทึกอัตโนมัติ</span></div><button class="button large full mt24" data-action="start-stage">${icon('play')}เริ่มด่านที่ ${state.currentStageIndex+1}</button></div></div>`;
}
function foundList(){
 if(!state.active)return '';
 const found=state.active.clicks.filter(c=>c.kind==='correct');
 return found.map(c=>`<div class="found-item">${icon('checkcircle')}<span>${esc(c.label)}</span><strong>+${c.delta}</strong></div>`).join('')+Array.from({length:Math.max(0,state.active.correctCount-found.length)},()=>'<div class="waiting-target"><span class="target-dot"></span>ยังไม่พบจุดอันตราย</div>').join('');
}
function game(){
 const s=stageOf();return `${playerTop('ค้นหาอันตรายในภาพ','MISSION IN PROGRESS')}${journey()}<div class="game-grid"><section class="game-main"><div class="card board-card" id="board-card"><div class="board-toolbar"><div><div class="board-title">${esc(s.title)}</div><div class="board-subtitle">แตะหรือคลิกบริเวณที่คิดว่าเป็นอันตราย</div></div><div class="board-tools"><button class="button" data-action="zoom-out" aria-label="ย่อภาพ" title="ย่อภาพ">${icon('minus')}</button><span class="zoom-label" id="zoom-value">100%</span><button class="button" data-action="zoom-in" aria-label="ขยายภาพ" title="ขยายภาพ">${icon('plus')}</button><button class="button" data-action="fullscreen-game" aria-label="เต็มหน้าจอ" title="เต็มหน้าจอ">${icon('expand')}</button></div></div><div class="board-viewport" id="board-viewport"><div class="game-image-wrap" id="game-image" role="button" tabindex="0" aria-label="ภาพค้นหาอันตราย ${esc(s.title)} ใช้ปุ่มทิศทางเลื่อนเป้าและ Enter เพื่อเลือก"><img src="${esc(s.imageUrl)}" alt="สถานการณ์ใน${esc(s.title)} ค้นหาอันตราย ${s.correctCount} จุด" draggable="false"><div id="hit-markers"></div><span class="key-cursor" id="key-cursor"></span></div></div><div class="board-foot"><div class="legend"><span class="legend-item"><span class="legend-dot"></span>จุดอันตรายที่พบ</span><span class="legend-item"><span class="legend-dot red"></span>จุดที่ตอบผิด</span></div><span>ขยายภาพเพื่อดูรายละเอียดได้</span></div></div><div id="game-feedback" class="feedback neutral" role="status">${icon('eye')}<span>สังเกตภาพให้รอบคอบ แล้วเลือกจุดอันตรายที่พบ</span></div><p class="play-tip">${icon('info')}คะแนนต่อจุดอาจไม่เท่ากัน จุดเดิมนับเพียงครั้งเดียว คะแนนแต่ละด่านต่ำสุด 0</p></section><aside class="game-sidebar"><div class="card score-panel"><div><div class="time-label">${icon('clock')}เวลาคงเหลือ</div><div class="timer" id="timer">${formatTime(s.timeLimit)}<span>นาที</span></div><div class="time-bar" id="time-bar"><div id="time-fill"></div></div></div><div class="score-summary"><div><label>คะแนนด่านนี้</label><strong id="stage-score">0 <small>/ ${s.maxPoints}</small></strong></div><div><label>ค้นพบแล้ว</label><strong id="found-count">0 <small>/ ${s.correctCount}</small></strong></div></div><h3 class="found-heading">จุดอันตรายที่พบ</h3><div class="found-list" id="found-list">${foundList()}</div></div><button class="button secondary full mt16" data-action="finish-stage">${icon('flag')}ส่งคำตอบด่านนี้</button><p class="play-tip">${icon('shield')}คะแนนสะสมทั้งหมด <strong id="total-score">${state.totalScore}</strong> แต้ม</p></aside></div>`;
}
function updateGame(){
 if(!state?.active)return;
 const s=stageOf();const markers=document.getElementById('hit-markers');if(!markers)return;
 let count=0;
 markers.innerHTML=state.active.clicks.map(c=>{if(c.kind==='correct')count++;return `<span class="hit-marker ${esc(c.kind)}" style="left:${c.x*100}%;top:${c.y*100}%" title="${esc(c.label)}">${c.kind==='correct'?count:icon('x',14)}</span>`;}).join('');
 document.getElementById('stage-score').innerHTML=`${state.active.score} <small>/ ${s.maxPoints}</small>`;
 document.getElementById('found-count').innerHTML=`${state.active.foundCount} <small>/ ${s.correctCount}</small>`;
 document.getElementById('found-list').innerHTML=foundList();
 const total=document.getElementById('total-score');if(total)total.textContent=state.totalScore;
 if(lastFeedback){const f=lastFeedback;const el=document.getElementById('game-feedback');el.className=`feedback ${f.kind}`;el.innerHTML=`${icon(f.kind==='correct'?'checkcircle':f.kind==='duplicate'?'info':'x')}<div><strong>${esc(f.label)} ${f.delta>0?`+${f.delta} คะแนน`:f.delta<0?`${f.delta} คะแนน`:''}</strong>${f.explanation?`<p>${esc(f.explanation)}</p>`:''}</div>`;}
 tick();
}
function tick(){
 if(state?.status!=='playing'||!state.active)return;
 const seconds=Math.max(0,(state.active.deadline-clockNow())/1000);const el=document.getElementById('timer');
 if(el){el.innerHTML=`${formatTime(seconds)}<span>นาที</span>`;el.classList.toggle('urgent',seconds<=15);document.getElementById('time-bar')?.classList.toggle('urgent',seconds<=15);const fill=document.getElementById('time-fill');if(fill)fill.style.width=`${Math.min(100,seconds/stageOf().timeLimit*100)}%`;}
 if(seconds<=0&&!expiryBusy&&!clickBusy){expiryBusy=true;api('/api/player/finish',{method:'POST',body:{stageId:state.active.stageId}}).then(r=>{setState(r.state);toast('หมดเวลาในด่านนี้แล้ว บันทึกคะแนนเรียบร้อย');}).catch(e=>{const feedback=document.getElementById('game-feedback');if(feedback){feedback.className='feedback miss';feedback.innerHTML=`${icon('info')}<span>หมดเวลาแล้ว กำลังรอเชื่อมต่อเพื่อยืนยันผล คะแนนที่บันทึกสำเร็จยังอยู่</span>`;}setTimeout(()=>{expiryBusy=false;},5000);}).finally(()=>{if(state.status!=='playing')expiryBusy=false;});}
}
async function sendClick(x,y){
 if(clickBusy||state?.status!=='playing'||clockNow()>=state.active.deadline)return;
 if(x<0||x>1||y<0||y>1)return;
 clickBusy=true;const req={x,y,requestId:crypto.randomUUID(),stageId:state.active.stageId};
 document.getElementById('game-image')?.setAttribute('aria-busy','true');
 try{const result=await api('/api/player/click',{method:'POST',body:req});lastFeedback=result.feedback;const wasPlaying=result.state.status==='playing';setState(result.state);if(!wasPlaying){toast(result.feedback.kind==='correct'?'ค้นหาครบแล้ว! ต่อด้วยบทเรียนความปลอดภัย':'บันทึกผลด่านเรียบร้อย');}}
 catch(e){toast(errorMessage(e),'error');if(e.status===401||e.code==='STAGE_MISMATCH')await refreshState();}
 finally{clickBusy=false;document.getElementById('game-image')?.removeAttribute('aria-busy');}
}
function learningSummary(result){
 if(!result.assessment)return '';
 const lesson=state.stages.find(s=>s.id===result.stageId)?.learning;
 const score=result.assessment.risk&&result.assessment.decision?(Math.round(40*Math.min(1,result.score/Math.max(1,result.maxScore)))+(result.assessment.risk.correct?30:0)+(result.assessment.decision.correct?30:0)):null;
 return `<section class="card card-pad mt24"><div class="row spread wrap"><div><div class="eyebrow">SAFETY LEARNING RESULT</div><h2>สรุปการเรียนรู้: ${esc(result.title)}</h2></div><span class="pill green">${score===null?'ยังไม่ครบ':score+' / 100 คะแนนทักษะ'}</span></div><div class="learning-review-grid">${['risk','decision'].map((kind)=>{const question=lesson?.[kind],answer=result.assessment?.[kind];return `<div class="learning-review"><strong>${kind==='risk'?'02 · What’s the Risk?':'03 · Safety Decision'}</strong><p>${esc(question?.question||'คำถามความปลอดภัย')}</p>${answer?`<span class="pill ${answer.correct?'green':'orange'}">${answer.correct?'ตอบถูก':'ทบทวนเพิ่มเติม'}</span><p class="section-note">${esc(answer.explanation)}</p>`:'<p class="section-note">ยังไม่ได้ตอบ</p>'}</div>`;}).join('')}</div></section>`;
}
function resultsView(){
 const last=state.results.at(-1);const completed=state.status==='completed';const next=stageOf();
 const found=state.results.reduce((n,r)=>n+r.foundCount,0);const needed=state.stages.reduce((n,s)=>n+s.correctCount,0);const elapsed=Math.round(state.results.reduce((n,r)=>n+r.elapsedMs,0)/1000);
 const reason=last?.reason==='all_found'?'คุณค้นหาจุดอันตรายครบทั้งหมดในด่านนี้':last?.reason==='time_up'?'หมดเวลาของด่านนี้แล้ว คะแนนที่ทำได้บันทึกเรียบร้อย':'ส่งคำตอบและบันทึกคะแนนเรียบร้อย';
 return `${playerTop(completed?'สำเร็จทุกภารกิจ!':'บันทึกผลด่านเรียบร้อย','MISSION REPORT')}${missionMap()}<section class="result-hero"><div><div class="result-badge">${icon(completed?'trophy':'checkcircle')}</div><div class="eyebrow">${completed?'ALL MISSIONS COMPLETE':`MISSION ${String(state.results.length).padStart(2,'0')} COMPLETE`}</div><h1>${completed?'มองเห็นอันตราย ป้องกันได้ก่อนเกิดเหตุ':esc(last.title)}</h1><p>${completed?'ขอบคุณที่ร่วมสร้างวัฒนธรรมความปลอดภัยไปด้วยกัน':reason}</p></div><div class="result-score"><strong>${completed?state.totalScore:last.score}</strong><span>จาก ${completed?state.maxScore:last.maxScore} คะแนน</span></div></section><div class="result-stat-row"><div class="result-stat"><label>คะแนนสะสม</label><strong class="blue-text">${state.totalScore} <small>/ ${state.maxScore}</small></strong></div><div class="result-stat"><label>จุดอันตรายที่พบ</label><strong>${found} <small>/ ${needed}</small></strong></div><div class="result-stat"><label>เวลารวมที่ใช้</label><strong>${formatTime(elapsed)}</strong></div></div><div class="result-grid"><section class="card card-pad"><div class="row spread"><h2 class="card-title">เรียนรู้จากภาพ: ${esc(last.title)}</h2><span class="pill">${last.foundCount}/${last.correctCount} จุด</span></div><p class="section-note">ทบทวนจุดอันตรายและวิธีป้องกันในด่านที่ผ่านมา</p><div class="answer-list">${(last.answers||[]).filter(a=>a.type==='correct').map((a,i)=>`<article class="answer-item ${a.found?'':'missed'}"><span class="answer-badge">${a.found?icon('check',16):i+1}</span><div class="grow"><h4>${esc(a.label)}</h4><p>${esc(a.explanation)}</p><span class="pill ${a.found?'green':'orange'} mt8">${a.found?'ค้นพบแล้ว':'จุดที่ยังไม่พบ'}</span></div><span class="points">${a.points} แต้ม</span></article>`).join('')}</div><button class="button secondary small mt16" data-action="show-answer-image">${icon('image')}ดูตำแหน่งเฉลยบนภาพ</button></section><aside class="stack"><div class="card card-pad"><h2 class="card-title">เส้นทางของคุณ</h2><div class="mt16">${state.stages.map((s,i)=>{const r=state.results[i];return `<div class="stage-result-row"><span class="level-icon" ${r?'':'style="background:var(--bg);color:#9ba8bd"'}>${icon(r?'check':'lock',19)}</span><div class="grow"><h4>${esc(s.title)}</h4><p>${r?`${r.foundCount}/${r.correctCount} จุด · ${formatTime(Math.round(r.elapsedMs/1000))} นาที`:'พร้อมสำหรับภารกิจถัดไป'}</p></div><span class="stage-score">${r?r.score:'—'}</span></div>`;}).join('')}</div>${completed?`<div class="info mt24">${icon('shield')}<span>บันทึกผลกิจกรรมแล้ว ผู้ดูแลสามารถตรวจสอบคะแนนและข้อมูลการเข้าร่วมของคุณได้</span></div>`:`<div class="info mt24">${icon('clock')}<span>ด่านถัดไป: ${esc(next.title)}<br>ค้นหา ${next.correctCount} จุด ภายใน ${formatTime(next.timeLimit)} นาที</span></div><button class="button large full mt24" data-action="start-stage">${icon('play')}เริ่มด่านที่ ${state.currentStageIndex+1}</button>`}</div><div class="card card-pad"><h3 style="font-size:16px">นำสิ่งที่พบไปใช้หน้างาน</h3><p class="section-note mt8">ก่อนเริ่มงาน หยุดสังเกตอันตราย ตรวจความพร้อม และแจ้งผู้รับผิดชอบเมื่อพบสภาพไม่ปลอดภัย</p></div></aside></div>${learningSummary(last)}`;
}
function showAnswerImage(){
 const r=state.results.at(-1);const s=state.stages.find(s=>s.id===r.stageId);
 const d=dialog({title:`เฉลย · ${s.title}`,body:`<div style="position:relative;line-height:0;border-radius:12px;overflow:hidden"><img src="${esc(s.imageUrl)}" alt="ตำแหน่งเฉลยใน${esc(s.title)}" style="width:100%;display:block">${r.answers.filter(a=>a.type==='correct').map((a,i)=>`<span class="edit-marker ${a.found?'':'wrong'}" style="left:${a.x*100}%;top:${a.y*100}%;width:${a.r*200}%;cursor:default"><span>${i+1}</span></span>`).join('')}</div><div class="answer-list">${r.answers.filter(a=>a.type==='correct').map((a,i)=>`<div class="answer-item"><span class="answer-badge">${i+1}</span><div><h4>${esc(a.label)}</h4><p>${esc(a.explanation)}</p></div></div>`).join('')}</div>`,actions:'<button class="button secondary" data-close-dialog>ปิดเฉลย</button>'});d.style.maxWidth='900px';
}
async function refreshState(showError=true){
 if(refreshBusy)return;refreshBusy=true;
 try{const r=await api('/api/player/state');setState(r.state);}
 catch(e){if(e.status===401){state=null;registrationTab='resume';registrationError='เซสชันสิ้นสุดแล้ว กรุณากรอกรหัสพนักงานและ PIN เพื่อกลับเข้าเล่น';render();}else if(showError)toast(errorMessage(e),'error');}
 finally{refreshBusy=false;}
}
async function onClick(event){
 const button=event.target.closest('[data-action]');if(!button)return;const action=button.dataset.action;
 if(action==='change-pin') {
  const modal=dialog({title:'เปลี่ยน PIN 4 หลัก',body:'<form id="change-pin-form" class="form-stack"><div class="field"><label>PIN เดิม</label><input name="currentPin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="current-password"></div><div class="field"><label>PIN ใหม่</label><input name="newPin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="new-password"></div><div class="field"><label>ยืนยัน PIN ใหม่</label><input name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="new-password"></div><button class="button full" type="submit">บันทึก PIN ใหม่</button></form>',actions:'<button type="button" class="button secondary" id="pin-cancel">ยกเลิก</button>'});
  modal.querySelector('#pin-cancel').addEventListener('click',closeDialog);
  modal.querySelector('#change-pin-form').addEventListener('submit',async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.currentTarget));if(d.newPin!==d.confirmPin){toast('ยืนยัน PIN ไม่ตรงกัน','error');return;}try{await api('/api/player/change-pin',{method:'POST',body:{currentPin:d.currentPin,newPin:d.newPin}});closeDialog();toast('เปลี่ยน PIN เรียบร้อย');}catch(error){toast(errorMessage(error),'error');}});
  return;
 }
 if(action==='answer-learning'){
  const chosen=Number(button.dataset.choice),kind=button.dataset.kind, stage=state.stages[state.learningStageIndex];
  const peers=app.querySelectorAll('[data-action="answer-learning"]');peers.forEach(b=>b.disabled=true);
  try {const response=await api('/api/player/learning',{method:'POST',body:{stageId:stage.id,kind,choice:chosen}});setState(response.state);toast(response.feedback.correct?'ตอบถูกต้อง +30 คะแนนทักษะ':'บันทึกคำตอบแล้ว ทบทวนเฉลยเพื่อเรียนรู้');}
  catch(e){toast(errorMessage(e),'error');peers.forEach(b=>b.disabled=false);if(e.status===409)await refreshState();}return;
 }
 if(action==='register-tab'){registrationTab=button.dataset.tab;registrationError='';render();return;}
 if(action==='show-answer-image'){showAnswerImage();return;}
 if(action==='start-stage'){
  await buttonBusy(button,async()=>{try{const result=await api('/api/player/start',{method:'POST',body:{stageId:stageOf().id}});expiryBusy=false;setState(result.state);}catch(e){toast(errorMessage(e),'error');if(e.code==='STAGE_MISMATCH')await refreshState();}},'กำลังเริ่มภารกิจ…');return;
 }
 if(action==='finish-stage'){
  if(!await confirmAction('ส่งคำตอบด่านนี้?',`ค้นพบแล้ว ${state.active.foundCount} จาก ${state.active.correctCount} จุด เมื่อส่งแล้วจะกลับมาแก้คะแนนด่านนี้ไม่ได้`,'ส่งคำตอบ'))return;
  await buttonBusy(button,async()=>{try{const result=await api('/api/player/finish',{method:'POST',body:{stageId:state.active.stageId}});setState(result.state);toast('บันทึกผลด่านเรียบร้อย');}catch(e){toast(errorMessage(e),'error');}});return;
 }
 if(action==='logout-player'){
  if(!await confirmAction('ออกจากระบบผู้เล่น?',state.status==='playing'?'เวลาในด่านยังนับต่อ สามารถใช้รหัสพนักงานกลับเข้าเล่นได้':'หากต้องการกลับมาดูผลหรือเล่นต่อ ให้ใช้รหัสพนักงานเดิม','ออกจากระบบ'))return;
  try{await api('/api/player/logout',{method:'POST',body:{}});state=null;registrationTab='resume';render();}catch(e){toast(errorMessage(e),'error');}return;
 }
 if(action==='zoom-in'||action==='zoom-out'){
  zoom=Math.max(1,Math.min(3,zoom+(action==='zoom-in'?.5:-.5)));const wrap=document.getElementById('game-image');if(wrap)wrap.style.width=`${zoom*100}%`;document.getElementById('zoom-value').textContent=`${Math.round(zoom*100)}%`;return;
 }
 if(action==='fullscreen-game'){
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.getElementById('board-card').requestFullscreen();}catch{toast('เบราว์เซอร์นี้ไม่รองรับเต็มหน้าจอ ใช้ปุ่มขยายภาพแทนได้');}
 }
}
async function onSubmit(event){
 const form=event.target;if(!['register-form','resume-form'].includes(form.id))return;event.preventDefault();
 const data=Object.fromEntries(new FormData(form));const button=form.querySelector('button[type=submit]');const errorEl=document.getElementById('register-error');errorEl.hidden=true;
 if(form.id==='register-form'&&data.pin!==data.confirmPin){errorEl.hidden=false;errorEl.textContent='PIN และยืนยัน PIN ไม่ตรงกัน';return;} delete data.confirmPin;
 await buttonBusy(button,async()=>{try{
   const result=await api(form.id==='register-form'?'/api/register':'/api/player/resume',{method:'POST',body:form.id==='register-form'?{...data,acknowledge:data.acknowledge==='on'}:data});
   registrationError='';expiryBusy=false;setState(result.state);toast(form.id==='register-form'?'ลงทะเบียนสำเร็จ ใช้รหัสพนักงานและ PIN กลับมาเล่นต่อได้':'กลับเข้าเล่นเรียบร้อย');
  }catch(e){registrationError=errorMessage(e);errorEl.hidden=false;errorEl.textContent=registrationError;errorEl.scrollIntoView({block:'nearest',behavior:'smooth'});}},'กำลังเชื่อมต่อ…');
}
function fitFullscreenBoard(){
 const wrap=document.getElementById('game-image');if(!wrap)return;
 const full=document.fullscreenElement?.id==='board-card';
 if(full){const viewport=document.getElementById('board-viewport');const s=stageOf();const width=Math.min(viewport.clientWidth,viewport.clientHeight*s.imageWidth/s.imageHeight);wrap.style.width=`${width}px`;}
 else wrap.style.width=`${zoom*100}%`;
 app.querySelectorAll('[data-action="zoom-in"],[data-action="zoom-out"]').forEach(b=>{b.disabled=full;});
}
function onKey(event){
 if(event.target.id!=='game-image'||state?.status!=='playing')return;
 const step=event.shiftKey?.05:.015;
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
  event.preventDefault();if(event.key==='ArrowLeft')keyPosition.x-=step;if(event.key==='ArrowRight')keyPosition.x+=step;if(event.key==='ArrowUp')keyPosition.y-=step;if(event.key==='ArrowDown')keyPosition.y+=step;
  keyPosition.x=Math.max(0,Math.min(1,keyPosition.x));keyPosition.y=Math.max(0,Math.min(1,keyPosition.y));const cursor=document.getElementById('key-cursor');cursor.style.left=`${keyPosition.x*100}%`;cursor.style.top=`${keyPosition.y*100}%`;
 }else if(event.key==='Enter'||event.key===' '){event.preventDefault();sendClick(keyPosition.x,keyPosition.y);}
}
