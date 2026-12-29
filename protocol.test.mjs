import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createBridge} from './bridge.mjs';
import {advancedBridge} from './advanced.mjs';
const task={run_id:'R',task_id:'T',task_type:'structured_extraction',objective:'Extract',constraints:['Grounded'],acceptance_criteria:['Valid array'],output_schema:{type:'array',minItems:2,items:{type:'integer'}}};
function setup(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-proto-'));let n=0;
 const client={health:async()=>({status:'ok',busy:false,waiting:0}),modelDetails:async()=>[{id:'Qwen3.5-9B',context_length:32768,loaded:true}],resolve:async()=> 'Qwen3.5-9B',complete:async(m)=>({data:{model:m,choices:[{message:{role:'assistant',content:fn(++n)},finish_reason:'stop'}]},rawBytes:100,attempts:1})};
 const base=createBridge({}, {root,client});return {root,base,b:advancedBridge(base,{},root),count:()=>n,close:()=>fs.rmSync(root,{recursive:true,force:true})};
}
test('mixed-case clarification stops file processing before correction or export',async()=>{
 const x=setup(n=>n===1?'[1]':'{"type":" CLARification_REQUEST ","messages":["Which mapping?"]}');
 const f=path.join(x.root,'sample.log');fs.writeFileSync(f,('x'.repeat(200)+'\n').repeat(3));
 try{const b=advancedBridge(x.base,{GARLIC_INPUT_ALIASES:{s:f}},x.root);
 const r=await b.call('ps4_file_task',{...task,file_alias:'s',chunk_bytes:256},AbortSignal.timeout(5000));
 assert.equal(r.status,'clarification_required');assert.equal(r.chunk,1);assert.equal(r.revision_count,0);assert.equal(r.message_type,'CLARIFICATION_REQUEST');assert.deepEqual(r.questions,['Which mapping?']);assert.equal(r.completed_chunks.length,1);assert.equal(x.count(),2);assert.ok(!Object.hasOwn(r,'destination'));
 const events=x.base.telemetry.rows().filter(y=>y.event==='request');assert.equal(events[1].status,'clarification_required');
 }finally{x.close();}
});
test('unknown worker type still requires schema validation',async()=>{
 const x=setup(()=>'{"type":"other","data":[1,2]}');
 try{const r=await x.b.call('ps4_submit_task',task,AbortSignal.timeout(5000));assert.equal(r.status,'validation_failed');assert.equal(x.count(),2);}
 finally{x.close();}
});
