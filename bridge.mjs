import {boundary,clarification,syntaxCode} from './boundary.mjs';
import {assess,normalize} from './validation.mjs';
import {budget} from './sizing.mjs';
import {randomUUID} from 'node:crypto';
import {createClient} from './core.mjs';
import {InferenceQueue} from './queue.mjs';
import {Artifacts,Telemetry,Sessions,dataRoot} from './storage.mjs';
import {loadRouting,route,matrixStats,workerPrefix} from './routing.mjs';

const idPattern=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const id=v=>{if(typeof v!=='string'||!idPattern.test(v))throw new Error('Invalid identifier');return v;};
const text=(v,n,label)=>{if(typeof v!=='string'||!v.length||v.length>n)throw new Error('Invalid '+label);return v;};
export function compactCompletion(data){
  const c=data.choices?.[0],m=c?.message;
  const finish=['stop','length','tool_calls'].includes(c?.finish_reason)?c.finish_reason:null;
  const answer=typeof m?.content==='string'?m.content:'';
  // Garlic documents separate reasoning_content. A bare leading think block is
  // ambiguous, while fenced examples and inline literals remain ordinary output.
  const ambiguous=/^\s*<think(?:\s[^>]*)?>/i.test(answer);
  const status=ambiguous?'ambiguous':!answer.trim()?'missing_answer':finish!=='stop'?'incomplete':'completed';
  const u=data.usage||{},d=u.completion_tokens_details||{},p=u.prompt_tokens_details||{};
  const num=x=>Number.isFinite(x)&&x>=0?x:null;
  return {status,answer:ambiguous?'':answer,finish_reason:finish,usage:{prompt_tokens:num(u.prompt_tokens),completion_tokens:num(u.completion_tokens),reasoning_tokens:num(d.reasoning_tokens??u.reasoning_tokens),cached_tokens:num(p.cached_tokens??u.cached_tokens),total_tokens:num(u.total_tokens)},reasoning_present:typeof m?.reasoning_content==='string'&&m.reasoning_content.length>0||ambiguous,ambiguous};
}
export function createBridge(cfg={},options={}){
  const root=options.root??dataRoot(),client=options.client??createClient({base:cfg.GARLIC_BASE_URL,reasoningReserve:cfg.GARLIC_REASONING_RESERVE,contextMargin:cfg.GARLIC_CONTEXT_MARGIN,key:cfg.GARLIC_API_KEY||'',timeout:cfg.GARLIC_TIMEOUT_MS??600000,retries:cfg.GARLIC_RETRIES??4,model9:cfg.GARLIC_MODEL_9B,model27:cfg.GARLIC_MODEL_27B});
  const queue=options.queue??new InferenceQueue(root),artifacts=new Artifacts(root,{maxFiles:cfg.GARLIC_ARTIFACT_MAX_FILES??64,maxBytes:cfg.GARLIC_ARTIFACT_MAX_BYTES??8388608,ttlMs:(cfg.GARLIC_ARTIFACT_TTL_HOURS??168)*3600000}),telemetry=new Telemetry(root),sessions=new Sessions(),routing=options.routing??loadRouting();
  const attempts=new Map(),busySessions=new Set();
  function remember(key,v){if(attempts.size>=128)attempts.delete(attempts.keys().next().value);attempts.set(key,v);}
  async function infer({task_id,task_type,session_id,model,route_model,thinking,max_tokens,messages,artifact=false,revision_of,output_format,legacy_output=false,diagnostics=false,validation,run_id,experiment_id,track_id},signal){
    const attempt_id=randomUUID(),started=new Date().toISOString(),t=performance.now();
    const cpuStart=process.cpuUsage();let requestBytes=null,loadedModel=null;
    let metrics={};
    let queueMs=null,rawBytes=null,loadingMs=null,inferenceMs=null,actualModel=null,tries=null,finish=null,usage={},status='error',compactBytes=null,artifactBytes=null;
    let session,sessionExtra;
    if(session_id){
      id(session_id);if(busySessions.has(session_id))throw new Error('Session is already in use');
      session=sessions.get(session_id,model);
      sessionExtra=messages.filter(m=>m.role==='user').slice(-1);
      sessions.check(session,sessionExtra);busySessions.add(session_id);
    }
    try{
      const full=session?[messages[0],...session.messages,...sessionExtra]:messages;
      if(typeof client.modelDetails==='function'){
        const details=await client.modelDetails(signal),context=details.find(x=>x.id===model)?.context_length??null;
        const loaded=details.filter(x=>x.loaded===true);loadedModel=loaded.length===1?loaded[0].id:null;
        const b=budget(full,{context,output:max_tokens,thinking,reserve:cfg.GARLIC_REASONING_RESERVE??4096,margin:cfg.GARLIC_CONTEXT_MARGIN??1024});
        if(!b.ok){status='context_budget_exceeded';return {task_id,status,budget:b};}
      }
      const r=await queue.run(client,signal,async wait=>{queueMs=wait;const started=performance.now();const result=await client.complete(model,full,max_tokens,thinking,signal);return {...result,inferenceMs:Math.max(0,performance.now()-started-(result.loadingDelayMs??0))};});
      requestBytes=r.requestBytes??null;rawBytes=r.rawBytes;loadingMs=r.loadingDelayMs;tries=r.attempts;inferenceMs=r.inferenceMs;actualModel=typeof r.data.model==='string'?r.data.model:null;
      const c=compactCompletion(r.data);status=c.status;finish=c.finish_reason;usage=c.usage;
      if(!c.ambiguous && task_type!=='legacy')metrics=boundary(c.answer);
      if(status==='incomplete')metrics.failure_code='incomplete_completion';
      if(status==='completed'&&!actualModel)status='model_unverified';
      if(status==='completed'&&actualModel.toLowerCase()!==model.toLowerCase())status='model_mismatch';
      if(status==='completed'&&output_format==='json'&&!validation){try{JSON.parse(c.answer);}catch(error){status='invalid_output';metrics.failure_code=syntaxCode(error,c.answer);}}
      let validationResult;
      let workerMessage,clarified;
      if(status==='completed'&&task_type!=='legacy'){
        let envelope;
        const protocolText=validation?.normalization?.strip_fence
          ? normalize(c.answer,{strip_fence:true}).value : c.answer;
        try{envelope=JSON.parse(protocolText);}catch{}
        const type=typeof envelope?.type==='string'?envelope.type.trim().toUpperCase():null;
        if(['CLARIFICATION_REQUEST','BLOCKED','ERROR'].includes(type)){
          workerMessage={...envelope,type};status=type==='CLARIFICATION_REQUEST'?'clarification_required':type.toLowerCase();
        }
      }
      if(status==='completed'&&validation?.output_schema){
        const checked=assess(c.answer,validation);
        if(checked.failure_code)metrics.failure_code=checked.failure_code;
        validationResult={accepted:!checked.errors.length,errors:checked.errors,normalization:checked.log,raw_sha256:checked.raw_sha256,normalized_sha256:checked.normalized_sha256};
        if(checked.errors.length)status='validation_failed';
      }
      if(status==='clarification_required'){
        clarified=clarification(workerMessage);
        metrics.question_count=clarified.questions.length;
        metrics.question_source=clarified.field;
        if(!metrics.question_count)status=metrics.failure_code='invalid_clarification';
      }
      let result={task_id,attempt_id,session_id:session_id??null,status,model,actual_model:actualModel,thinking,attempts:tries,answer:c.answer,finish_reason:finish,elapsed_seconds:(performance.now()-t)/1000,usage};
      if(validationResult)result.validation=validationResult;
      if(metrics.failure_code)result.failure_code=metrics.failure_code;
      if(workerMessage){
        result.message_type=workerMessage.type;
        if(clarified){
          result.questions=clarified.questions;
          delete result.answer;
        }else if(Array.isArray(workerMessage.questions??workerMessage.messages)){
          result.questions=(workerMessage.questions??workerMessage.messages).filter(x=>typeof x==='string').slice(0,4).map(x=>x.slice(0,512));
        }
      }
      if(task_type!=='legacy')result.message_type??='RESULT';
      if(diagnostics)result.diagnostics={reasoning_present:c.reasoning_present,ambiguous:c.ambiguous,loading_delay_ms:loadingMs,attempts:tries};
      if(status==='incomplete'&&finish==='length'){result.suggested_max_tokens=Math.min(16384,Math.max(max_tokens+512,Math.ceil(max_tokens*1.5)));result.suggested_action=max_tokens>=16384?'Split the task into smaller sections':'Review budget or split the task before retrying';}
      if(['completed','clarification_required'].includes(status)&&session){
        try{sessions.commit(session,[...sessionExtra,{role:'assistant',content:clarified?JSON.stringify({type:workerMessage.type,questions:clarified.questions}):c.answer}]);}catch{result.session_saved=false;}
      }
      if(status==='completed'&&artifact){
        try{const meta=artifacts.put(c.answer,{task_id,attempt_id,revision_of:revision_of??null});artifactBytes=meta.bytes;
        delete result.answer;result.artifact=meta;}catch{result.artifact_error='Artifact storage unavailable; answer returned inline';}
      }
      if(legacy_output&&status==='completed')result={model,actual_model:actualModel,choices:[{index:0,message:{role:'assistant',content:clarified?JSON.stringify({type:workerMessage.type,questions:clarified.questions}):c.answer},finish_reason:finish}],usage,attempts:tries};
      compactBytes=Buffer.byteLength(JSON.stringify(result));
      result.transfer={raw_bytes:rawBytes,compact_bytes:compactBytes};
      remember(attempt_id,{task_id,task_type,model,route_model,thinking,revision_of,contract:null,status});
      return result;
    }catch(e){status='error';throw e;}
    finally{
      if(session_id)busySessions.delete(session_id);
      const cpu=process.cpuUsage(cpuStart);
      const record={...metrics,event:'request',run_id,experiment_id,track_id,cpu_ms:(cpu.user+cpu.system)/1000,rss_bytes:process.memoryUsage().rss,peak_rss_bytes:process.resourceUsage().maxRSS*1024,network_bytes:requestBytes===null||rawBytes===null?null:requestBytes+rawBytes,task_id,attempt_id,session_id,task_type,model:actualModel??model,loaded_model:loadedModel,requested_model:model,actual_model:actualModel,route_model,thinking,status,started,ended:new Date().toISOString(),queue_ms:queueMs,elapsed_ms:performance.now()-t,inference_ms:inferenceMs,loading_ms:loadingMs,attempts:tries,prompt_tokens:usage.prompt_tokens??null,completion_tokens:usage.completion_tokens??null,reasoning_tokens:usage.reasoning_tokens??null,cached_tokens:usage.cached_tokens??null,total_tokens:usage.total_tokens??null,finish_reason:finish,raw_bytes:rawBytes,compact_bytes:compactBytes,artifact_bytes:artifactBytes,error:status==='error'?'request_failed':undefined,revision_of};
      try{telemetry.add(record);}catch{ process.stderr.write('Garlic telemetry storage unavailable\n'); }
    }
  }
  function contract(a){
    id(a.task_id);text(a.task_type,48,'task type');text(a.objective,12000,'objective');
    for(const k of ['constraints','acceptance_criteria'])if(!Array.isArray(a[k])||!a[k].length||a[k].length>32||a[k].some(x=>typeof x!=='string'||!x.length||x.length>2000))throw new Error('Invalid '+k);
    if(a.output_format&&!['text','json','code','markdown'].includes(a.output_format))throw new Error('Invalid output format');
    const serialized=JSON.stringify({objective:a.objective,relevant_context:a.relevant_context??null,source_facts:a.source_facts??null,constraints:a.constraints,acceptance_criteria:a.acceptance_criteria,output_format:a.output_format??'text'});
    if(serialized.length>48000)throw new Error('Task contract exceeds context limit');
    return serialized;
  }
  async function submit(a,signal,revision){
    const serialized=contract(a),p=route(routing,a.task_type,{model:a.model,thinking:a.thinking,max_tokens:a.max_tokens,allow_supervisor_override:a.allow_supervisor_override},matrixStats(telemetry));
    if(p.model==='supervisor')return {task_id:a.task_id,status:'blocked',reason:p.reason};
    const size=p.model==='bonsai27b'?'27b':'9b',model=await client.resolve(size,undefined,signal);
    let user=serialized;
    if(revision){
      const previous=attempts.get(revision.revision_of);
      if(!previous||previous.task_id!==a.task_id)throw new Error('Original attempt unavailable in this bridge session');
      user=JSON.stringify({task:JSON.parse(serialized),revision:{original_attempt:revision.revision_of,defective_portion:text(revision.defective_portion,12000,'defective portion'),failure:text(revision.failure,4000,'failure'),expected:text(revision.expected,4000,'expected behavior')}});
    }
    const messages=[{role:'system',content:workerPrefix(p.model)},{role:'user',content:user}];
    const r=await infer({task_id:a.task_id,task_type:a.task_type,session_id:a.session_id,model,route_model:p.model,thinking:p.thinking,max_tokens:p.max_tokens,messages,artifact:a.artifact,output_format:a.output_format,diagnostics:a.diagnostics,validation:a.output_schema?a:undefined,revision_of:a._revision_of??revision?.revision_of,run_id:a.run_id,experiment_id:a.experiment_id,track_id:a.track_id},signal);
    const saved=attempts.get(r.attempt_id);if(saved)saved.contract=a;
    if(r.status==='completed'&&a.output_format==='json'&&!a.output_schema&&r.answer!==undefined){try{JSON.parse(r.answer);}catch{r.status='invalid_output';if(saved)saved.status=r.status;}}
    r.message_type??='RESULT';return r;
  }
  async function legacy(name,a,signal){
    const size=name==='ps4_chat_27b'||name==='ps4_thinking'?'27b':'9b',model=await client.resolve(size,a.model,signal),thinking=name==='ps4_thinking'?true:(a.enable_thinking??false);
    text(a.prompt,48000,'prompt');
    const run=()=>infer({task_id:'legacy-'+randomUUID(),task_type:'legacy',model,thinking,max_tokens:a.max_tokens??1024,legacy_output:name!=='ps4_benchmark',messages:[{role:'system',content:'Follow the user request. Return the final answer.'},{role:'user',content:a.prompt}]},signal);
    if(name==='ps4_benchmark'){
      const runs=[];for(let i=0;i<(a.runs??3);i++){const r=await run();const seconds=r.elapsed_seconds,n=r.usage?.completion_tokens??null;runs.push({seconds,attempts:r.attempts,usage:r.usage,completion_tokens_per_second:n!==null&&seconds>0?n/seconds:null,status:r.status});if(r.status!=='completed')break;}
      return {model,enable_thinking:thinking,runs};
    }
    const r=await run();
    if(r.status!=='completed')return r;
    return r;
  }
  function review(a){
    id(a.task_id);text(a.attempt_id,64,'attempt ID');
    if(!['accepted','rejected','revised','escalated'].includes(a.verdict))throw new Error('Invalid verdict');
    for(const k of ['retained_fraction','rework_fraction'])if(a[k]!==undefined&&(!Number.isFinite(a[k])||a[k]<0||a[k]>1))throw new Error('Invalid '+k);
    if(a.quality!==undefined&&(!Number.isFinite(a.quality)||a.quality<0||a.quality>100))throw new Error('Invalid quality');
    const rows=telemetry.rows(),r=rows.find(x=>x.event==='request'&&x.attempt_id===a.attempt_id&&x.task_id===a.task_id);
    if(!r)throw new Error('Request not found in telemetry window');
    if(rows.some(x=>x.event==='review'&&x.attempt_id===a.attempt_id))throw new Error('Attempt already reviewed');
    if(a.verdict==='accepted'&&r.status!=='completed')throw new Error('Incomplete output cannot be accepted');
    telemetry.add({task_id:r.task_id,attempt_id:r.attempt_id,session_id:r.session_id,task_type:r.task_type,model:r.model,route_model:r.route_model,requested_model:r.requested_model,actual_model:r.actual_model,thinking:r.thinking,revision_of:r.revision_of,status:r.status,event:'review',verdict:a.verdict,quality:a.quality,retained_fraction:a.retained_fraction,rework_fraction:a.rework_fraction,escalated:a.verdict==='escalated',ended:new Date().toISOString()});
    return {recorded:true,attempt_id:a.attempt_id,message_type:a.verdict==='accepted'?'FINAL_DELIVERABLE':a.verdict==='revised'?'REVISION_REQUEST':a.verdict==='escalated'?'BLOCKED':'RESULT'};
  }
  async function call(name,a,signal){
    if(name==='ps4_health'){const h=await client.health(signal),models=await client.models(signal);return {ok:true,model_count:models.length,...h,queue:queue.status()};}
    if(name==='ps4_list_models'){const details=await client.modelDetails(signal);return {models:details.map(x=>x.id),model_details:details};}
    if(['ps4_chat_9b','ps4_chat_27b','ps4_thinking','ps4_benchmark'].includes(name))return legacy(name,a,signal);
    if(name==='ps4_submit_task')return submit(a,signal);
    if(name==='ps4_revise_task'){
      const original=attempts.get(a.revision_of);if(!original||original.task_id!==a.task_id||!original.contract)throw new Error('Original task unavailable');
      if((original.revised||original.revision_of)&&!a.additional_justification)throw new Error('Additional revision requires justification');
      original.revised=true;
      return submit({...original.contract,...a,task_type:original.task_type,max_tokens:a.max_tokens??routing.revision_max_tokens??4096},signal,a);
    }
    if(name==='ps4_session_status'){const sid=id(a.session_id);return {...sessions.status(sid),busy:busySessions.has(sid)};}
    if(name==='ps4_session_reset'){const sid=id(a.session_id);if(busySessions.has(sid))throw new Error('Session is busy');return sessions.reset(sid);}
    if(name==='ps4_get_artifact')return artifacts.get(a.artifact_id,a);
    if(name==='ps4_telemetry'){
      if(a.review)return review(a.review);
      if(a.routing)return {profiles:routing.profiles,adaptive:routing.adaptive,observed:matrixStats(telemetry)};
      const limit=a.limit??100;if(!Number.isInteger(limit)||limit<1||limit>500)throw new Error('Invalid telemetry limit');
      return a.format?{format:a.format,data:telemetry.export(a.format,limit),summary:telemetry.summary(),queue:queue.status()}:{summary:telemetry.summary(),queue:queue.status()};
    }
    throw new Error('Unknown tool');
  }
  return {call,queue,telemetry,artifacts,sessions,client,routing};
}
