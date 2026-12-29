import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHmac,randomBytes} from 'node:crypto'
import {doctor,modelName,readSmall} from './doctor.mjs'
import {dataRoot} from './storage.mjs'

const salt=randomBytes(32)
const mask=id=>typeof id==='string'?createHmac('sha256',salt).update(id).digest('hex').slice(0,8):null
const number=n=>Number.isFinite(n)&&n>=0?n:null
const sum=(rs,k)=>rs.length&&rs.every(r=>number(r[k])!==null)?rs.reduce((s,r)=>s+r[k],0):null
const avg=rs=>sum(rs,'ms')===null?null:Math.round(sum(rs,'ms')/rs.length)
const types=Object.keys(JSON.parse(fs.readFileSync(new URL('./routing.json',import.meta.url))).profiles).concat('legacy')
const status=x=>['completed','validation_failed','invalid_output','incomplete','invalid_clarification','context_budget_exceeded','model_mismatch','model_unverified','ambiguous','missing_answer','error','clarification_required','cancelled'].includes(x)?x:'unknown'
export function history(root){
 const rows=[]
 let partial=false,found=false
 for(const file of ['telemetry.jsonl.previous','telemetry.jsonl']){
  try{
   const data=readSmall(path.join(root,file),3*1024*1024)
   found=true
   for(const line of data.split('\n')){
    if(!line.trim())continue
    try{
     const r=JSON.parse(line)
     if(['request','validation'].includes(r.event))rows.push(r)
    }catch{partial=true}
   }
  }catch(e){if(e.code!=='ENOENT')partial=true}
 }
 const validated=new Map(rows.filter(r=>r.event==='validation'&&r.attempt_id).map(r=>[r.attempt_id,status(r.status)]))
 const tasks=rows.filter(r=>r.event==='request').map(r=>{
  const validation=validated.get(r.attempt_id)??null
  return {id:mask(r.task_id),type:types.includes(r.task_type)?r.task_type:'other',
   model:modelName(r.actual_model??r.model),status:validation??status(r.status),validation,
   thinking:typeof r.thinking==='boolean'?r.thinking:null,revision:!!r.revision_of,
   ms:number(r.elapsed_ms)===null?null:Math.round(r.elapsed_ms),
   at:typeof r.ended==='string'&&Number.isFinite(Date.parse(r.ended))?new Date(r.ended).toISOString():null,
   prompt:number(r.prompt_tokens),completion:number(r.completion_tokens),tokens:number(r.total_tokens),
   reasoning:number(r.reasoning_tokens),cached:number(r.cached_tokens),retries:r.attempts>=1&&number(r.attempts)!==null?r.attempts-1:null,
   switch:!!(r.loaded_model&&r.actual_model&&r.loaded_model!==r.actual_model)}
 })
 const models=[...new Set(tasks.map(r=>r.model))].map(model=>{
  const group=tasks.filter(r=>r.model===model)
  return {model,count:group.length,ms:avg(group),on:group.filter(r=>r.thinking===true).length,off:group.filter(r=>r.thinking===false).length}
 })
 const metrics=['tokens','prompt','completion','reasoning','cached','retries']
 const coverage=Object.fromEntries(metrics.map(k=>[k,tasks.filter(r=>r[k]!==null).length]))
 const breakdown=tasks.filter(r=>r.reasoning!==null&&r.completion!==null&&r.completion>=r.reasoning)
 const success=tasks.filter(r=>r.status==='completed')
 const failed=tasks.filter(r=>!['completed','clarification_required','unknown'].includes(r.status))
 const paired=tasks.filter(r=>r.prompt!==null&&r.cached!==null)
 return {partial,found,coverage,breakdown:[sum(breakdown,'reasoning'),sum(breakdown.map(r=>({n:r.completion-r.reasoning})),'n')],count:tasks.length,success:success.length,failed:failed.length,ms:avg(tasks),
  last:success.at(-1)?.at??null,models,changes:tasks.filter(r=>r.switch).length,
  revisions:tasks.filter(r=>r.revision).length,rate:sum(paired,'prompt')?Math.round(1000*sum(paired,'cached')/sum(paired,'prompt'))/10:null,
  ...Object.fromEntries(metrics.map(k=>[k,sum(tasks.filter(r=>r[k]!==null),k)])),tasks:tasks.slice(-40)}
}

const assets=new Map([['/','index.html'],['/style.css','style.css'],['/app.js','app.js']])
export function dashboard({root=dataRoot(),probe=doctor}={}){
 let pending,cache,until=0
 async function snapshot(){
  if(Date.now()<until)return cache
  if(!pending)pending=(async()=>{
   const live=await probe({root})
   const refresh=live.connected&&!live.busy&&!live.waiting?20:90
   cache={live,history:history(root),sample:new Date().toISOString(),refresh}
   until=Date.now()+refresh*1000
   return cache
  })().finally(()=>{pending=null})
  return pending
 }
 const server=http.createServer(async(req,res)=>{
  const host='127.0.0.1:'+server.address().port
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Referrer-Policy','no-referrer')
  const fail=code=>{res.statusCode=code;res.end()}
  if(req.method!=='GET'||req.headers.host!==host||('origin' in req.headers&&req.headers.origin!=='http://'+host)||
    !['same-origin','none',undefined].includes(req.headers['sec-fetch-site']))return fail(403)
  try{
   if(req.url==='/snapshot'){
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(await snapshot()))
   }else if(assets.has(req.url)){
    res.setHeader('Content-Type',({'/':'text/html','/style.css':'text/css','/app.js':'text/javascript'})[req.url]+'; charset=utf-8')
    res.end(fs.readFileSync(new URL('./dashboard/'+assets.get(req.url),import.meta.url)))
   }else fail(404)
  }catch{fail(503)}
 })
 return server
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const port=Number(process.env.GARLIC_DASHBOARD_PORT??8765)
 if(!Number.isInteger(port)||port<1||port>65535){console.error('Choose a local port from 1 to 65535.');process.exit(1)}
 dashboard().on('error',()=>{console.error('Cannot bind. Try another GARLIC_DASHBOARD_PORT.');process.exitCode=1})
 .listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
}
