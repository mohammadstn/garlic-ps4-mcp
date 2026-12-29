import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {InferenceQueue} from './queue.mjs';
import {GarlicError,createClient} from './core.mjs';
import {Artifacts,Sessions} from './storage.mjs';
import {createBridge,compactCompletion} from './bridge.mjs';
import {loadRouting,route} from './routing.mjs';
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'garlic-v2-test-'));
const cleanup=p=>{if(!path.basename(p).startsWith('garlic-v2-test-'))throw new Error('Unsafe test path');fs.rmSync(p,{recursive:true,force:true});};
const idle={health:async()=>({status:'ok',busy:false,waiting:0})};
const reply=(model,content='ok',finish='stop')=>({data:{model,choices:[{message:{role:'assistant',content,reasoning_content:'private reasoning'},finish_reason:finish}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}},rawBytes:500,attempts:1,loadingDelayMs:0});
test('compact output preserves exact answers and rejects incomplete reasoning',()=>{
 const r=compactCompletion(reply('x','```xml\n<think>literal</think>\n```\n').data);
 assert.equal(r.answer,'```xml\n<think>literal</think>\n```\n');assert.equal(r.status,'completed');assert.equal(r.reasoning_present,true);
 assert.equal(compactCompletion(reply('x','<think>unfinished').data).status,'ambiguous');
 assert.equal(compactCompletion(reply('x','partial','length').data).status,'incomplete');
 assert.equal(compactCompletion(reply('x','').data).status,'missing_answer');
 assert.equal(compactCompletion(reply('x','code <think> literal').data).answer,'code <think> literal');
 assert.equal(compactCompletion(reply('x','<think>private</think>\nanswer').data).status,'ambiguous');
});
test('FIFO across queue instances, with bounded admission',async()=>{
 const root=temp();try{
  const a=new InferenceQueue(root,{capacity:3,pollMs:5}),b=new InferenceQueue(root,{capacity:3,pollMs:5}),signal=AbortSignal.timeout(3000),order=[];
  const one=a.run(idle,signal,async()=>{order.push(1);await delay(50);return 1;});
  await delay(5);
  const two=b.run(idle,signal,async()=>{order.push(2);return 2;});
  const three=a.run(idle,signal,async()=>{order.push(3);return 3;});
  await Promise.all([one,two,three]);assert.deepEqual(order,[1,2,3]);assert.equal(a.status().queued,0);
 }finally{cleanup(root);}
});
test('ambiguous completion blocks replay; breaker recovers after cooldown',async()=>{
 const root=temp();try{
  const q=new InferenceQueue(root,{pollMs:5,breakerFailures:1,cooldownMs:20}),signal=AbortSignal.timeout(3000);
  await assert.rejects(q.run(idle,signal,async()=>{throw new GarlicError('timeout',{uncertain:true,kind:'cancelled'});}),/timeout/);
  await assert.rejects(q.run(idle,signal,async()=>1),/blocked/);
  assert.equal(q.status().state,'uncertain');
 }finally{cleanup(root);}
 const root2=temp();try{
  const q=new InferenceQueue(root2,{pollMs:5,breakerFailures:1,cooldownMs:20}),signal=AbortSignal.timeout(3000);
  await assert.rejects(q.run({health:async()=>{throw new Error();}},signal,async()=>1),/health/);
  await assert.rejects(q.run(idle,signal,async()=>1),/Circuit/);
  await delay(30);assert.equal(await q.run(idle,signal,async()=>7),7);
 }finally{cleanup(root2);}
});
test('artifact exactness, hash and path isolation',()=>{
 const root=temp();try{
  const a=new Artifacts(root),m=a.put('a\r\nb\n',{task_id:'T1'});
  assert.equal(a.get(m.id).answer,'a\r\nb\n');assert.equal(a.get(m.id,{start_line:2,end_line:2}).answer,'b\n');
  assert.throws(()=>a.get('../config.json'),/Invalid/);
  const f=path.join(a.dir,m.id+'.json'),v=JSON.parse(fs.readFileSync(f));v.answer='changed';fs.writeFileSync(f,JSON.stringify(v));
  assert.throws(()=>a.get(m.id),/integrity/);
 }finally{cleanup(root);}
});
test('sessions are bounded and isolated by model',()=>{
 const s=new Sessions({max:1,maxChars:20,maxMessages:2}),a=s.get('s','qwen');
 s.commit(a,[{role:'user',content:'hi'},{role:'assistant',content:'ok'}]);
 assert.throws(()=>s.get('s','bonsai'),/mismatch/);assert.throws(()=>s.get('other','qwen'),/capacity/);
 assert.throws(()=>s.check(a,[{role:'user',content:'again'}]),/limit/);assert.equal(s.reset('s').deleted,true);
});
test('task contract, revision, review, telemetry and model mismatch',async()=>{
 const root=temp();try{
  let calls=[],next='{"ok":true}';
  const client={...idle,models:async()=>['Qwen3.5-9B'],resolve:async()=> 'Qwen3.5-9B',complete:async(m,msg,t,thinking)=>{calls.push({m,msg,t,thinking});return reply(m,next);}};
  const b=createBridge({}, {root,client}),sig=AbortSignal.timeout(3000);
  const task={task_id:'T1',task_type:'structured_extraction',objective:'Extract',source_facts:'ok true',constraints:['Use facts'],acceptance_criteria:['Valid JSON'],output_format:'json',session_id:'S1'};
  const r=await b.call('ps4_submit_task',task,sig);assert.equal(r.status,'completed');assert.equal(r.answer,next);assert.equal(calls[0].msg[0].role,'system');
  const rev=await b.call('ps4_revise_task',{task_id:'T1',revision_of:r.attempt_id,defective_portion:'ok',failure:'wrong',expected:'true'},sig);
  assert.equal(rev.status,'completed');
  await assert.rejects(b.call('ps4_revise_task',{task_id:'T1',revision_of:r.attempt_id,defective_portion:'ok',failure:'wrong',expected:'true'},sig),/justification/);
  assert.equal((await b.call('ps4_telemetry',{review:{task_id:'T1',attempt_id:rev.attempt_id,verdict:'accepted',quality:90,retained_fraction:.8,rework_fraction:.1}},sig)).recorded,true);
  await b.call('ps4_telemetry',{review:{task_id:'T1',attempt_id:r.attempt_id,verdict:'rejected',quality:50,retained_fraction:0,rework_fraction:1}},sig);
  assert.ok((await b.call('ps4_telemetry',{routing:true},sig)).observed.length);
  next='bad json';assert.equal((await b.call('ps4_submit_task',{...task,session_id:undefined},sig)).status,'invalid_output');
  client.complete=async()=>reply('wrong','ok');assert.equal((await b.call('ps4_submit_task',{...task,session_id:undefined},sig)).status,'model_mismatch');
  assert.ok(!JSON.stringify(b.telemetry.rows()).includes('private reasoning'));
 }finally{cleanup(root);}
});
test('protected routing and invalid budgets',async()=>{
 const c=loadRouting();assert.equal(route(c,'architecture').model,'supervisor');
 assert.equal(route(c,'structured_extraction').model,'qwen9b');
 const client=createClient();await assert.rejects(client.complete('x',[],16385,false),/max_tokens/);
});

