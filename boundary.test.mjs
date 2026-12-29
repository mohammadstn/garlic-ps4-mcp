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
 const client={health:async()=>({status:'ok',busy:false,waiting:0}),modelDetails:async()=>[{id:'Qwen3.5-9B',context_length:32768,loaded:true}],resolve:async()=> 'Qwen3.5-9B',complete:async(m)=>({data:{model:m,choices:[{message:{role:'assistant',reasoning_content:'SECRET_REASON',content:fn(++n)},finish_reason:'stop'}]},rawBytes:100,attempts:1})};
 const base=createBridge({}, {root,client});return {root,base,b:advancedBridge(base,{},root),count:()=>n,close:()=>fs.rmSync(root,{recursive:true,force:true})};
}

import {assess} from './validation.mjs';
import {boundary} from './boundary.mjs';
const question='Which input?';
for(const [label,fields,expected] of [
 ['singular',{question},[question]],
 ['scalar',{questions:question},[question]],
 ['text object',{questions:[{text:question}]},[question]],
 ['empty fallback',{questions:[],messages:[question]},[question]],
 ['messages',{messages:[question]},[question]],
 ['questions',{questions:[question]},[question]],
 ['whitespace',{questions:['  ']},[]],
 ['oversize',{questions:['x'.repeat(513)]},[]],
 ['transcript',{messages:[{role:'tool',text:question}]},[]],
 ['priority',{questions:[{question}],messages:['other']},[question]],
 ['bounded',{questions:[' A ','B','C','D','E']},['A','B','C','D']]
]){
 test('file clarification '+label,async()=>{
  const raw=JSON.stringify({type:'clarification_request',...fields,unused:'SECRET_FIELD'});
  const x=setup(()=>raw);
  try{
   const file=path.join(x.root,'fixture.cfg');fs.writeFileSync(file,'hostname DEMO');
   const api=advancedBridge(x.base,{GARLIC_INPUT_ALIASES:{lab:file}},x.root);
   const r=await api.call('ps4_file_task',{...task,file_alias:'lab'},AbortSignal.timeout(5000));
   assert.deepEqual(r.questions,expected);
   assert.equal(r.status,expected.length?'clarification_required':'invalid_clarification');
   if(!expected.length)assert.equal(r.failure_code,'invalid_clarification');
   assert.equal(x.count(),1);assert.equal(r.revision_count,0);
   assert.ok(!r.artifact&&!r.answer);
   const rows=x.base.telemetry.rows();
   const row=rows.find(r=>r.event==='request');
   assert.equal(row.answer_shape,'object');assert.equal(row.answer_bytes,Buffer.byteLength(raw));
   assert.equal(row.question_count,expected.length);
   assert.equal(row.answer_hmac,boundary(raw).answer_hmac);
   assert.doesNotMatch(JSON.stringify(rows),/SECRET_|Which input/);
   for(const f of fs.readdirSync(x.root,{recursive:true})){
     const name=path.join(x.root,f);
     if(fs.statSync(name).isFile())assert.doesNotMatch(fs.readFileSync(name,'utf8'),/SECRET_/);
   }
  }finally{x.close();}
 });
}
for(const [raw,code] of [['["EDG','incomplete_json'],['{"type": "CLARIFICA"','incomplete_json'],['[1,]','invalid_json'],['{}','schema_violation'],['[1,2]',null]]){
 test('JSON boundary '+raw,()=>assert.equal(assess(raw,task).failure_code,code));
}
test('one correction retains initial diagnostic',async()=>{
 const x=setup(n=>n===1?'["EDG':'[1,2]');
 try{
  const r=await x.b.call('ps4_submit_task',task,AbortSignal.timeout(5000));
  assert.equal(r.status,'completed');assert.equal(r.validation.first_pass_code,'incomplete_json');
  assert.equal(x.count(),2);
 }finally{x.close();}
});

test('recognized fenced clarification stops before repair',async()=>{
 const fence=String.fromCharCode(96).repeat(3);
 const x=setup(()=>fence+'json\n{"type":"clarification_request","question":"Which?"}\n'+fence);
 try{
  const r=await x.b.call('ps4_submit_task',{...task,normalization:{strip_fence:true}},AbortSignal.timeout(5000));
  assert.equal(r.status,'clarification_required');assert.equal(x.count(),1);
  assert.deepEqual(r.questions,['Which?']);
 }finally{x.close();}
});
test('aggregate file rule errors stay distinct from malformed JSON',async()=>{
 const x=setup(()=>'[1,2]');
 try{
  const file=path.join(x.root,'lab.cfg');fs.writeFileSync(file,'hostname demo');
  const b=advancedBridge(x.base,{GARLIC_INPUT_ALIASES:{lab:file}},x.root);
  const r=await b.call('ps4_file_task',{...task,file_alias:'lab',validation_rules:[{kind:'equals',path:[0],value:7}]},AbortSignal.timeout(5000));
  assert.equal(r.failure_code,'rule_violation');assert.equal(x.count(),1);
 }finally{x.close();}
});

import {canonical,sha} from './validation.mjs';
test('2.1.1 empty file clarification replay fails without inference or export',async()=>{
 const x=setup(()=>'[1,2]');
 try{
  const source='hostname DEMO',file=path.join(x.root,'demo.cfg');
  const dest=path.join(x.root,'results');fs.mkdirSync(dest);fs.writeFileSync(file,source);
  const b=advancedBridge(x.base,{GARLIC_INPUT_ALIASES:{lab:file},GARLIC_ARTIFACT_DIRS:{out:dest}},x.root);
  const chunk={...task,task_id:'T-0',output_schema:{type:'array',items:task.output_schema.items},
    validation_rules:[],artifact:false,source_facts:JSON.stringify({source,source_sha256:sha(source),
    start_byte:0,end_byte:Buffer.byteLength(source),start_line:1,end_line:1})};
  const fileName=path.join(x.root,'task-ledger',sha('R\0T-0')+'.json');
  const fixture=JSON.stringify({hash:sha(canonical(chunk)),state:'completed',expires:Date.now()+60000,
    result:{status:'clarification_required',questions:[],message_type:'CLARIFICATION_REQUEST',task_id:'T-0'}});
  fs.writeFileSync(fileName,fixture);
  const r=await b.call('ps4_file_task',{...task,file_alias:'lab',destination_alias:'out'},AbortSignal.timeout(5000));
  assert.equal(r.status,'invalid_clarification');assert.equal(x.count(),0);
  assert.deepEqual(fs.readdirSync(dest),[]);assert.equal(fs.readFileSync(fileName,'utf8'),fixture);
 }finally{x.close();}
});
