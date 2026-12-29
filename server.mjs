import {doctor,version} from './doctor.mjs';
import {loadPresets} from './presets.mjs';
import readline from 'node:readline';
import {loadConfig} from './config.mjs';
import {createBridge} from './bridge.mjs';
import {advancedBridge} from './advanced.mjs';
let bridge,timeout=600000;
try {
 const cfg=loadConfig();
 bridge=advancedBridge(createBridge(cfg),cfg);
 timeout=cfg.GARLIC_TIMEOUT_MS??timeout;
} catch {process.stderr.write('Check Garlic configuration and storage with ps4_doctor.\n');}
const str=(maxLength=48000)=>({type:'string',minLength:1,maxLength});
const int=(minimum,maximum)=>({type:'integer',minimum,maximum});
const bool={type:'boolean'},en=(...values)=>({type:'string',enum:values});
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const list=(items,maxItems=32)=>({type:'array',items,minItems:1,maxItems});
const ident=str(64),tokens=int(1,16384),legacy={prompt:str(),model:str(512),max_tokens:tokens,enable_thinking:bool};
const opts={session_id:ident,model:en('qwen9b','bonsai27b'),thinking:bool,max_tokens:tokens,artifact:bool,diagnostics:bool,allow_supervisor_override:bool};
const extra={run_id:ident,experiment_id:ident,track_id:ident,output_schema:{},validation_rules:{type:'array',items:{},maxItems:32},normalization:obj({strip_fence:bool,lf:bool,unwrap_key:ident})};
const contract={preset:ident,...extra,task_id:ident,task_type:str(48),objective:str(12000),relevant_context:str(24000),source_facts:{anyOf:[str(24000),list(str(4000))]},constraints:list(str(2000)),acceptance_criteria:list(str(2000)),output_format:en('text','json','code','markdown'),...opts};
const review=obj({task_id:ident,attempt_id:ident,verdict:en('accepted','rejected','revised','escalated'),quality:{type:'number',minimum:0,maximum:100},retained_fraction:{type:'number',minimum:0,maximum:1},rework_fraction:{type:'number',minimum:0,maximum:1}},['task_id','attempt_id','verdict']);
const tools=[
 ['ps4_doctor','Read-only Garlic readiness checks. No inference.',obj({})],
 ['ps4_list_presets','List experimental task defaults and explicit override fields.',obj({})],
 ['ps4_health','Check Garlic health and queue state.',obj({})],
 ['ps4_list_models','List available Garlic model IDs.',obj({})],
 ['ps4_chat_9b','Legacy 9B chat with compact final answers.',obj(legacy,['prompt'])],
 ['ps4_chat_27b','Legacy 27B chat with compact final answers.',obj(legacy,['prompt'])],
 ['ps4_thinking','Legacy thinking chat, default 27B.',obj({prompt:str(),model:str(512),max_tokens:tokens},['prompt'])],
 ['ps4_benchmark','Legacy sequential local inference benchmark.',obj({...legacy,runs:int(1,5)},['prompt'])],
 ['ps4_submit_task','Assign a bounded task using the routing matrix.',obj(contract,['task_id','task_type','objective','constraints','acceptance_criteria'])],
 ['ps4_route_task','Estimate delegation cost from observed quality and supplied cost estimates.',obj({task_type:str(48),estimates:obj({benefit_ms:{type:'number',minimum:0},coordination_ms:{type:'number',minimum:0},worker_ms:{type:'number',minimum:0},switch_ms:{type:'number',minimum:0},cache_possible:bool})},['task_type'])],
 ['ps4_submit_batch','Run a bounded sequential batch with dependencies and validation.',obj({run_id:ident,tasks:list(obj({...contract,depends_on:list(ident,8)},['task_id','task_type','objective','constraints','acceptance_criteria','output_schema']),8)},['run_id','tasks'])],
 ['ps4_file_task','Process an operator-authorized file alias in validated chunks.',obj({...contract,run_id:ident,file_alias:ident,chunk_bytes:int(256,24000),destination_alias:ident},['run_id','file_alias','task_id','task_type','objective','constraints','acceptance_criteria','output_schema'])],
 ['ps4_revise_task','Request a targeted correction to a previous attempt.',obj({task_id:ident,revision_of:ident,defective_portion:str(12000),failure:str(4000),expected:str(4000),model:opts.model,thinking:bool,max_tokens:tokens,artifact:bool,additional_justification:str(1000)},['task_id','revision_of','defective_portion','failure','expected'])],
 ['ps4_session_status','Inspect a bridge-managed session.',obj({session_id:ident},['session_id'])],
 ['ps4_session_reset','Delete a bridge-managed session.',obj({session_id:ident},['session_id'])],
 ['ps4_get_artifact','Retrieve a verified artifact or inclusive line range.',obj({artifact_id:ident,start_line:int(1,1000000),end_line:int(1,1000000)},['artifact_id'])],
 ['ps4_telemetry','Inspect metrics, routing, export rows or record supervisor review.',obj({format:en('json','csv'),limit:int(1,500),routing:bool,review})]
].map(([name,description,inputSchema])=>({name,description,inputSchema}));
function validate(s,v,label='arguments'){
 if(s.anyOf){if(!s.anyOf.some(x=>{try{validate(x,v,label);return true;}catch{return false;}}))throw new Error('Invalid '+label);return;}
 if(s.enum&&!s.enum.includes(v))throw new Error('Invalid '+label);
 if(s.type==='object'){
  if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Invalid '+label);
  for(const k of s.required||[])if(!Object.hasOwn(v,k))throw new Error('Missing '+k);
  for(const [k,x] of Object.entries(v)){if(!Object.hasOwn(s.properties,k))throw new Error('Unknown argument');validate(s.properties[k],x,k);}return;
 }
 if(s.type==='array'){if(!Array.isArray(v)||v.length<s.minItems||v.length>s.maxItems)throw new Error('Invalid '+label);for(const x of v)validate(s.items,x,label);return;}
 if(s.type==='string'&&(typeof v!=='string'||v.length<(s.minLength??0)||v.length>(s.maxLength??Infinity)))throw new Error('Invalid '+label);
 if(s.type==='boolean'&&typeof v!=='boolean')throw new Error('Invalid '+label);
 if(s.type==='integer'||s.type==='number'){if(!Number.isFinite(v)||(s.type==='integer'&&!Number.isInteger(v))||v<(s.minimum??-Infinity)||v>(s.maximum??Infinity))throw new Error('Invalid '+label);}
}
function publicError(e){
 const m=typeof e?.message==='string'?e.message:'';
 const allowed=[
  /^(?:Invalid preset|Invalid presets\.json|Missing output_schema|Schema requires JSON format|Preset model unavailable|Run ps4_doctor and restart the bridge)$/,
  /^Garlic API HTTP \d{3}(?: \(model_loading; retry limit reached\))?$/,
  /^(?:Request cancelled or timed out|Cannot reach Garlic API|Invalid JSON from Garlic API|Invalid models response|Invalid chat completion from Garlic API|Invalid model in Garlic response|Unrecognized Garlic health response|Queue deadline or cancellation|Inference queue is full|Inference blocked after uncertain completion; operator recovery required|Garlic health unavailable; inference withheld|Session limit exceeded; reset or start a new session with essential context|Session model mismatch; use a separate session|Session is already in use|Session is busy|Session capacity reached|Artifact unavailable|Artifact expired|Artifact integrity check failed|Invalid artifact ID|Invalid line range|Original task unavailable|Additional revision requires justification|Unknown tool|Unknown argument|Unknown task type|Task contract exceeds context limit|Invalid worker override|Invalid identifier|Invalid routing configuration|Invalid routing profiles|Invalid routing profile|Invalid routing budget|Invalid chat completion from Garlic API)$/,
  /^Circuit breaker open until \d{4}-\d\d-\d\dT[\d:.]+Z$/,
  /^Cannot uniquely resolve (?:9b|27b); configure model ID$/,
  /^Garlic max_tokens must be between 1 and 16384$/,
  /^(?:Invalid|Missing) (?:arguments|prompt|model|task_id|task_type|objective|constraints|acceptance_criteria|source_facts|relevant_context|output_format|session_id|artifact_id|start_line|end_line|revision_of|defective_portion|failure|expected|thinking|max_tokens|review|format|limit|routing|verdict|quality|retained_fraction|rework_fraction|attempt_id|token|output format|task type|objective|defective portion|expected behavior|failure|verdict|quality)$/,
  /^Request not found in telemetry window$|^Attempt already reviewed$|^Incomplete output cannot be accepted$/
 ];
 return allowed.some(r=>r.test(m))?m:'Bridge request failed; inspect local configuration or state';
}
const send=x=>{const frame=JSON.stringify(x)+'\n';process.stdout.write(frame);return Buffer.byteLength(frame);},active=new Map();
const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
rl.on('line',line=>{
 let m;try{m=JSON.parse(line);}catch{send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});return;}
 if(!m||m.jsonrpc!=='2.0'||typeof m.method!=='string'){send({jsonrpc:'2.0',id:m?.id??null,error:{code:-32600,message:'Invalid request'}});return;}
 if(m.method==='notifications/cancelled'){active.get(m.params?.requestId)?.abort();return;}
 if(!Object.hasOwn(m,'id'))return;
 const controller=new AbortController();active.set(m.id,controller);
 (async()=>{
  let result;
  switch(m.method){
   case 'initialize':{const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];result={protocolVersion:versions.includes(m.params?.protocolVersion)?m.params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'garlic-ps4',version}};break;}
   case 'ping':result={};break;
   case 'tools/list':result={tools};break;
   case 'tools/call':
    try{
     const t=tools.find(x=>x.name===m.params?.name);if(!t)throw new Error('Unknown tool');
     const a=m.params?.arguments??{};validate(t.inputSchema,a);
     const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(timeout)]);
     if(!bridge&&!['ps4_doctor','ps4_list_presets'].includes(t.name))throw Error('Run ps4_doctor and restart the bridge');
     const v=t.name==='ps4_doctor'?await doctor({sessions:bridge?.sessions,signal,ready:!!bridge}):
       t.name==='ps4_list_presets'?{experimental:true,presets:loadPresets(),session:'Fresh unless session_id supplied',structured_json:'Requires output_schema',overrides:['model','thinking','max_tokens','output_format','session_id','output_schema','validation_rules','normalization']}:
       await bridge.call(t.name,a,signal);
     const failed=['invalid_clarification','incomplete','missing_answer','ambiguous','invalid_output','model_mismatch','model_unverified','validation_failed','context_budget_exceeded','chunk_failed'].includes(v.status);
     result={...(failed?{isError:true}:{}),content:[{type:'text',text:JSON.stringify(v)}]};
    }catch(e){result={isError:true,content:[{type:'text',text:publicError(e)}]};}
    break;
   default:send({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}});return;
  }
  const responseBytes=send({jsonrpc:'2.0',id:m.id,result});
  if(bridge&&m.method==='tools/call'&&!['ps4_doctor','ps4_list_presets'].includes(m.params?.name)){
   try{bridge.telemetry.add({event:'mcp',tool_name:tools.some(t=>t.name===m.params?.name)?m.params.name:'unknown',run_id:typeof m.params?.arguments?.run_id==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(m.params.arguments.run_id)?m.params.arguments.run_id:undefined,mcp_request_bytes:Buffer.byteLength(line)+1,mcp_response_bytes:responseBytes,ended:new Date().toISOString()});}
   catch{process.stderr.write('Garlic MCP telemetry storage unavailable\n');}
  }
 })().catch(()=>send({jsonrpc:'2.0',id:m.id,error:{code:-32603,message:'Internal error'}})).finally(()=>active.delete(m.id));
});
rl.on('close',()=>{for(const c of active.values())c.abort();});
