import { header,footer,esc,icon } from './ui.js';
try{
 const route=location.pathname.replace(/\/$/,'')||'/';
 if(route==='/admin'){const {mountAdmin}=await import('./admin.js');await mountAdmin();}
 else if(route==='/monitor'){const {mountMonitor}=await import('./monitor.js');await mountMonitor();}
 else{const {mountPlayer}=await import('./player.js');await mountPlayer();}
}catch(error){
 document.getElementById('app').innerHTML=`${header()}<main id="main" class="shell"><div class="card no-connection"><span class="login-symbol">${icon('info')}</span><h1>ยังเชื่อมต่อกิจกรรมไม่ได้</h1><p>${esc(error.message)}</p><div class="info mt24">เว็บนี้มีระบบบันทึกข้อมูลส่วนกลาง กรุณาเปิดจากลิงก์เว็บที่ติดตั้งแล้ว หรือเปิดด้วยคำสั่ง npm run dev ตามคู่มือ</div><div class="row mt24"><button class="button" id="retry-app">ลองอีกครั้ง</button><a class="button secondary" href="/guide.html">เปิดคู่มือ</a></div></div></main>${footer()}`;
 document.getElementById('retry-app').addEventListener('click',()=>location.reload());
}
