import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import os from 'node:os';
export const dataRoot=()=>path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'GarlicPS4','bridge-v2');
const hash=b=>createHash('sha256').update(b).digest('hex');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const mkdir=p=>fs.mkdirSync(p,{recursive:true,mode:0o700});
const safeId=id=>{if(typeof id!=='string'||!uuid.test(id))throw new Error('Invalid artifact ID');return id;};
export class Artifacts{
  constructor(root,{maxFiles=64,maxBytes=8*1024*1024,ttlMs=7*86400000}={}){this.dir=path.join(root,'artifacts');this.maxFiles=maxFiles;this.maxBytes=maxBytes;this.ttlMs=ttlMs;mkdir(this.dir);}
  prune(){
    const files=fs.readdirSync(this.dir).filter(n=>n.endsWith('.json')&&uuid.test(n.slice(0,-5))).map(n=>({n,t:fs.statSync(path.join(this.dir,n)).mtimeMs})).sort((a,b)=>b.t-a.t);
    for(const [i,f] of files.entries())if(i>=this.maxFiles||Date.now()-f.t>this.ttlMs)fs.rmSync(path.join(this.dir,f.n),{force:true});
  }
  put(answer,provenance){
    const bytes=Buffer.from(answer,'utf8');if(bytes.length>this.maxBytes)throw new Error('Artifact exceeds storage limit');
    const id=randomUUID(),meta={id,sha256:hash(bytes),bytes:bytes.length,created:new Date().toISOString(),...provenance};
    const file=path.join(this.dir,id+'.json');
    const tmp=file+'.'+randomUUID()+'.tmp';
    try{fs.writeFileSync(tmp,JSON.stringify({meta,answer}),{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}
    this.prune();return meta;
  }
  get(id,{start_line,end_line}={}){
    const file=path.join(this.dir,safeId(id)+'.json');
    let v;try{const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size>this.maxBytes*6+8192)throw new Error();v=JSON.parse(fs.readFileSync(file,'utf8'));}catch{throw new Error('Artifact unavailable');}
    if(Date.now()-Date.parse(v.meta?.created)>this.ttlMs)throw new Error('Artifact expired');
    if(typeof v.answer!=='string'||hash(Buffer.from(v.answer,'utf8'))!==v.meta?.sha256||Buffer.byteLength(v.answer)!==v.meta?.bytes)throw new Error('Artifact integrity check failed');
    if(start_line!==undefined||end_line!==undefined){
      const lines=v.answer.match(/[^\n]*\n|[^\n]+$/g)||[],a=start_line??1,b=end_line??lines.length;
      if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b<a||b>lines.length)throw new Error('Invalid line range');
      return {meta:v.meta,section:{start_line:a,end_line:b,total_lines:lines.length},answer:lines.slice(a-1,b).join('')};
    }
    return v;
  }
}
const metricKeys=['tool_name','mcp_request_bytes','mcp_response_bytes','experiment_id','run_id','track_id','loaded_model','revision_count','normalization_count','source_bytes','chunk_count','cpu_ms','rss_bytes','peak_rss_bytes','network_bytes','event','task_id','attempt_id','session_id','task_type','model','route_model','requested_model','actual_model','thinking','status','started','ended','queue_ms','elapsed_ms','inference_ms','loading_ms','attempts','prompt_tokens','completion_tokens','reasoning_tokens','cached_tokens','total_tokens','finish_reason','raw_bytes','compact_bytes','artifact_bytes','error','verdict','quality','retained_fraction','rework_fraction','escalated','revision_of','answer_bytes','answer_shape','answer_hmac','question_count','question_source','failure_code'];
const csvCell=v=>{let s=v==null?'':String(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
export class Telemetry{
  constructor(root,{maxBytes=2*1024*1024}={}){mkdir(root);this.file=path.join(root,'telemetry.jsonl');this.maxBytes=maxBytes;}
  add(record){
    const safe=Object.fromEntries(metricKeys.filter(k=>record[k]!==undefined).map(k=>[k,record[k]]));
    try{if(fs.existsSync(this.file)&&fs.statSync(this.file).size>this.maxBytes){const old=this.file+'.previous';fs.rmSync(old,{force:true});fs.renameSync(this.file,old);}fs.appendFileSync(this.file,JSON.stringify(safe)+'\n',{mode:0o600});}catch{throw new Error('Telemetry storage unavailable');}
  }
  rows(){
    const rows=[];
    for(const f of [this.file+'.previous',this.file]){
      try{for(const line of fs.readFileSync(f,'utf8').split('\n'))if(line){try{rows.push(JSON.parse(line));}catch{}}}catch(e){if(e.code!=='ENOENT')throw new Error('Telemetry unavailable');}
    }
    return rows;
  }
  export(format='json',limit=100){
    const rows=this.rows().slice(-limit);
    if(format==='csv')return [metricKeys.map(csvCell).join(','),...rows.map(r=>metricKeys.map(k=>csvCell(r[k])).join(','))].join('\n');
    return rows;
  }
  summary(){
    const rows=this.rows(),runs=rows.filter(r=>r.event==='request'),reviews=rows.filter(r=>r.event==='review');
    const times=runs.map(r=>r.elapsed_ms).filter(Number.isFinite).sort((a,b)=>a-b);
    const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
    const rate=(n,d)=>d?n/d:null,quant=p=>times.length?times[Math.max(0,Math.ceil(p*times.length)-1)]:null;
    const sum=(a,k)=>a.some(r=>Number.isFinite(r[k]))?a.reduce((n,r)=>n+(Number.isFinite(r[k])?r[k]:0),0):null;
    const completed=runs.filter(r=>r.status==='completed'),paired=runs.filter(r=>Number.isFinite(r.raw_bytes)&&Number.isFinite(r.compact_bytes));
    const originals=reviews.filter(r=>!r.revision_of),accepted=reviews.filter(r=>r.verdict==='accepted');
    const tasks=new Set(reviews.map(r=>r.task_id)),acceptedTasks=new Set(accepted.map(r=>r.task_id));
    const completion=sum(runs,'completion_tokens'),inference=sum(runs,'inference_ms'),elapsed=sum(runs,'elapsed_ms');
    return {requests:runs.length,reviews:reviews.length,reviewed_tasks:tasks.size,finally_accepted_reviewed_tasks:acceptedTasks.size,
      first_pass_acceptance:rate(originals.filter(r=>r.verdict==='accepted').length,originals.length),
      review_acceptance:rate(accepted.length,reviews.length),mean_quality:avg(reviews.map(r=>r.quality).filter(Number.isFinite)),
      mean_rework:avg(reviews.map(r=>r.rework_fraction).filter(Number.isFinite)),mean_retention:avg(accepted.map(r=>r.retained_fraction).filter(Number.isFinite)),
      escalation_rate:rate(reviews.filter(r=>r.escalated).length,reviews.length),failure_rate:rate(runs.filter(r=>r.status!=='completed').length,runs.length),
      truncation_rate:rate(runs.filter(r=>r.finish_reason==='length').length,runs.length),median_ms:quant(.5),p95_ms:quant(.95),
      prompt_tokens:sum(runs,'prompt_tokens'),completion_tokens:completion,reasoning_tokens:sum(runs,'reasoning_tokens'),cached_tokens:sum(runs,'cached_tokens'),total_tokens:sum(runs,'total_tokens'),
      inference_ms:inference,queue_ms:sum(runs,'queue_ms'),loading_ms:sum(runs,'loading_ms'),
      completion_tokens_per_second:completion!==null&&inference>0?completion/(inference/1000):null,
      completed_requests_per_second:elapsed>0?completed.length/(elapsed/1000):null,
      raw_bytes:sum(paired,'raw_bytes'),compact_bytes:sum(paired,'compact_bytes'),
      transfer_reduction:sum(paired,'raw_bytes')>0?1-sum(paired,'compact_bytes')/sum(paired,'raw_bytes'):null,
      cloud_allowance_savings:null,hardware:{gpu:null,ram:null,temperature:null,power:null,context_capacity:null},
      scope:'retained telemetry window; review metrics are supervisor assessments'};
  }
}
export class Sessions{
  constructor({max=32,ttlMs=3600000,maxChars=64000,maxMessages=12}={}){Object.assign(this,{max,ttlMs,maxChars,maxMessages});this.items=new Map();}
  prune(){for(const [id,s] of this.items)if(Date.now()-s.updated>this.ttlMs)this.items.delete(id);}
  get(id,model){
    this.prune();let s=this.items.get(id);
    if(!s){if(this.items.size>=this.max)throw new Error('Session capacity reached');s={id,model,messages:[],updated:Date.now()};this.items.set(id,s);}
    if(s.model!==model)throw new Error('Session model mismatch; use a separate session');
    return s;
  }
  check(s,extra){
    const m=[...s.messages,...extra];if(m.length>this.maxMessages||m.reduce((n,x)=>n+x.content.length,0)>this.maxChars)throw new Error('Session limit exceeded; reset or start a new session with essential context');
  }
  commit(s,extra){this.check(s,extra);s.messages.push(...extra);s.updated=Date.now();}
  status(id){this.prune();const s=this.items.get(id);return s?{session_id:id,model:s.model,messages:s.messages.length,characters:s.messages.reduce((n,m)=>n+m.content.length,0),updated:new Date(s.updated).toISOString()}:{session_id:id,exists:false};}
  reset(id){return {session_id:id,deleted:this.items.delete(id)};}
}
