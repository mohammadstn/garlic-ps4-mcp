import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createBridge} from './bridge.mjs';
import {advancedBridge} from './advanced.mjs';
import {checkSchema,validateValue,validateRules,normalize,assess} from './validation.mjs';
import {readAlias,chunks,exportAlias} from './files.mjs';
import {privateBase} from './security.mjs';
import {budget} from './sizing.mjs';
import {recommend} from './economics.mjs';
import {InferenceQueue} from './queue.mjs';
import {loadConfig} from './config.mjs';
const schema={type:'array',items:{type:'object',properties:{name:{type:'string',minLength:1},n:{type:'integer',minimum:0}},required:['name','n'],additionalProperties:false},maxItems:20};
const task={task_id:'T1',task_type:'structured_extraction',objective:'Extract records',constraints:['Use source only'],acceptance_criteria:['Conform to schema'],output_schema:schema,normalization:{strip_fence:true}};
const sig=()=>AbortSignal.timeout(5000);
const reply=(m,content)=>({data:{model:m,choices:[{message:{role:'assistant',content,reasoning_content:'private'},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5,completion_tokens_details:{reasoning_tokens:2}}},attempts:1,rawBytes:100,loadingDelayMs:0});
function setup(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-v21-'));let calls=[];
 const client={health:async()=>({status:'ok',busy:false,waiting:0}),models:async()=>['Qwen3.5-9B'],modelDetails:async()=>[{id:'Qwen3.5-9B',context_length:32768,loaded:true}],resolve:async()=> 'Qwen3.5-9B',complete:async(...args)=>{calls.push(args);return reply(args[0],fn(args,calls.length));}};
 const base=createBridge({}, {root,client});return {root,client,base,bridge:advancedBridge(base,{},root),calls,close:()=>fs.rmSync(root,{recursive:true,force:true})};
}
test('schema validates nested types, required, extras, ranges and uniqueness',()=>{
 assert.deepEqual(validateValue(schema,[{name:'a',n:1}]),[]);
 assert.ok(validateValue(schema,[{name:'',n:-1,other:1},{}]).length>=4);
 assert.throws(()=>checkSchema({type:'string',pattern:'.*'}));
 assert.throws(()=>checkSchema({type:'object',properties:{}}));
 assert.ok(validateValue({type:'array',items:{type:'integer'},uniqueItems:true},[1,1]).length);
 assert.ok(validateRules([{n:2},{n:1}],[{kind:'sorted',path:[],field:'n'}]).length);
});
test('normalization preserves semantics and records hashes',()=>{
 const raw='\`\`\`json\r\n[{"name":"a","n":1}]\r\n\`\`\`';
 const n=normalize(raw,{strip_fence:true,lf:true});assert.equal(n.value,'[{"name":"a","n":1}]');assert.notEqual(n.raw_sha256,n.normalized_sha256);
 assert.equal(normalize('a  b',{strip_fence:true}).value,'a  b');
 assert.equal(normalize('{"result":[1]}',{unwrap_key:'result'}).value,'[1]');
 assert.ok(assess('not json',task).errors.length);
});
test('one targeted correction, artifact integrity and durable deduplication',async()=>{
 const x=setup((_,n)=>n===1?'[{"name":"a","n":-1}]':'[{"name":"a","n":1}]');
 try{const a={...task,run_id:'R1',artifact:true};const r=await x.bridge.call('ps4_submit_task',a,sig());
 assert.equal(r.status,'completed');assert.equal(r.revision_count,1);assert.equal(x.calls.length,2);
 assert.ok(JSON.stringify(x.calls[1][1]).includes('number out of range'));assert.ok(!JSON.stringify(r).includes('private'));
 assert.equal(x.base.artifacts.get(r.artifact.id).answer,'[{"name":"a","n":1}]');
 assert.equal((await x.bridge.call('ps4_submit_task',a,sig())).deduplicated,true);assert.equal(x.calls.length,2);
 await assert.rejects(x.bridge.call('ps4_submit_task',{...a,objective:'different'},sig()),/Duplicate/);
 }finally{x.close();}
});
test('invalid output cannot loop and missing identity is unverified',async()=>{
 const x=setup(()=>'[{"name":"a","n":-1}]');
 try{const r=await x.bridge.call('ps4_submit_task',task,sig());assert.equal(r.status,'validation_failed');assert.equal(x.calls.length,2);
 x.client.complete=async()=>reply(undefined,'[]');const u=await x.bridge.call('ps4_submit_task',task,sig());assert.equal(u.status,'model_unverified');
 }finally{x.close();}
});
test('batch validates dependencies before any inference and orders sequentially',async()=>{
 const x=setup(()=>'[]');
 try{await assert.rejects(x.bridge.call('ps4_submit_batch',{run_id:'R',tasks:[{...task,depends_on:['missing']}]},sig()));assert.equal(x.calls.length,0);
 const r=await x.bridge.call('ps4_submit_batch',{run_id:'R',tasks:[{...task,task_id:'B',depends_on:['A']},{...task,task_id:'A'}]},sig());
 assert.deepEqual(r.execution_order,['A','B']);assert.ok(r.results.every(y=>y.status==='completed'));
 }finally{x.close();}
});
test('authorized files, bounded chunks, credentials and destinations',()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-files-')),f=path.join(d,'sample.log');
 try{fs.writeFileSync(f,'one\ntwo\n');assert.equal(readAlias({ok:f},'ok').bytes,8);
 assert.throws(()=>readAlias({ok:f},'../ok'));assert.throws(()=>readAlias({ok:f},'ok',3));
 const bin=path.join(d,'bad.txt');fs.writeFileSync(bin,Buffer.from([0,1]));assert.throws(()=>readAlias({bad:bin},'bad'));
 fs.writeFileSync(f,'password=supersecretvalue');assert.throws(()=>readAlias({ok:f},'ok'),/credential/);
 fs.writeFileSync(f,'clean');const link=path.join(d,'hard.log');fs.linkSync(f,link);assert.throws(()=>readAlias({ok:f},'ok'));fs.unlinkSync(link);
 const sym=path.join(d,'link.log');try{fs.symlinkSync(f,sym,'file');assert.throws(()=>readAlias({s:sym},'s'));}catch(e){if(!['EPERM','EACCES','UNKNOWN'].includes(e.code))throw e;}
 const parts=chunks(('x'.repeat(200)+'\n').repeat(3),256);assert.equal(parts.length,3);assert.equal(parts[1].start_byte,201);
 assert.throws(()=>chunks('x'.repeat(300),256));assert.throws(()=>exportAlias({},'bad','x'));
 assert.equal(exportAlias({out:d},'out','{}').bytes,2);
 }finally{fs.rmSync(d,{recursive:true,force:true});}
});
test('file task processes source locally and returns compact provenance',async()=>{
 const x=setup(()=>'[{"name":"x","n":1}]');const f=path.join(x.root,'sample.log');fs.writeFileSync(f,('x'.repeat(200)+'\n').repeat(2));
 try{const b=advancedBridge(x.base,{GARLIC_INPUT_ALIASES:{log:f}},x.root);
 const r=await b.call('ps4_file_task',{...task,run_id:'F1',file_alias:'log',chunk_bytes:256},sig());
 assert.equal(r.status,'completed');assert.equal(r.chunks,2);assert.equal(r.results_count,2);assert.equal(r.source_bytes,402);
 assert.ok(!JSON.stringify(r).includes('x'.repeat(100)));
 }finally{x.close();}
});
test('network configuration, context estimation and economic uncertainty',()=>{
 assert.ok(privateBase('http://127.0.0.1:8080'));for(const u of ['http://example.com','http://user@127.0.0.1','http://8.8.8.8','http://127.0.0.1/path'])assert.throws(()=>privateBase(u));
 assert.equal(budget([{role:'user',content:'x'.repeat(9000)}]).ok,false);
 assert.equal(recommend({profile:{model:'qwen9b'},task_type:'x',benefit_ms:100}).decision,'review');
 assert.equal(recommend({profile:{model:'supervisor'}}).decision,'supervisor');
 assert.throws(()=>loadConfig({env:{GARLIC_RETRIES:'-1'},file:path.join(os.tmpdir(),'missing-garlic-config'),file21:path.join(os.tmpdir(),'missing-garlic-config21')}));
});
test('orphan recovery requires dead owner and idle console; uncertain remains blocked',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-q-')),q=new InferenceQueue(root,{pollMs:5});
 try{fs.mkdirSync(q.lock);fs.writeFileSync(path.join(q.lock,'owner.json'),JSON.stringify({pid:99999999,ticket:'0000000000000001-00000000-0000-4000-8000-000000000001.json',state:'active'}));
 await q.recover({health:async()=>({busy:true,waiting:0})},sig());assert.ok(fs.existsSync(q.lock));
 await q.recover({health:async()=>({busy:false,waiting:0})},sig());assert.ok(!fs.existsSync(q.lock));
 fs.mkdirSync(q.lock);fs.writeFileSync(path.join(q.lock,'owner.json'),JSON.stringify({pid:99999999,ticket:'0000000000000001-00000000-0000-4000-8000-000000000001.json',state:'uncertain'}));
 await q.recover({health:async()=>({busy:false,waiting:0})},sig());assert.ok(fs.existsSync(q.lock));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
