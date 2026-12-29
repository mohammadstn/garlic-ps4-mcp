import {budget} from './sizing.mjs';
import {privateBase} from './security.mjs';
import http from 'node:http';
import https from 'node:https';
import {setTimeout as delay} from 'node:timers/promises';

export class GarlicError extends Error {
  constructor(message,{uncertain=false,kind='error'}={}) {super(message);this.uncertain=uncertain;this.kind=kind;}
}
export function createClient({base=process.env.GARLIC_BASE_URL,key='',timeout=600000,retries=4,reasoningReserve=4096,contextMargin=1024,model9=process.env.GARLIC_MODEL_9B,model27=process.env.GARLIC_MODEL_27B}={}) {
  const root=base?privateBase(base):null;
  async function request(path,body,signal) {
    if(!root)throw new GarlicError('Configure GARLIC_BASE_URL before connecting',{kind:'config'});
    const combined=signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout);
    const data=body===undefined?undefined:JSON.stringify(body);
    if(data!==undefined && Buffer.byteLength(data)>1048576)throw new GarlicError('Request exceeds byte limit',{kind:'budget'});
    let loadingDelayMs=0;
    for(let attempt=0;;attempt++) {
      if(combined.aborted) throw new GarlicError('Request cancelled or timed out',{kind:'cancelled'});
      const res=await new Promise((resolve,reject)=>{
        const headers={accept:'application/json'};
        if(key) headers.authorization='Bearer '+key;
        if(data!==undefined){headers['content-type']='application/json';headers['content-length']=Buffer.byteLength(data);}
        const req=(root.protocol==='https:'?https:http).request(new URL(path,root),{method:data===undefined?'GET':'POST',headers,signal:combined,agent:false},r=>{
          const chunks=[];let bytes=0;
          r.on('data',c=>{bytes+=c.length;if(bytes>32*1024*1024){r.destroy(new Error('Response too large'));return;}chunks.push(c);});
          r.on('error',reject);
          r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,raw:Buffer.concat(chunks).toString('utf8'),bytes}));
        });
        req.on('error',reject);req.end(data);
      }).catch(()=>{throw new GarlicError(combined.aborted?'Request cancelled or timed out':'Cannot reach Garlic API',{uncertain:data!==undefined,kind:combined.aborted?'cancelled':'transport'});});
      let json;try{json=JSON.parse(res.raw);}catch{json=null;}
      if(res.status>=200&&res.status<300){
        if(!json||typeof json!=='object') throw new GarlicError('Invalid JSON from Garlic API',{uncertain:data!==undefined,kind:'invalid'});
        return {data:json,attempts:attempt+1,rawBytes:res.bytes,requestBytes:data===undefined?0:Buffer.byteLength(data),loadingDelayMs};
      }
      const e=json?.error;
      const loading=res.status===503&&[typeof e==='string'?e:e?.code,e?.type,json?.code,json?.detail].some(x=>typeof x==='string'&&/^model_loading$/i.test(x.trim()));
      if(res.status===400&&[e?.code,json?.code].includes('context_length_exceeded'))throw new GarlicError('Context length exceeded; split the task',{kind:'budget'});
      if(!loading||attempt>=retries) throw new GarlicError('Garlic API HTTP '+res.status+(loading?' (model_loading; retry limit reached)':''),{uncertain:data!==undefined&&!loading&&res.status>=500,kind:loading?'loading':'http'});
      const ra=res.headers['retry-after'];
      let wait=ra&&/^\d+(\.\d+)?$/.test(ra)?Number(ra)*1000:ra?Date.parse(ra)-Date.now():NaN;
      if(!Number.isFinite(wait))wait=Math.min(5000*2**attempt,30000);
      wait=Math.max(0,wait);
      const start=performance.now();
      try{await delay(Math.min(wait,timeout),undefined,{signal:combined});}
      catch{throw new GarlicError('Request cancelled or timed out',{kind:'cancelled'});}

      // Only an explicit model_loading rejection permits replay. Health may
      // disappear during an API restart, so poll within the original deadline.
      if(data!==undefined){
        while(true){
          let h;
          try{h=await health(combined);}catch(e){
            if(combined.aborted)throw new GarlicError('Request cancelled or timed out',{kind:'cancelled'});
            if(e.kind!=='transport')throw e;
          }
          if(h&&!h.busy&&!h.waiting){
            let details=[];
            try{details=await modelDetails(combined);}catch(e){if(e.kind!=='transport')throw e;}
            const loaded=details.filter(x=>x.loaded===true);
            if(loaded.length===1&&loaded[0].id.toLowerCase()===String(body.model).toLowerCase()){
              const b=budget(body.messages,{context:loaded[0].context_length,output:body.max_tokens,thinking:body.chat_template_kwargs?.enable_thinking===true,reserve:reasoningReserve,margin:contextMargin});
              if(!b.ok)throw new GarlicError('Context budget exceeded after model loading',{kind:'budget'});
              break;
            }
          }
          try{await delay(Math.min(1000,timeout),undefined,{signal:combined});}
          catch{throw new GarlicError('Request cancelled or timed out',{kind:'cancelled'});}
        }
      }
      loadingDelayMs+=performance.now()-start;
    }
  }
  async function modelDetails(signal){const r=await request('/v1/models',undefined,signal);if(!Array.isArray(r.data.data))throw new GarlicError('Invalid models response',{kind:'invalid'});return r.data.data.filter(x=>typeof x?.id==='string'&&x.id.length<=256&&!/[\x00-\x1f\x7f]/.test(x.id)).map(x=>({id:x.id,loaded:typeof x.loaded==='boolean'?x.loaded:null,context_length:Number.isSafeInteger(x.context_length)&&x.context_length>0?x.context_length:null}));}
  async function models(signal){return (await modelDetails(signal)).map(x=>x.id);}
  async function health(signal){
    const r=await request('/health',undefined,signal);
    if(r.data.status!=='ok'||typeof r.data.busy!=='boolean'||!Number.isInteger(r.data.waiting)||r.data.waiting<0)throw new GarlicError('Unrecognized Garlic health response',{kind:'invalid'});
    return {status:r.data.status,busy:r.data.busy,waiting:r.data.waiting,...(typeof r.data.loaded_model==='string'?{loaded_model:r.data.loaded_model}:{})};
  }
  async function resolve(size,explicit,signal){
    if(explicit)return explicit;
    const configured=size==='27b'?model27:model9;if(configured)return configured;
    const ids=await models(signal),re=new RegExp('(?:^|[^0-9])'+size+'(?:[^a-z0-9]|$)','i');
    const matches=ids.filter(id=>re.test(id));if(matches.length!==1)throw new GarlicError('Cannot uniquely resolve '+size+'; configure model ID',{kind:'model'});
    return matches[0];
  }
  async function complete(model,messages,maxTokens,thinking,signal){
    if(!Number.isInteger(maxTokens)||maxTokens<1||maxTokens>16384)throw new GarlicError('Garlic max_tokens must be between 1 and 16384',{kind:'budget'});
    const r=await request('/v1/chat/completions',{model,messages,stream:false,max_tokens:maxTokens,chat_template_kwargs:{enable_thinking:thinking}},signal);
    if(!Array.isArray(r.data.choices)||r.data.choices[0]?.message?.role!=='assistant')throw new GarlicError('Invalid chat completion from Garlic API',{kind:'invalid'});
    if(r.data.model!=null&&(typeof r.data.model!=='string'||r.data.model.length>256||/[\x00-\x1f\x7f]/.test(r.data.model)))throw new GarlicError('Invalid model in Garlic response',{kind:'invalid'});
    return r;
  }
  async function chat(model,prompt,maxTokens,thinking,signal){return complete(model,[{role:'user',content:prompt}],maxTokens,thinking,signal);}
  return {models,modelDetails,health,resolve,complete,chat};
}
