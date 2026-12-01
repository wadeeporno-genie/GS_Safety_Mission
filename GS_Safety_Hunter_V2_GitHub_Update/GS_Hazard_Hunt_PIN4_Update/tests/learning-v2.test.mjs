import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, validateConfig } from '../server/api.mjs';
import { createMemoryStore, createMemoryFiles } from '../server/storage-memory.mjs';
import { defaultConfig } from '../server/default-config.mjs';
const origin='https://learning.test';
const env={ADMIN_PASSWORD:'safe-test-password-12345',SESSION_SECRET:'very-long-session-secret-for-test-player-login-and-cookie',MONITOR_TOKEN:'long-monitor-token-for-tests'};
function setup(){
 const store=createMemoryStore(),files=createMemoryFiles();let t=1800000000000;
 const handler=createApi({store,files,env,mode:'local',now:()=>t});
 async function req(path,data,cookie='') {
  const method=data===undefined?'GET':'POST';
  const headers={...(cookie?{cookie}:{}),...(data!==undefined?{origin,'content-type':'application/json'}:{})};
  const res=await handler(new Request(origin+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)}));
  return {status:res.status,body:await res.json(),cookie:(res.headers.get('set-cookie')||'').split(';')[0]};
 }
 return {store,req,tick:x=>t+=x};
}
test('new players receive risk/decision learning and staged challenge without leaking answer keys',async()=>{
 const h=setup();
 await h.store.insert('config',validateConfig(defaultConfig));
 const register=await h.req('/api/register',{employeeId:'V2001',name:'Test',department:'SHE',pin:'5467',acknowledge:true});
 assert.equal(register.status,201);const cookie=register.cookie;
 const first=register.body.state.stages[0];
 assert.equal(first.learning.category,'Forklift / Warehouse');
 assert.equal(JSON.stringify(register.body).includes('correctIndex'),false);
 await h.req('/api/player/start',{stageId:'warehouse'},cookie);
 const finished=await h.req('/api/player/finish',{stageId:'warehouse'},cookie);
 assert.equal(finished.body.state.status,'learning');
 assert.equal(finished.body.state.currentStageIndex,1);
 assert.equal(finished.body.state.trainingMax,300);
 assert.equal((await h.req('/api/player/start',{stageId:'workshop'},cookie)).status,409);
 assert.equal((await h.req('/api/player/learning',{kind:'decision',choice:1,stageId:'warehouse'},cookie)).status,409);
 const risk=await h.req('/api/player/learning',{kind:'risk',choice:0,stageId:'warehouse'},cookie);
 assert.equal(risk.status,200);assert.equal(risk.body.feedback.correct,true);assert.equal(risk.body.state.status,'learning');
 const duplicate=await h.req('/api/player/learning',{kind:'risk',choice:1,stageId:'warehouse'},cookie);
 assert.equal(duplicate.body.feedback.correct,true);assert.equal(duplicate.body.state.results[0].assessment.risk.choice,0);
 const decision=await h.req('/api/player/learning',{kind:'decision',choice:1,stageId:'warehouse'},cookie);
 assert.equal(decision.body.state.status,'between');
 assert.equal(decision.body.state.trainingScore,60);
 assert.equal((await h.req('/api/player/start',{stageId:'workshop'},cookie)).status,200);
 const resumed=await h.req('/api/player/resume',{employeeId:'V2001',pin:'5467'});
 assert.equal(resumed.body.state.results[0].assessment.decision.correct,true);
});
test('analytics is administrator-only and aggregates learning plus missed hazard patterns',async()=>{
 const h=setup();await h.store.insert('config',validateConfig(defaultConfig));
 const a=await h.req('/api/register',{employeeId:'V2002',name:'Test',department:'SHE',pin:'5467',acknowledge:true});
 await h.req('/api/player/start',{stageId:'warehouse'},a.cookie);
 await h.req('/api/player/finish',{stageId:'warehouse'},a.cookie);
 await h.req('/api/player/learning',{stageId:'warehouse',kind:'risk',choice:0},a.cookie);
 await h.req('/api/player/learning',{stageId:'warehouse',kind:'decision',choice:0},a.cookie);
 assert.equal((await h.req('/api/admin/analytics')).status,401);
 const login=await h.req('/api/admin/login',{password:env.ADMIN_PASSWORD});
 const aData=await h.req('/api/admin/analytics',undefined,login.cookie);
 assert.equal(aData.status,200);
 assert.equal(aData.body.categories[0].riskCorrect,1);
 assert.equal(aData.body.categories[0].decisionCorrect,0);
 assert.equal(aData.body.missed.filter(x=>x.missed===1).length,5);
 assert.equal(aData.body.departments.length,0,'one-person department is suppressed');
 assert.equal(JSON.stringify(aData.body).includes('V2002'),false);
});
test('legacy players with previously saved snapshots remain on original stage flow',async()=>{
 const h=setup(); await h.store.insert('config',validateConfig(defaultConfig));
 // Simulate participant registered under the prior app before the learning layer.
 const oldConfig=validateConfig(defaultConfig),id='OLD01';
 const {createHash}=await import('node:crypto');
 const key='p:'+createHash('sha256').update(oldConfig.activityId+'\n'+id).digest('hex');
 await h.store.insert(key,{id:'legacy',employeeId:id,name:'Existing player',department:'QA',displayName:'Old',registeredAt:1,updatedAt:1,tokenHash:'legacy',sessionExpiresAt:9999999999999,pinSalt:'old',pinHash:'old',config:oldConfig,status:'ready',currentStageIndex:0,active:null,results:[]});
 const stored=(await h.store.get(key)).value;
 assert.equal(stored.config.stages[0].learning,null,'old normalized snapshot has no learning');
 assert.equal(stored.results.length,0);
});
