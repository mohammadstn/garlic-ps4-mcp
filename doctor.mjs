import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadConfig} from './config.mjs'
import {createClient} from './core.mjs'
import {dataRoot} from './storage.mjs'
import {loadRouting} from './routing.mjs'
import {loadPresets} from './presets.mjs'

export const version='2.2.0'
export const modelName=id=>['Qwen3.5-9B','Ternary Bonsai 2.5 27B'].includes(id)?id:'Other'
export function readSmall(file,limit=4096){
 const stat=fs.lstatSync(file)
 if(!stat.isFile()||stat.size>limit)throw Error('Invalid local state')
 return fs.readFileSync(file,'utf8')
}
export async function doctor({root=dataRoot(),config=loadConfig,sessions,signal,ready}={}){
 const checks=[]
 const report=(item,status,message)=>checks.push({item,status,message})
 const result={version,checks,models:[],loaded:null,context:null,queued:null,active:null,busy:null,waiting:null,connected:false,sessions:null}
 report('Build','PASS','Local build '+version)
 report('MCP bridge',ready===undefined?'UNKNOWN':ready?'PASS':'FAIL',ready===undefined?'Use ps4_doctor in your MCP client to verify startup.':ready?'Bridge initialized':'Fix configuration or storage and restart the bridge.')
 report('Host tools','UNKNOWN','If fewer than 17 tools appear, reload the client and check its server path.')
 try{loadRouting();loadPresets();report('Profiles','PASS','Routing and presets readable')}
 catch{report('Profiles','FAIL','Check routing.json and presets.json.')}
 for(const [item,file] of [['Artifacts','artifacts'],['Telemetry','telemetry.jsonl']]){
  try{
   const target=path.join(root,file),s=fs.lstatSync(target)
   if(!(item==='Artifacts'?s.isDirectory():s.isFile()))throw Error()
   fs.accessSync(target,fs.constants.R_OK|fs.constants.W_OK)
   report(item,'PASS','Local access check passed')
  }catch(e){if(e.code==='ENOENT')report(item,'UNKNOWN','No store yet. Start the bridge and check after use.')
    else report(item,'FAIL','Check storage type and permissions.')}
 }
 try{
  result.queued=fs.readdirSync(path.join(root,'queue')).filter(n=>n.endsWith('.json')).length
  const lock=path.join(root,'inference.lock')
  result.active=fs.existsSync(lock)
  const owner=result.active?JSON.parse(readSmall(path.join(lock,'owner.json'))):null
  let stale=result.active&&owner?.state!=='active'
  if(result.active){
   try{if(!Number.isSafeInteger(owner.pid)||owner.pid<=0)throw Error()
    process.kill(owner.pid,0)}catch{stale=true}
  }
  const breaker=path.join(root,'breaker.json')
  const open=fs.existsSync(breaker)&&JSON.parse(readSmall(breaker)).openUntil>Date.now()
  report('Queue',stale||open||result.queued?'WARNING':'PASS',stale?'Uncertain lock. Verify idle state before manual recovery.':open?'Circuit open. Wait before retrying.':result.queued?'Requests waiting. Allow the queue to drain.':result.active?'Active lock':'Idle')
 }catch{report('Queue','UNKNOWN','No readable queue. Check bridge state.')}
 if(sessions)result.sessions=[...sessions.items.values()].filter(s=>Date.now()-s.updated<=sessions.ttlMs).length
 report('Sessions',sessions?'PASS':'UNKNOWN',sessions?result.sessions+' in this process':'Use ps4_doctor inside the active bridge.')
 let cfg,client
 try{
  cfg=config()
  if(!cfg.GARLIC_BASE_URL)throw Error()
  client=createClient({base:cfg.GARLIC_BASE_URL,key:cfg.GARLIC_API_KEY,retries:0,timeout:3500})
  report('Configuration','PASS','Private endpoint configured')
 }catch{report('Configuration','FAIL','Check local JSON and GARLIC_BASE_URL private IP and port.')}
 let rejected=false
 async function probe(label,fn){
  if(!client){report(label,'UNKNOWN','Fix local configuration first.');return}
  try{const value=await fn(signal);report(label,'PASS','Valid response');return value}
  catch(e){
   const code=e.message.match(/^Garlic API HTTP (\d{3})/)?.[1]
   if(['401','403'].includes(code))rejected=true
   report(label,'FAIL',code?'HTTP '+code+' received. Check access and Garlic service.':e.kind==='invalid'?'Unexpected response. Check Garlic 1.23 compatibility.':'No valid reply. Check console, IP, port and network.')
  }
 }
 const h=await probe('/health',client?.health)
 const models=await probe('/v1/models',client?.modelDetails)
 result.connected=!!(h&&models)
 report('Authentication',rejected?'FAIL':'UNKNOWN',rejected?'Access denied. Verify key and permissions.':'Read endpoints cannot establish whether a key is required or valid for inference.')
 if(h){
  result.busy=h.busy;result.waiting=h.waiting
  report('Console',h.busy||h.waiting?'WARNING':'PASS',h.busy||h.waiting?'Wait for pending work.':'Idle')
 }
 const loaded=models?.filter(m=>m.loaded)??[]
 const current=loaded.length===1?loaded[0]:null
 const mismatch=loaded.length>1||current&&h?.loaded_model&&h.loaded_model!==current.id||
  models&&[cfg.GARLIC_MODEL_9B,cfg.GARLIC_MODEL_27B].some(id=>id&&!models.some(m=>m.id===id))
 result.models=(models??[]).slice(0,32).map(m=>modelName(m.id))
 if(current){result.loaded=modelName(current.id);result.context=current.context_length}
 report('Identity',mismatch||models&&(!models.length||result.models.includes('Other'))?'WARNING':current?'PASS':'UNKNOWN',mismatch?'Verify model IDs against the console.':current?result.models.includes('Other')?'Check Other entries with ps4_list_models.':'One recognized model loaded.':'Verify one loaded model before submitting work.')
 report('Context',result.context?'PASS':'UNKNOWN',result.context?result.context+' tokens':'Capacity unavailable. Keep prompts short.')
 return result
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const r=await doctor()
 if(process.argv.includes('--json'))console.log(JSON.stringify(r,null,2))
 else{
  for(const x of r.checks)console.log(x.status.padEnd(8),x.item.padEnd(16),x.message)
  console.log('Models',r.models.join(', ')||'N/A','| Loaded',r.loaded??'N/A','| Queued',r.queued??'N/A','| Waiting',r.waiting??'N/A')
 }
 if(r.checks.some(c=>c.status==='FAIL'))process.exitCode=1
}
