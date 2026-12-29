import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
const packaged=fileURLToPath(new URL('./routing.json',import.meta.url));
export function loadRouting(file=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'GarlicPS4','routing.json')){
  let config;try{config=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}catch(e){if(e.code!=='ENOENT')throw new Error('Invalid routing configuration');}
  if(!config)config=JSON.parse(fs.readFileSync(packaged,'utf8'));
  if(config.revision_max_tokens!==undefined&&(!Number.isInteger(config.revision_max_tokens)||config.revision_max_tokens<1||config.revision_max_tokens>16384))throw new Error('Invalid routing budget');
  if(!config.profiles||typeof config.profiles!=='object')throw new Error('Invalid routing profiles');
  for(const [type,p] of Object.entries(config.profiles)){
    if(!/^[a-z_]{1,48}$/.test(type)||!p||!['qwen9b','bonsai27b','supervisor'].includes(p.model))throw new Error('Invalid routing profile');
    if(p.model!=='supervisor'&&(typeof p.thinking!=='boolean'||!Number.isInteger(p.max_tokens)||p.max_tokens<1||p.max_tokens>16384))throw new Error('Invalid routing budget');
  }
  if(config.adaptive?.enabled&&(!Number.isInteger(config.adaptive.min_samples)||config.adaptive.min_samples<10||!Number.isFinite(config.adaptive.min_acceptance_gain)||config.adaptive.min_acceptance_gain<0.1||config.adaptive.min_acceptance_gain>1))throw new Error('Invalid adaptive policy');
  return config;
}
export function matrixStats(telemetry){
  const groups=new Map();
  const rows=telemetry.rows(),requests=rows.filter(r=>r.event==='request');
  for(const r of rows.filter(r=>r.event==='review'&&r.status!=='model_mismatch'&&!r.revision_of&&r.route_model&&r.actual_model&&r.requested_model===r.actual_model)){
    const key=JSON.stringify([r.task_type,r.model,r.thinking]);let g=groups.get(key);
    if(!g){g={task_type:r.task_type,model:r.model,route_model:r.route_model,thinking:r.thinking,sample_size:0,accepted:0,quality:[],latency:[],rework:[],recent_failures:0};groups.set(key,g);}
    const req=requests.find(x=>x.attempt_id===r.attempt_id);
    g.sample_size++;if(requests.some(x=>x.revision_of===r.attempt_id))g.revisions=(g.revisions??0)+1;
    if(r.verdict==='accepted')g.accepted++;g.outcomes??=[];g.outcomes.push(r.verdict);
    if(Number.isFinite(r.quality))g.quality.push(r.quality);
    if(Number.isFinite(req?.elapsed_ms))g.latency.push(req.elapsed_ms);
    if(Number.isFinite(r.rework_fraction))g.rework.push(r.rework_fraction);
  }
  const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
  return [...groups.values()].map(g=>({...g,acceptance_rate:g.accepted/g.sample_size,revision_rate:(g.revisions??0)/g.sample_size,mean_quality:avg(g.quality),mean_latency_ms:avg(g.latency),rework_rate:avg(g.rework),quality_samples:g.quality.length,rework_samples:g.rework.length,recent_failures:g.outcomes.slice(-10).filter(x=>x!=='accepted').length})).map(({quality,latency,rework,outcomes,...g})=>g);
}
export function route(config,type,override={},stats=[]){
  if(!Object.hasOwn(config.profiles,type))throw new Error('Unknown task type');
  const p=config.profiles[type];
  if(p.model==='supervisor'&&!override.allow_supervisor_override)return {model:'supervisor',reason:'Supervisor decision required'};
  let selected={...p};
  if(config.adaptive?.enabled&&p.model!=='supervisor'&&!override.model){
    const eligible=stats.filter(s=>s.task_type===type&&s.sample_size>=config.adaptive.min_samples&&s.quality_samples===s.sample_size&&s.rework_samples===s.sample_size&&['qwen9b','bonsai27b'].includes(s.route_model));
    const current=eligible.find(s=>s.route_model===p.model&&s.thinking===p.thinking);
    const better=eligible.filter(s=>current&&s.acceptance_rate>=current.acceptance_rate+config.adaptive.min_acceptance_gain&&s.mean_quality!==null&&current.mean_quality!==null&&s.mean_quality>=current.mean_quality&&s.rework_rate!==null&&current.rework_rate!==null&&s.rework_rate<=current.rework_rate).sort((a,b)=>b.acceptance_rate-a.acceptance_rate)[0];
    if(better)selected={...p,model:better.route_model,thinking:better.thinking};
  }
  if(override.model)selected.model=override.model;
  if(override.thinking!==undefined)selected.thinking=override.thinking;
  if(override.max_tokens!==undefined)selected.max_tokens=override.max_tokens;
  if(!['qwen9b','bonsai27b'].includes(selected.model)||typeof selected.thinking!=='boolean'||!Number.isInteger(selected.max_tokens)||selected.max_tokens<1||selected.max_tokens>16384)throw new Error('Invalid worker override');
  return selected;
}
const workerProfiles=JSON.parse(fs.readFileSync(new URL('./worker-profiles.json',import.meta.url),'utf8'));
export const workerPrefix=model=>[...workerProfiles.common,...workerProfiles[model]].join('\n');
