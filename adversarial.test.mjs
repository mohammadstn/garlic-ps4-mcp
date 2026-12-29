import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createBridge} from './bridge.mjs';
import {advancedBridge} from './advanced.mjs';
import {readAlias} from './files.mjs';
import {InferenceQueue} from './queue.mjs';
const schema={type:'array',minItems:2,items:{type:'integer'},uniqueItems:true};
const task={task_id:'A',task_type:'structured_extraction',objective:'Extract',relevant_context:'Preserve this context',constraints:['Use only source'],acceptance_criteria:['Valid array'],output_schema:schema,normalization:{strip_fence:true}};
function setup(answer){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-adv-')),calls=[];
 const client={health:async()=>({status:'ok',busy:false,waiting:0}),modelDetails:async()=>[{id:'Qwen3.5-9B',context_length:32768,loaded:true}],resolve:async()=> 'Qwen3.5-9B',complete:async(m,messages)=>{calls.push(messages);return {data:{model:m,choices:[{message:{role:'assistant',content:answer(calls.length)},finish_reason:'stop'}]},rawBytes:100,attempts:1};}};
 const base=createBridge({}, {root,client});return {root,calls,base,b:advancedBridge(base,{},root),close:()=>fs.rmSync(root,{recursive:true,force:true})};
}
const sig=()=>AbortSignal.timeout(5000);
test('validated normalized output can be accepted and invalid output cannot',async()=>{
 const fence=String.fromCharCode(96).repeat(3);
 const x=setup(n=>n===1?'[1,1]':fence+'json\n[1,2]\n'+fence);
 try{const r=await x.b.call('ps4_submit_task',{...task,run_id:'R'},sig());
 assert.equal(r.status,'completed');assert.equal(r.answer,'[1,2]');assert.equal(r.revision_count,1);
 const rows=x.base.telemetry.rows().filter(r=>r.event==='request');assert.equal(rows[0].status,'validation_failed');assert.equal(rows[1].revision_of,rows[0].attempt_id);
 assert.ok(JSON.stringify(x.calls[1]).includes('Preserve this context'));
 await assert.rejects(()=>x.base.call('ps4_telemetry',{review:{task_id:'A',attempt_id:rows[0].attempt_id,verdict:'accepted'}},sig()));
 const review=await x.base.call('ps4_telemetry',{review:{task_id:'A',attempt_id:rows[1].attempt_id,verdict:'accepted'}},sig());assert.equal(review.recorded,true);
 const ledger=fs.readFileSync(path.join(x.root,'task-ledger',fs.readdirSync(path.join(x.root,'task-ledger'))[0]),'utf8');assert.ok(!ledger.includes('Preserve this context'));assert.ok(!ledger.includes('"answer":'));
 }finally{x.close();}
});
test('file constraints apply after merge and share one repair',async()=>{
 const x=setup(n=>n===1?'[1,1]':'[1]');
 const file=path.join(x.root,'a.log');fs.writeFileSync(file,('x'.repeat(200)+'\n').repeat(3));
 try{const b=advancedBridge(x.base,{GARLIC_INPUT_ALIASES:{a:file}},x.root);
 const r=await b.call('ps4_file_task',{...task,run_id:'R',file_alias:'a',chunk_bytes:256},sig());
 assert.equal(r.status,'validation_failed');assert.equal(r.revision_count,0);assert.equal(x.calls.length,3);
 }finally{x.close();}
});
test('credential forms and BOM offsets',()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-secret-')),f=path.join(d,'a.cfg');
 try{for(const v of ['enable secret 5 abc','snmp-server community public','{"password":"abc"}','username admin password 7 abc']){
 fs.writeFileSync(f,v);
 assert.throws(()=>readAlias({a:f},'a'));
 }fs.writeFileSync(f,Buffer.from([0xef,0xbb,0xbf,0x61]));const r=readAlias({a:f},'a');assert.equal(Buffer.byteLength(r.text),4);
 }finally{fs.rmSync(d,{recursive:true,force:true});}
});
test('recovery rejects malformed ticket paths without touching lock',async()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-lock-')),q=new InferenceQueue(d);
 try{fs.mkdirSync(q.lock);fs.writeFileSync(path.join(q.lock,'owner.json'),JSON.stringify({pid:99999999,ticket:'../victim',state:'active'}));
 await assert.rejects(q.recover({health:async()=>({busy:false,waiting:0})},sig()),/ticket/);assert.ok(fs.existsSync(q.lock));
 }finally{fs.rmSync(d,{recursive:true,force:true});}
});
