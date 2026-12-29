import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {doctor} from './doctor.mjs'
import {dashboard,history} from './dashboard.mjs'
import {loadPresets,expand} from './presets.mjs'
function temp(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-qa-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 return root
}
async function listen(t,s){
 s.listen(0,'127.0.0.1');await once(s,'listening')
 t.after(()=>s.close())
 return 'http://127.0.0.1:'+s.address().port
}
test('Doctor probes only read endpoints and suppresses arbitrary content',async t=>{
 const seen=[]
 const url=await listen(t,http.createServer((q,r)=>{
  seen.push([q.method,q.url])
  r.end(JSON.stringify(q.url==='/health'?{busy:false,waiting:0,status:'ok',extra:'private'}:{data:[{id:'Qwen3.5-9B',loaded:true,context_length:8192},{id:'private'}]}))
 }))
 const result=await doctor({root:temp(t),config:()=>({GARLIC_BASE_URL:url,GARLIC_API_KEY:'private'})})
 assert.equal(result.context,8192);assert.equal(result.connected,true)
 assert.doesNotMatch(JSON.stringify(result),/private|127\.0/)
 assert.deepEqual(seen,[['GET','/health'],['GET','/v1/models']])
})
test('Doctor offline, invalid and missing settings',async t=>{
 const root=temp(t)
 const s=http.createServer(),url=await listen(t,s)
 await new Promise(resolve=>s.close(resolve))
 for(const base of [undefined,'https://example.org',url]){
  const r=await doctor({root,config:()=>({GARLIC_BASE_URL:base})})
  assert.equal(r.connected,false)
  assert.equal(r.checks.find(c=>c.item==='/health').status,base===url?'FAIL':'UNKNOWN')
 }
 assert.deepEqual(fs.readdirSync(root),[])
})
test('Authentication rejection is explicit',async t=>{
 const url=await listen(t,http.createServer((q,r)=>{r.writeHead(401);r.end('secret-token')}))
 const r=await doctor({root:temp(t),config:()=>({GARLIC_BASE_URL:url})})
 assert.equal(r.checks.find(c=>c.item==='Authentication').status,'FAIL')
 assert.doesNotMatch(JSON.stringify(r),/secret-token/)
})
test('Dashboard loopback, fixed routes, foreign hosts, origins, caching and no writes',async t=>{
 const root=temp(t);let calls=0
 const s=dashboard({root,probe:async()=>{calls++;return {connected:false}}})
 const url=await listen(t,s)
 assert.equal(s.address().address,'127.0.0.1')
 const r=await fetch(url);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/)
 assert.doesNotMatch(await (await fetch(url+'/app.js')).text(),/innerHTML|outerHTML|document.write|insertAdjacentHTML/)
 assert.equal((await fetch(url+'/snapshot',{headers:{Origin:'https://example.org'}})).status,403)
 assert.equal(await new Promise(resolve=>http.get(url+'/snapshot',{headers:{Host:'example.org'}},res=>{res.resume();resolve(res.statusCode)})),403)
 assert.equal((await fetch(url+'/server.mjs')).status,404)
 assert.equal((await fetch(url+'/snapshot',{method:'POST'})).status,403)
 await Promise.all([1,2].map(()=>fetch(url+'/snapshot')))
 assert.equal(calls,1);assert.deepEqual(fs.readdirSync(root),[])
})
test('Telemetry masks identifiers and ignores HTML, prompts, arbitrary fields and malformed lines',t=>{
 const root=temp(t)
 fs.writeFileSync(path.join(root,'telemetry.jsonl'),'bad\n'+JSON.stringify({event:'request',task_id:'private',task_type:'<script>',model:'private',prompt:'private',status:'completed',prompt_tokens:20,cached_tokens:5,attempts:2}))
 const h=history(root)
 assert.equal(h.rate,25);assert.equal(h.retries,1);assert.equal(h.partial,true)
 assert.equal(h.reasoning,null);assert.doesNotMatch(JSON.stringify(h),/private|script>/)
})
test('Preset config, scope, explicit false, schema enforcement and legacy identity',async t=>{
 const f=path.join(temp(t),'local.json')
 assert.equal(Object.keys(loadPresets(f)).length,8)
 for(const x of [{auto:{allow_supervisor_override:true}},{custom:{max_tokens:-1}},{bad:{}}]){
  fs.writeFileSync(f,JSON.stringify(x));assert.throws(()=>loadPresets(f))
 }
 const a={task_id:'X'},b={routing:{profiles:{code_generation:{}}}}
 assert.equal(await expand(a,b),a)
 await assert.rejects(expand({preset:'constructor'},b))
 await assert.rejects(expand({preset:'structured_json'},b))
 assert.deepEqual(await expand({task_type:'code_generation',preset:'coding_worker',thinking:false,model:'bonsai27b',max_tokens:256,session_id:'s'},b),{task_type:'code_generation',thinking:false,model:'bonsai27b',max_tokens:256,session_id:'s',output_format:'code'})
})
test('Stdio discovery and Doctor survive malformed configuration',async t=>{
 const root=temp(t)
 fs.mkdirSync(path.join(root,'GarlicPS4'))
 fs.writeFileSync(path.join(root,'GarlicPS4','config.json'),'bad-secret')
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,LOCALAPPDATA:root}})
 t.after(()=>child.kill())
 const it=createInterface({input:child.stdout})[Symbol.asyncIterator]()
 async function send(method,params){
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method,params})+'\n')
  return JSON.parse((await it.next()).value).result
 }
 assert.equal((await send('initialize')).serverInfo.version,'2.2.0')
 assert.equal((await send('tools/list')).tools.length,17)
 const diag=await send('tools/call',{name:'ps4_doctor'})
 assert.equal(JSON.parse(diag.content[0].text).checks.find(c=>c.item==='MCP bridge').status,'FAIL');assert.doesNotMatch(diag.content[0].text,/bad-secret/)
 const p=await send('tools/call',{name:'ps4_list_presets'})
 assert.equal(Object.keys(JSON.parse(p.content[0].text).presets).length,8)
 child.stdin.end();await once(child,'exit')
})
import {createBridge} from './bridge.mjs'
import {advancedBridge} from './advanced.mjs'
import {route} from './routing.mjs'
test('Presets cannot bypass protected or unknown task types, legacy routing still works',async t=>{
 const root=temp(t),calls=[]
 const client={
  resolve:async size=>{calls.push(size);return 'Qwen3.5-9B'},
  health:async()=>({busy:false,waiting:0}),
  modelDetails:async()=>{calls.push('discover');return [{id:'Qwen3.5-9B',loaded:true,context_length:32768}]},
  complete:async(model,messages,max,thinking)=>{
   calls.push([max,thinking])
   return {data:{model,choices:[{message:{role:'assistant',content:'ok'},finish_reason:'stop'}]},attempts:1,rawBytes:50}
  }
 }
 const b=advancedBridge(createBridge({},{root,client}),{},root)
 const a={task_id:'X',task_type:'simple_extraction',objective:'Label',constraints:['Short'],acceptance_criteria:['One label']}
 const submit=args=>b.call('ps4_submit_task',{...a,...args},AbortSignal.timeout(3000))
 for(const task_type of ['constructor','__proto__','toString']){
  assert.throws(()=>route(b.routing,task_type,{model:'qwen9b',max_tokens:5,thinking:false}),/Unknown task type/)
  await assert.rejects(submit({task_type,preset:'auto'}),/Unknown task type/)
 }
 assert.equal((await submit({task_type:'security',preset:'fast_extraction'})).status,'blocked')
 assert.deepEqual(calls,[])
 assert.equal((await submit({})).status,'completed')
 assert.deepEqual(calls.at(-1),[2048,false])
 assert.equal((await submit({preset:'coding_worker',max_tokens:256})).status,'completed')
 assert.deepEqual(calls.at(-1),[256,true])
})
