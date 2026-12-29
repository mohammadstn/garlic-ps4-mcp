import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createBridge} from './bridge.mjs';
import {advancedBridge} from './advanced.mjs';
import {recommend} from './economics.mjs';
const task={task_id:'T',task_type:'structured_extraction',objective:'Extract',constraints:['Grounded'],acceptance_criteria:['Valid JSON'],output_schema:{type:'array',minItems:2,items:{type:'integer'}}};
function setup(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-review-'));let n=0;
 const client={health:async()=>({status:'ok',busy:false,waiting:0}),modelDetails:async()=>[{id:'Qwen3.5-9B',context_length:32768,loaded:true}],resolve:async()=> 'Qwen3.5-9B',complete:async(m)=>({data:{model:m,choices:[{message:{role:'assistant',content:fn(++n)},finish_reason:'stop'}]},rawBytes:100,attempts:1})};
 const base=createBridge({}, {root,client});return {root,base,b:advancedBridge(base,{},root),count:()=>n,close:()=>fs.rmSync(root,{recursive:true,force:true})};
}
const sig=()=>AbortSignal.timeout(5000);
test('advanced options cannot bypass schema validation',async()=>{
 const x=setup(()=>'[]');
 try{for(const a of [{output_schema:false},{output_schema:null},{output_schema:undefined},{validation_rules:[]},{normalization:{}}]){
 await assert.rejects(x.b.call('ps4_submit_task',{...task,output_schema:undefined,...a},sig()));
 }assert.equal(x.count(),0);
 }finally{x.close();}
});
test('worker clarification bypasses repair and deliverable validation',async()=>{
 const x=setup(()=>'{"type":"CLARIFICATION_REQUEST","questions":["Which input?"]}');
 try{const r=await x.b.call('ps4_submit_task',task,sig());assert.equal(r.status,'clarification_required');assert.equal(r.message_type,'CLARIFICATION_REQUEST');assert.equal(x.count(),1);
 }finally{x.close();}
});
test('two chunks share one correction allowance',async()=>{
 const x=setup(n=>n===2?'[1]':'["bad"]'),f=path.join(x.root,'data.log');fs.writeFileSync(f,('x'.repeat(200)+'\n').repeat(2));
 try{const b=advancedBridge(x.base,{GARLIC_INPUT_ALIASES:{sample:f}},x.root);
 const r=await b.call('ps4_file_task',{...task,run_id:'R',file_alias:'sample',chunk_bytes:256},sig());
 assert.equal(r.status,'chunk_failed');assert.equal(r.revision_count,1);assert.equal(x.count(),3);
 }finally{x.close();}
});
test('routing declines low observed acceptance',()=>{
 const r=recommend({profile:{model:'qwen9b',thinking:false},task_type:'x',loaded_model:'m',requested_model:'m',benefit_ms:10000,coordination_ms:1,worker_ms:10,stats:[{task_type:'x',route_model:'qwen9b',thinking:false,sample_size:20,acceptance_rate:0.2,revision_rate:0.7}]});
 assert.equal(r.decision,'supervisor');assert.equal(r.measured_savings,null);
});
