import {expand} from './presets.mjs';
import {clarification} from './boundary.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {canonical,sha,checkSchema,assess,validateValue,validateRules} from './validation.mjs';
import {readAlias,chunks,exportAlias} from './files.mjs';
import {dataRoot} from './storage.mjs';
import {route,matrixStats} from './routing.mjs';
import {recommend} from './economics.mjs';
export {budget} from './sizing.mjs';
const ident=x=>{if(typeof x!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(x))throw Error('Invalid identifier');return x;};
function verify(a,profiles){
 ident(a.task_id);
 if(!Object.hasOwn(profiles,a.task_type)||typeof a.objective!=='string'||!a.objective.length||a.objective.length>12000)throw Error('Invalid task contract');
 for(const k of ['constraints','acceptance_criteria'])if(!Array.isArray(a[k])||!a[k].length||a[k].length>32||a[k].some(x=>typeof x!=='string'||!x.length||x.length>2000))throw Error('Invalid task contract');
 if(Object.hasOwn(a,'output_schema'))checkSchema(a.output_schema);
 if(!Object.hasOwn(a,'output_schema')&&(Object.hasOwn(a,'validation_rules')||Object.hasOwn(a,'normalization')))throw Error('Advanced validation requires a schema');
 if(a.validation_rules?.length){if(!a.output_schema)throw Error('Rules require schema');validateRules(null,a.validation_rules);}
 const n=a.normalization;if(n&&(Object.keys(n).some(k=>!['strip_fence','lf','unwrap_key'].includes(k))||['strip_fence','lf'].some(k=>n[k]!==undefined&&typeof n[k]!=='boolean')||(n.unwrap_key!==undefined&&!/^[A-Za-z0-9_-]{1,64}$/.test(n.unwrap_key))))throw Error('Invalid normalization');
 if(a.max_tokens!==undefined&&(!Number.isInteger(a.max_tokens)||a.max_tokens<1||a.max_tokens>16384))throw Error('Invalid task budget');
 if(a.model!==undefined&&!['qwen9b','bonsai27b'].includes(a.model))throw Error('Invalid task model');
 if(a.thinking!==undefined&&typeof a.thinking!=='boolean')throw Error('Invalid thinking mode');
 if(a.run_id)ident(a.run_id);if(a.experiment_id)ident(a.experiment_id);if(a.track_id)ident(a.track_id);
}
function workerArgs(a){
 const keys=['task_id','task_type','objective','relevant_context','source_facts','constraints','acceptance_criteria','output_format','session_id','model','thinking','max_tokens','allow_supervisor_override','diagnostics','run_id','experiment_id','track_id','output_schema','validation_rules','normalization'];
 return Object.fromEntries(keys.filter(k=>a[k]!==undefined).map(k=>[k,a[k]]));
}
export function advancedBridge(base,cfg={},root=dataRoot()){
 const ledger=path.join(root,'task-ledger');fs.mkdirSync(ledger,{recursive:true,mode:0o700});
 const verifyTask=a=>verify(a,base.routing.profiles);
 async function one(a,signal,repair={remaining:1}){
  verifyTask(a);
  if(!a.output_schema)return base.call('ps4_submit_task',workerArgs(a),signal);
  let ledgerFile,hash;
  if(a.run_id){
   hash=sha(canonical(a));ledgerFile=path.join(ledger,sha(a.run_id+'\0'+a.task_id)+'.json');
   try{
    if(fs.readdirSync(ledger).length>=2048&&!fs.existsSync(ledgerFile))throw Error('Task ledger capacity reached');
    fs.writeFileSync(ledgerFile,JSON.stringify({hash,state:'started',created:Date.now()}),{flag:'wx',mode:0o600});
   }catch(e){
    if(e.code!=='EEXIST')throw e;
    const old=JSON.parse(fs.readFileSync(ledgerFile,'utf8'));
    if(old.hash!==hash||old.state!=='completed'||Date.now()>old.expires)throw Error('Duplicate task requires operator review');
    const result={...old.result,deduplicated:true};
    // Older ledgers may contain empty or whitespace-only questions.
    if(result.status==='clarification_required'){
      const {questions}=clarification(result);
      const status=questions.length?'clarification_required':'invalid_clarification';
      return {task_id:a.task_id,attempt_id:result.attempt_id,deduplicated:true,
        status,message_type:'CLARIFICATION_REQUEST',questions,
        ...(!questions.length?{failure_code:status}:{})};
    }
    if(result.artifact){const stored=base.artifacts.get(result.artifact.id);if(!a.artifact)result.answer=stored.answer;}
    return result;
   }
  }
  const args=workerArgs(a);args.output_format='json';args.artifact=false;
  const data=a.source_facts??null;
  args.source_facts=JSON.stringify({data,output_schema:a.output_schema});
  let result,first,checked,revision=0,rawMeta=null,normalizedMeta=null,previous;
  for(;;){
   result=await base.call('ps4_submit_task',args,signal);
   if(!['completed','validation_failed'].includes(result.status)||typeof result.answer!=='string')break;
   const raw=result.answer;checked=assess(raw,a);
   if(!first)first={failure_code:checked.failure_code,errors:checked.errors,normalization:checked.log};
   rawMeta=base.artifacts.put(raw,{task_id:a.task_id,attempt_id:result.attempt_id,kind:'raw'});
   normalizedMeta=base.artifacts.put(checked.value,{task_id:a.task_id,attempt_id:result.attempt_id,kind:'normalized'});
   if(!checked.errors.length||repair.remaining<=0)break;
   repair.remaining--;revision++;previous=result.attempt_id;
   args._revision_of=previous;
   args.source_facts=JSON.stringify({data,output_schema:a.output_schema,previous_answer:raw.slice(0,12000),answer_excerpt_truncated:raw.length>12000,validation_errors:checked.errors});
  }
  if(checked&&['completed','validation_failed'].includes(result.status)){
   result={...result,status:checked.errors.length?'validation_failed':'completed',validation:{accepted:!checked.errors.length,errors:checked.errors,failure_code:checked.failure_code,first_pass_code:first.failure_code,first_pass_errors:first.errors,normalization:checked.log,raw_sha256:checked.raw_sha256,normalized_sha256:checked.normalized_sha256},revision_count:revision,raw_artifact:rawMeta,artifact:normalizedMeta};
   if(a.artifact)delete result.answer;else result.answer=checked.value;
   base.telemetry.add({event:'validation',task_id:a.task_id,run_id:a.run_id,attempt_id:result.attempt_id,status:result.status,revision_count:revision,normalization_count:checked.log.length});
  }
  if(ledgerFile){
   const stored={...result};delete stored.answer;
   const tmp=ledgerFile+'.'+randomUUID()+'.tmp';
   try{fs.writeFileSync(tmp,JSON.stringify({hash,state:'completed',expires:Date.now()+(cfg.GARLIC_ARTIFACT_TTL_HOURS??168)*3600000,result:stored}),{mode:0o600,flag:'wx'});fs.renameSync(tmp,ledgerFile);}finally{fs.rmSync(tmp,{force:true});}
  }
  return result;
 }
 async function batch(a,signal){
  ident(a.run_id);const tasks=a.tasks,limit=cfg.GARLIC_BATCH_MAX??8;
  if(!Array.isArray(tasks)||!tasks.length||tasks.length>limit)throw Error('Invalid batch size');
  const byId=new Map();
  for(const t of tasks){verifyTask(t);if(!t.output_schema)throw Error('Batch requires output schemas');if(byId.has(t.task_id))throw Error('Duplicate task ID');if(t.run_id&&t.run_id!==a.run_id)throw Error('Run ID mismatch');if(t.depends_on!==undefined&&(!Array.isArray(t.depends_on)||t.depends_on.length>limit))throw Error('Invalid dependencies');byId.set(t.task_id,t);}
  const pending=new Set(byId.keys()),done=new Map(),order=[];
  for(const t of tasks)for(const d of t.depends_on??[])if(!byId.has(d)||d===t.task_id)throw Error('Invalid dependency');
  let last;
  while(pending.size){const ready=[...pending].filter(k=>(byId.get(k).depends_on??[]).every(d=>!pending.has(d)));if(!ready.length)throw Error('Dependency cycle');
   const key=ready.find(k=>byId.get(k).model===last&&last!==undefined)??ready[0];order.push(key);pending.delete(key);last=byId.get(key).model;}
  for(const k of order){const t=byId.get(k);if(signal.aborted){done.set(k,{task_id:k,status:'cancelled'});continue;}
   if((t.depends_on??[]).some(d=>done.get(d)?.status!=='completed')){done.set(k,{task_id:k,status:'dependency_blocked'});continue;}
   const {depends_on,...contract}=t;
   try{done.set(k,await one({...contract,run_id:a.run_id},signal));}catch{done.set(k,{task_id:k,status:'error'});}
  }
  return {run_id:a.run_id,execution_order:order,results:tasks.map(t=>done.get(t.task_id)),mode:'sequential'};
 }
 async function file(a,signal){
  ident(a.run_id);verifyTask(a);
  if(a.output_schema?.type!=='array')throw Error('File tasks require an array schema');
  if(a.destination_alias&&!Object.hasOwn(cfg.GARLIC_ARTIFACT_DIRS??{},a.destination_alias))throw Error('Unknown artifact destination');
  const input=readAlias(cfg.GARLIC_INPUT_ALIASES,a.file_alias,cfg.GARLIC_INPUT_MAX_BYTES??262144);
  const parts=chunks(input.text,a.chunk_bytes??4000,16),values=[],provenance=[],repair={remaining:1};
  if(!parts.length)throw Error('Empty input');
  for(const [i,part] of parts.entries()){
   if(signal.aborted)throw Error('Request cancelled or timed out');
   const {file_alias,chunk_bytes,destination_alias,...rest}=a;
   const task={...rest,task_id:ident(a.task_id.slice(0,53)+'-'+i),output_schema:{type:'array',items:a.output_schema.items},validation_rules:[],run_id:a.run_id,artifact:false,source_facts:JSON.stringify({source:part.text,source_sha256:input.sha256,start_byte:part.start_byte,end_byte:part.end_byte,start_line:part.start_line,end_line:part.end_line})};
   const r=await one(task,signal,repair);
   if(['clarification_required','invalid_clarification'].includes(r.status))return {task_id:a.task_id,status:r.status,failure_code:r.failure_code,message_type:'CLARIFICATION_REQUEST',questions:(r.questions??[]).slice(0,4),chunk:i,completed_chunks:provenance,source_sha256:input.sha256,revision_count:1-repair.remaining};
   if(r.status!=='completed')return {task_id:a.task_id,status:'chunk_failed',failure_code:r.failure_code??r.status,failed_chunk:i,completed_chunks:provenance,source_sha256:input.sha256,revision_count:1-repair.remaining};
   values.push(...JSON.parse(r.answer));provenance.push({chunk:i,start_byte:part.start_byte,end_byte:part.end_byte,start_line:part.start_line,end_line:part.end_line,artifact:r.artifact});
  }
  const shape=validateValue(a.output_schema,values);
  const errors=[...shape,...validateRules(values,a.validation_rules??[])];
  if(errors.length)return {task_id:a.task_id,status:'validation_failed',failure_code:shape.length?'schema_violation':'rule_violation',errors,revision_count:1-repair.remaining};
  const content=JSON.stringify({source_sha256:input.sha256,provenance,results:values});
  const artifact=base.artifacts.put(content,{task_id:a.task_id,kind:'file_result'});
  const destination=a.destination_alias?exportAlias(cfg.GARLIC_ARTIFACT_DIRS,a.destination_alias,content):null;
  base.telemetry.add({event:'file',task_id:a.task_id,run_id:a.run_id,source_bytes:input.bytes,artifact_bytes:artifact.bytes,chunk_count:parts.length});
  return {task_id:a.task_id,status:'completed',source_bytes:input.bytes,artifact,results_count:values.length,chunks:parts.length,revision_count:1-repair.remaining,destination};
 }
 async function call(name,a,signal){
  if(name==='ps4_route_task'){
   const profile=route(base.routing,a.task_type,{},matrixStats(base.telemetry));
   if(profile.model==='supervisor')return recommend({profile});
   const details=await base.client.modelDetails(signal);
   const requested=await base.client.resolve(profile.model==='bonsai27b'?'27b':'9b',undefined,signal);
   const loaded=details.filter(x=>x.loaded===true);
   return {profile,...recommend({profile,stats:matrixStats(base.telemetry),task_type:a.task_type,loaded_model:loaded.length===1?loaded[0].id:null,requested_model:requested,...a.estimates})};
  }
  if(name==='ps4_submit_batch'){
   const tasks=[];
   for(const task of a.tasks)tasks.push(await expand(task,base,signal));
   return batch({...a,tasks},signal);
  }
  if(['ps4_file_task','ps4_submit_task'].includes(name))a=await expand(a,base,signal);
  if(name==='ps4_file_task')return file(a,signal);
  if(name==='ps4_submit_task'&&['output_schema','validation_rules','normalization'].some(k=>Object.hasOwn(a,k)))return one(a,signal);
  return base.call(name,a,signal);
 }
 return {...base,call};
}
