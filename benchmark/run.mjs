import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createBridge,compactCompletion} from '../bridge.mjs';
import {createClient,GarlicError} from '../core.mjs';
import {createClient as createV1} from './v1-core.mjs';
import {InferenceQueue} from '../queue.mjs';
import {dataRoot} from '../storage.mjs';
import {loadConfig} from '../config.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const read=f=>fs.readFileSync(path.join(here,f),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const freeze=JSON.parse(read('freeze.json'));
for(const f of ['tasks.json','answer-key.json','v1-core.mjs','project-rubrics.json'])if(sha(read(f))!==freeze[f])throw new Error('Frozen suite changed: '+f);
const tasks=JSON.parse(read('tasks.json')),keys=JSON.parse(read('answer-key.json'));
const root=path.join(dataRoot(),'benchmark-v2'),records=path.join(root,'records.jsonl');
const [action,arg,extra,confirm]=process.argv.slice(2);
const task=id=>{const t=tasks.find(x=>x.task_id===id);if(!t)throw new Error('Unknown case');return t;};
const load=()=>{try{return fs.readFileSync(records,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
const save=r=>{fs.mkdirSync(root,{recursive:true,mode:0o700});fs.appendFileSync(records,JSON.stringify({...r,suite_hash:sha(read('tasks.json'))})+'\n',{mode:0o600});};
const print=v=>console.log(JSON.stringify(v,null,2));
function equal(a,b){if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>equal(x,b[i]));if(a&&b&&typeof a==='object'&&typeof b==='object')return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));return a===b;}
function validSequence(rows){
 const a=[...rows].sort((x,y)=>Date.parse(x.before_time)-Date.parse(y.before_time));
 for(let i=0;i<a.length;i++){
  const x=a[i],start=Date.parse(x.before_time),end=Date.parse(x.after_time),reset=Date.parse(x.reset_time);
  if(!(start<end&&end<reset)||x.after<x.before)return false;
  if(i){const p=a[i-1];if(p.reset_time!==x.reset_time||Date.parse(p.after_time)>start||Math.abs(x.before-p.after)>Math.max(x.rounding,p.rounding))return false;}
 }
 return true;
}
if(action==='plan'){print(arg?task(arg):{cases:tasks.map(x=>({id:x.task_id,type:x.task_type})),suite_hash:sha(read('tasks.json')),tracks:['A supervisor only','B V1 hybrid','C V2 hybrid']});}
else if(action==='score'){
 const t=task(arg),answer=fs.readFileSync(extra,'utf8'),key=keys[t.task_id];
 if(key.method==='json'){let parsed;try{parsed=JSON.parse(answer);}catch{}print({method:'deterministic_json',pass:equal(parsed,key.expected)});}
 else print({method:'independent_review',instruction:'Review factual correctness and format separately. Scoring hints follow.',hints:key.expected});
}
else if(action==='worker'){
 throw new Error('Legacy scored execution is disabled. Use the approved V2.1 experiment protocol.');
 if(!['B','C'].includes(arg)||confirm!=='--execute')throw new Error('Use worker B|C CASE --execute for one authorized local inference');
 const t=task(extra),cfg=loadConfig(),signal=AbortSignal.timeout(cfg.GARLIC_TIMEOUT_MS??600000);
 if(arg==='C'){print({track:'C',result:await createBridge(cfg).call('ps4_submit_task',t,signal)});}
 else {
  const guard=createClient({key:cfg.GARLIC_API_KEY||''}),v1=createV1({key:cfg.GARLIC_API_KEY||'',model9:cfg.GARLIC_MODEL_9B,model27:cfg.GARLIC_MODEL_27B,timeout:cfg.GARLIC_TIMEOUT_MS??600000,retries:0});
  const model=await v1.resolve('9b',undefined,signal),q=new InferenceQueue(dataRoot());
  const result=await q.run(guard,signal,async()=>{try{return await v1.chat(model,JSON.stringify(t),2048,true,signal);}catch{throw new GarlicError('V1 request failed; completion state uncertain',{uncertain:true,kind:'transport'});}});
  const c=compactCompletion(result.data);print({track:'B',task_id:t.task_id,model,status:c.status,answer:c.answer,usage:c.usage,finish_reason:c.finish_reason,mode:'V1 transport with safety gate and compact display'});
 }
}
else if(action==='record'){
 const r=JSON.parse(fs.readFileSync(arg,'utf8'));
 const real=s=>typeof s==='string'&&s.trim().length>0&&!/^(replace|unknown|n\/a|todo|placeholder)$/i.test(s.trim());
 const fraction=x=>x==null||(Number.isFinite(x)&&x>=0&&x<=1);
 if(!real(r.model)||!real(r.reasoning)||!real(r.group))throw new Error('Record actual model, reasoning and group');
 const rows=load();
 if(r.kind==='trial'){
  task(r.task_id);
  if(!['A','B','C'].includes(r.track)||!Number.isInteger(r.trial)||r.trial<1||typeof r.accepted!=='boolean'||typeof r.factual_correct!=='boolean'||typeof r.format_correct!=='boolean'||typeof r.worker_used!=='boolean'||typeof r.worker_accepted!=='boolean'||!Number.isFinite(r.quality)||r.quality<0||r.quality>100||!real(r.evidence))throw new Error('Invalid trial record');
  if(r.accepted&&(!r.factual_correct||!r.format_correct)||r.worker_accepted&&!r.worker_used||r.track==='A'&&r.worker_used||!fraction(r.retained_fraction)||!fraction(r.rework_fraction)||r.retained_fraction>0&&!r.worker_accepted)throw new Error('Inconsistent trial outcomes');
  if(rows.some(x=>x.kind==='trial'&&x.track===r.track&&x.group===r.group&&x.task_id===r.task_id&&x.trial===r.trial))throw new Error('Duplicate trial');
 }else if(r.kind==='quota'){
  if(!['A','B','C'].includes(r.track)||!['five_hour','weekly'].includes(r.window)||typeof r.unrelated_activity!=='boolean'||!Number.isFinite(r.rounding)||r.rounding<=0)throw new Error('Invalid quota record');
  for(const k of ['before','after'])if(!Number.isFinite(r[k])||r[k]<0||r[k]>100)throw new Error('Invalid allowance percentage');
  for(const k of ['before_time','after_time','reset_time'])if(!Number.isFinite(Date.parse(r[k])))throw new Error('Invalid timestamp');
  if(rows.some(x=>x.kind==='quota'&&x.track===r.track&&x.group===r.group&&x.window===r.window))throw new Error('Duplicate quota window');
  if(!validSequence([...rows.filter(x=>x.kind==='quota'&&x.group===r.group&&x.window===r.window),r]))throw new Error('Overlapping or inconsistent quota readings');
 }else throw new Error('Unknown record kind');
 save(r);print({recorded:true});
}
else if(action==='report'){
 const rows=load(),trials=rows.filter(x=>x.kind==='trial'),quotas=rows.filter(x=>x.kind==='quota'),avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
 const tracks={};for(const track of ['A','B','C']){
  const a=trials.filter(x=>x.track===track),accepted=a.filter(x=>x.accepted),workerAccepted=a.filter(x=>x.worker_accepted),retained=a.filter(x=>x.worker_accepted&&x.retained_fraction>0);
  tracks[track]={trials:a.length,final_accepted:accepted.length,worker_attempted:a.filter(x=>x.worker_used).length,worker_accepted:workerAccepted.length,retained_worker_tasks:retained.filter(x=>x.accepted).length,accepted_worker_coverage:a.length?retained.filter(x=>x.accepted).length/a.length:null,mean_quality:avg(a.map(x=>x.quality)),mean_wall_seconds:avg(a.map(x=>x.wall_seconds).filter(Number.isFinite)),mean_retained_fraction:avg(a.map(x=>x.retained_fraction).filter(Number.isFinite)),mean_rework_fraction:avg(a.map(x=>x.rework_fraction).filter(Number.isFinite)),local_tokens:a.some(x=>Number.isFinite(x.local_tokens))?a.reduce((s,x)=>s+(x.local_tokens||0),0):null};
 }
 const comparisons=[];
 for(const c of quotas.filter(x=>x.track==='B'||x.track==='C')){
  const a=quotas.find(x=>x.track==='A'&&x.group===c.group&&x.window===c.window);
  let reason=null;
  if(!a)reason='Missing baseline';
  else if(!validSequence(quotas.filter(x=>x.group===c.group&&x.window===c.window)))reason='Overlapping or inconsistent quota readings';
  else if([a,c].some(x=>x.unrelated_activity!==false||Date.parse(x.after_time)>=Date.parse(x.reset_time)||Date.parse(x.after_time)<=Date.parse(x.before_time)||x.after<x.before))reason='Contaminated or reset window';
  else if(a.model!==c.model||a.reasoning!==c.reasoning)reason='Supervisor settings differ';
  else {
   const aa=trials.filter(x=>x.track==='A'&&x.group===c.group),cc=trials.filter(x=>x.track===c.track&&x.group===c.group);
   const key=x=>x.task_id+':'+x.trial;
   if(!aa.length||aa.length!==cc.length||aa.some(x=>!x.accepted||!cc.some(y=>key(y)===key(x)&&y.accepted&&y.quality>=x.quality&&y.model===c.model&&y.reasoning===c.reasoning)||x.model!==a.model||x.reasoning!==a.reasoning))reason='Matched accepted quality and settings not established';
   else if(a.after-a.before<=2*a.rounding)reason='Baseline consumption dominated by display rounding';
  }
  comparisons.push({track:c.track,group:c.group,window:c.window,relative_savings_percent:reason?null:((a.after-a.before)-(c.after-c.before))/(a.after-a.before)*100,reason,rounding:a?.rounding??null,hybrid_rounding:c.rounding});
 }
 print({suite_hash:sha(read('tasks.json')),tracks,quota_comparisons:comparisons,cloud_savings_note:'Point estimates from rounded host displays. N/A without matched accepted quality and valid manual readings.',setup_costs:'Record separately',records});
}
else throw new Error('Commands: plan [CASE], score CASE ANSWER_FILE, worker B|C CASE --execute, record RECORD_JSON, report');