test('mock HTTP bridge protects credentials, retries only exact loading codes and serializes',async()=>{
 const root=temp();const {default:http}=await import('node:http');const {once}=await import('node:events');
 let posts=0,auth,body;
 const server=http.createServer(async(req,res)=>{
  auth=req.headers.authorization;res.setHeader('content-type','application/json');
  if(req.url==='/health')return res.end(JSON.stringify({status:'ok',busy:false,waiting:0}));
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'Qwen3.5-9B',context_length:16384,loaded:true}]}));
  let raw='';for await(const c of req)raw+=c;body=JSON.parse(raw);
  if(++posts===1){res.writeHead(503,{'retry-after':'0'});return res.end(JSON.stringify({error:{code:'model_loading'}}));}
  res.end(JSON.stringify(reply('Qwen3.5-9B','{"ok":true}').data));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const client=createClient({base:'http://127.0.0.1:'+server.address().port,key:'dummy-secret',timeout:3000});
  const b=createBridge({}, {root,client}),sig=AbortSignal.timeout(3000);
  const r=await b.call('ps4_submit_task',{task_id:'H1',task_type:'structured_extraction',objective:'Extract',source_facts:'ok',constraints:['Exact'],acceptance_criteria:['JSON'],output_format:'json'},sig);
  assert.equal(r.status,'completed');assert.equal(r.attempts,2);assert.equal(posts,2);
  assert.equal(auth,'Bearer dummy-secret');assert.equal(body.stream,false);assert.equal(body.chat_template_kwargs.enable_thinking,true);
  assert.ok(!JSON.stringify(r).includes('private reasoning'));assert.ok(!JSON.stringify(b.telemetry.rows()).includes('dummy-secret'));
  assert.equal((await b.call('ps4_list_models',{},sig)).model_details[0].context_length,16384);
 }finally{server.close();cleanup(root);}
});
test('unrelated 503 cannot authorize replay and ambiguous POST blocks next request',async()=>{
 const root=temp();const {default:http}=await import('node:http');const {once}=await import('node:events');let posts=0,drop=false;
 const server=http.createServer((req,res)=>{
  if(req.url==='/health')return res.end(JSON.stringify({status:'ok',busy:false,waiting:0}));
  posts++;if(drop){req.socket.destroy();return;}
  res.writeHead(503);res.end(JSON.stringify({error:{message:'The model loading documentation is unavailable',code:'other'}}));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const client=createClient({base:'http://127.0.0.1:'+server.address().port,timeout:3000}),q=new InferenceQueue(root,{pollMs:5}),sig=AbortSignal.timeout(3000);
  await assert.rejects(q.run(client,sig,()=>client.chat('x','x',1,false,sig)),/HTTP 503/);assert.equal(posts,1);
  // A generic 503 has uncertain completion and must leave the gate closed.
  assert.equal(q.status().state,'uncertain');
 }finally{server.close();cleanup(root);}
});

test('benchmark rejects placeholders and compares only matched valid readings',async()=>{
 const root=temp();const {spawnSync}=await import('node:child_process');const {fileURLToPath}=await import('node:url');
 const runner=fileURLToPath(new URL('./benchmark/run.mjs',import.meta.url));
 const run=(...args)=>spawnSync(process.execPath,[runner,...args],{encoding:'utf8',env:{...process.env,LOCALAPPDATA:root}});
 const record=r=>{const f=path.join(root,'record.json');fs.writeFileSync(f,JSON.stringify(r));return run('record',f);};
 try{
  assert.equal(run('plan','E01').status,0);
  const t={kind:'trial',group:'g1',task_id:'E01',trial:1,accepted:true,factual_correct:true,format_correct:true,quality:90,worker_used:false,worker_accepted:false,model:'test-supervisor',reasoning:'high',evidence:'synthetic test only'};
  assert.notEqual(record({...t,model:'REPLACE',track:'A'}).status,0);
  assert.equal(record({...t,track:'A'}).status,0);
  assert.equal(record({...t,track:'C',worker_used:true,worker_accepted:true,retained_fraction:0.5}).status,0);
  const q={kind:'quota',group:'g1',window:'five_hour',model:'test-supervisor',reasoning:'high',before:10,after:20,before_time:'2027-01-01T00:00:00Z',after_time:'2027-01-01T00:10:00Z',reset_time:'2027-01-01T05:00:00Z',rounding:1,unrelated_activity:false};
  assert.equal(record({...q,track:'A'}).status,0);assert.notEqual(record({...q,track:'A'}).status,0);
  assert.notEqual(record({...q,track:'C',after:15}).status,0);
  assert.equal(record({...q,track:'C',before:20,after:25,before_time:'2027-01-01T00:10:00Z',after_time:'2027-01-01T00:20:00Z'}).status,0);
  const report=JSON.parse(run('report').stdout);assert.equal(report.quota_comparisons[0].relative_savings_percent,50);
 }finally{cleanup(root);}
});
