import http from 'node:http';
import { readFile,stat } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { createApi } from '../server/api.mjs';
import { createSqliteStore,createLocalFiles } from '../server/storage-sqlite.mjs';
const root=resolve(import.meta.dirname,'..');
const publicRoot=resolve(root,'public');
const store=createSqliteStore(resolve(root,'.data/game.sqlite'));
const api=createApi({store,files:createLocalFiles(resolve(root,'.data/images')),env:process.env,mode:'local',ip:req=>req.headers.get('x-preview-client-ip')||'local-preview'});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'};
const server=http.createServer(async(req,res)=>{
 try{
  const host=req.headers['x-forwarded-host']?.split(',')[0]?.trim()||req.headers.host;
  const proto=req.headers['x-forwarded-proto']?.split(',')[0]?.trim()||'http';
  const url=new URL(req.url,`${proto}://${host}`);
  if(url.pathname.startsWith('/api/')){
   const chunks=[];let bytes=0;
   for await(const chunk of req){bytes+=chunk.length;if(bytes>5*1024*1024){res.writeHead(413,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'ไฟล์มีขนาดใหญ่เกินกำหนด'}));return;}chunks.push(chunk);}
   const body=chunks.length?Buffer.concat(chunks):undefined;
   const response=await api(new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:body}));
   const headers=Object.fromEntries(response.headers.entries());
   if(response.headers.getSetCookie?.().length)headers['set-cookie']=response.headers.getSetCookie();
   res.writeHead(response.status,headers);res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  let file;
  if(url.pathname==='/guide.html')file=resolve(root,'docs/ADMIN_GUIDE_TH.html');
  else{const pathname=decodeURIComponent(url.pathname);file=resolve(publicRoot,'.'+pathname);if(file!==publicRoot&&!file.startsWith(publicRoot+sep)){res.writeHead(403);res.end();return;}
   try{if(!(await stat(file)).isFile())file=resolve(publicRoot,'index.html');}catch{if(extname(pathname)){res.writeHead(404);res.end('Not found');return;}file=resolve(publicRoot,'index.html');}}
  const data=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY'});res.end(req.method==='HEAD'?undefined:data);
 }catch(error){console.error('Local request failed:',error.code||error.name);res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'ระบบทดสอบขัดข้อง กรุณาลองใหม่'}));}
});
const args=process.argv.slice(2);
const argValue=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
const port=Number(argValue('--port')||process.env.PORT||3000);
const host=argValue('--host')||'0.0.0.0';
server.listen(port,host,()=>{console.log(`GS Hazard Hunt local server ready at http://localhost:${port}/`);if(!process.env.ADMIN_PASSWORD)console.log('Admin is disabled until npm run setup:local creates your local credentials.');});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{server.close(()=>{store.close();process.exit(0);});});
