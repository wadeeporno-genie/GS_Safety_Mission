const paths={
shield:'<path d="M12 3 20 6v6c0 5-4 8-8 10-4-2-8-5-8-10V6z"/><path d="m8 12 3 3 5-6"/>',
search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
check:'<path d="m5 12 4 4L19 6"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',play:'<path d="m8 4 12 8-12 8z"/>',
users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
trophy:'<path d="M8 3h8v6a4 4 0 0 1-8 0zM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4M12 13v5m-5 3h10m-8-3h6v3"/>',
chart:'<path d="M3 3v18h18M8 16v-5m5 5V7m5 9v-8"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m21 15-5-5L5 21"/>',settings:'<path d="m12 3 2 3 3-1 1 4 3 1-1 4-3 1-1 4-4-1-2 3-3-3-4-1 1-4-3-2 2-3 4 1z"/><circle cx="12" cy="12" r="3"/>',
lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',logout:'<path d="M9 4H4v16h5m5-4 4-4-4-4m-6 4h10"/>',
monitor:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4M6 12l4-4 3 3 5-5"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',upload:'<path d="M12 15V3m-4 4 4-4 4 4M4 16v5h16v-5"/>',plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',
trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 6a8 8 0 0 1 13 2M18 18A8 8 0 0 1 5 16"/>',expand:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',chevron:'<path d="m8 5 7 7-7 7"/>',flag:'<path d="M4 22V3m0 0c6-4 10 4 16 0v10c-6 4-10-4-16 0"/>',eye:'<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',checkcircle:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5m0 3v.1"/>',home:'<path d="m3 10 9-7 9 7v11h-7v-7h-4v7H3z"/>',edit:'<path d="m16 3 5 5-12 12-6 1 1-6zM13 6l5 5"/>',save:'<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2zM7 3v6h10V3M7 21v-8h10v8"/>',grip:'<path d="M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01"/>'
};
export function icon(name,size){return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"${size?` style="width:${Number(size)}px;height:${Number(size)}px"`:''}>${paths[name]||paths.target}</svg>`;}
export function esc(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));}
export async function api(path,options={}){
  const headers=new Headers(options.headers||{}); let body=options.body;
  if(body!==undefined&&!(body instanceof FormData)&&typeof body!=='string'){headers.set('Content-Type','application/json');body=JSON.stringify(body);}
  let response;
  try{response=await fetch(path,{...options,headers,body,credentials:'same-origin',cache:'no-store'});}catch{const e=new Error('เชื่อมต่อระบบไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตและลองอีกครั้ง');e.status=0;throw e;}
  let data;
  try{data=await response.json();}catch{const e=new Error('ไม่พบระบบบันทึกข้อมูล กรุณาเปิดเว็บผ่านเซิร์ฟเวอร์หรือติดตั้ง Functions ให้ครบ');e.status=response.status;e.code='BACKEND_UNAVAILABLE';throw e;}
  if(!response.ok){const e=new Error(data.error||'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง');e.status=response.status;e.code=data.code;throw e;}
  return data;
}
export function errorMessage(error){return error?.message||'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง';}
let toastTimer;
export function toast(message,type=''){const el=document.getElementById('toast');el.textContent=message;el.className=`toast show ${type==='error'?'error':''}`;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),4500);}
export function header(active='player'){
 return `<header class="topbar"><div class="shell"><a class="brand" href="/" aria-label="GS Hazard Hunt หน้าภารกิจ"><span class="brand-mark">${icon('shield')}</span><span class="brand-copy"><strong class="brand-title">GS HAZARD HUNT</strong><span class="brand-sub">SIAM GS BATTERY · SAFETY WORKPLACE</span></span></a><nav class="topnav" aria-label="เมนูหลัก"><a href="/" title="ภารกิจ" class="${active==='player'?'current':''}">${icon('target')}<span>ภารกิจ</span></a><a href="/guide.html" target="_blank" rel="noopener" title="วิธีใช้งาน" class="desktop-nav">${icon('help')}<span>วิธีใช้งาน</span></a><span class="divider"></span><a href="/monitor" target="_blank" rel="noopener" title="จอกิจกรรม">${icon('monitor')}<span>จอกิจกรรม</span></a><a href="/admin" title="ผู้ดูแล" class="${active==='admin'?'current':''}">${icon('settings')}<span>ผู้ดูแล</span></a></nav></div></header>`;
}
export function footer(){return `<footer class="footer"><div class="shell"><span>SIAM GS BATTERY · กิจกรรมส่งเสริมวัฒนธรรมความปลอดภัย</span><span>สังเกตให้เป็น เห็นอันตรายก่อนเกิดเหตุ · <a href="/guide.html" target="_blank" rel="noopener">คู่มือใช้งาน</a></span></div></footer>`;}
export function emptyState(title,detail,iconName='users'){return `<div class="empty"><div class="empty-icon">${icon(iconName)}</div><h3>${esc(title)}</h3><p>${esc(detail)}</p></div>`;}
export function formatNumber(n){return Number(n||0).toLocaleString('th-TH',{maximumFractionDigits:1});}
export function formatTime(seconds){const n=Math.max(0,Math.ceil(Number(seconds)||0));return `${Math.floor(n/60).toString().padStart(2,'0')}:${(n%60).toString().padStart(2,'0')}`;}
export function formatDate(time){if(!time)return '—';return new Intl.DateTimeFormat('th-TH',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(time));}
export function dialog({title,body,actions=''}){
 closeDialog();const root=document.getElementById('dialog-root');root.innerHTML=`<dialog class="modal" aria-labelledby="dialog-title"><div class="modal-head"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="button ghost icon-button" data-close-dialog aria-label="ปิด">${icon('x')}</button></div><div class="modal-body">${body}</div>${actions?`<div class="modal-actions">${actions}</div>`:''}</dialog>`;
 const d=root.querySelector('dialog');d.querySelectorAll('[data-close-dialog]').forEach(el=>el.addEventListener('click',()=>d.close()));d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});d.showModal();return d;
}
export function closeDialog(){document.querySelector('#dialog-root dialog')?.close();document.getElementById('dialog-root').innerHTML='';}
export function confirmAction(title,message,buttonText='ยืนยัน'){
 return new Promise(resolve=>{const d=dialog({title,body:`<p>${esc(message)}</p>`,actions:`<button type="button" class="button secondary" data-close-dialog>ยกเลิก</button><button type="button" class="button" data-confirm>${esc(buttonText)}</button>`});let accepted=false;d.querySelector('[data-confirm]').addEventListener('click',()=>{accepted=true;d.close();});d.addEventListener('close',()=>resolve(accepted),{once:true});});
}
export async function buttonBusy(button,callback,label='กำลังดำเนินการ…'){
 const old=button?.innerHTML;if(button){button.disabled=true;button.textContent=label;}
 try{return await(typeof callback==='function'?callback():callback);}finally{if(button?.isConnected){button.disabled=false;button.innerHTML=old;}}
}
