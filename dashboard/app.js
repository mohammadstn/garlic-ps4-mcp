const $=id=>document.getElementById(id)
const fmt=x=>x==null?'N/A':typeof x==='number'?x.toLocaleString():String(x)
const time=x=>x?new Date(x).toLocaleString():'N/A'
function add(parent,tag,value,cls){
 const el=document.createElement(tag)
 if(value!==undefined)el.textContent=fmt(value)
 if(cls)el.className=cls
 parent.append(el)
 return el
}
function cards(id,data){
 $(id).replaceChildren()
 for(const [key,value] of Object.entries(data)){
  const card=add($(id),'article')
  add(card,'span',key)
  add(card,'strong',value,value==='Online'?'PASS':value==='Offline'?'FAIL':'')
 }
}
function table(id,headers,rows){
 $(id).replaceChildren()
 if(!rows.length)return add($(id),'span','No observations yet')
 const t=add($(id),'table'),head=add(t,'tr')
 for(const title of headers)add(head,'th',title)
 for(const row of rows){
  const tr=add(t,'tr')
  for(const v of row)add(tr,'td',v,['completed','error'].includes(v)?v:'')
 }
}
function chart(title,values,labels=[],colors=['#64cff7']){
 const box=add($('charts'),'article')
 add(box,'span',title)
 const c=add(box,'canvas')
 c.width=640;c.height=136
 const ctx=c.getContext('2d')
 const max=Math.max(1,...values)
 ctx.fillStyle='#263953'
 for(let i=1;i<=3;i++)ctx.fillRect(0,i*40,640,1)
 if(!values.some(v=>v!=null))return add(box,'span','N/A')
 const w=640/values.length
 values.forEach((v,i)=>{
  if(v==null)return
  ctx.fillStyle=colors[i%colors.length]
  const height=v*110/max
  ctx.fillRect(i*w+w*.12,120-height,w*.76,height)
 })
 add(box,'em',labels.length?labels.map((v,i)=>v+' '+fmt(values[i])).join('  ·  '):'Peak '+fmt(Math.max(...values))+'   /   Latest '+fmt(values.at(-1)))
}
function render({live:l,history:h,sample}){
 $('version').textContent='MCP '+l.version
 $('sample').textContent='Sampled '+time(sample)
 $('warning').textContent=[!l.connected?'Live checks incomplete. See Garlic Doctor.':'',h.partial?'Some history was unreadable.':'',!h.found?'No local telemetry file yet.':''].filter(Boolean).join(' ')
 $('state').textContent=l.busy==null?'Unknown':l.busy?'● Busy':'● Idle'
 cards('live',{'Garlic API':l.connected?'Online':'Offline','Loaded model':l.loaded,'Context tokens':l.context,'Queue / API waiting':fmt(l.queued)+' / '+fmt(l.waiting),'Active task':l.active===null?null:l.active?'ID unavailable':'None','Last success':time(h.last)})
 const metric=k=>h.coverage[k]&&h.coverage[k]<h.count?fmt(h[k])+' *':h[k]
 $('window').textContent='Retained history · '+(h.count-h.success-h.failed)+' other · * partial sum'
 cards('stats',{'Requests':h.count,'Completed':h.success,'Failed':h.failed,'Mean ms':h.ms,'Revisions':h.revisions,'Retries':metric('retries'),'Local tokens':metric('tokens'),'Prompt':metric('prompt'),'Completion':metric('completion'),'Reasoning':metric('reasoning'),'Cached':metric('cached'),'Cache share':h.rate==null?null:h.rate+'%'})
 $('charts').replaceChildren()
 chart('Latency · ms / last 40 →',h.tasks.map(t=>t.ms))
 chart('Local tokens / last 40 →',h.tasks.map(t=>t.tokens),[],['#ae9aff'])
 chart('Request outcomes',[h.success,h.failed],['Completed','Failed'],['#63e4b7','#ff858c'])
 chart('Completion · paired reports',h.breakdown,['Reasoning','Other'],['#ae9aff','#64cff7'])
 chart('Prompt cache · % / last 40 →',h.tasks.map(t=>t.prompt&&t.cached!=null?Math.round(t.cached/t.prompt*100):null),[],['#63e4b7'])
 chart('Requests by model',h.models.map(m=>m.count),h.models.map(m=>m.model),['#64cff7','#ae9aff'])
 $('switches').textContent=h.changes+' possible switches · estimated from model changes'
 table('models',['Model','Available','Requests','Mean ms','Thinking on / off'],[...new Set([...l.models,...h.models.map(m=>m.model)])].map(id=>{
  const m=h.models.find(x=>x.model===id)
  return [id,l.models.includes(id)?'Yes':l.connected?'No':null,m?.count??0,m?.ms,m?m.on+' / '+m.off:null]
 }))
 table('tasks',['Task','Model','Category','Status','Thinking','ms','Tokens','Validation','Revision outcome'],h.tasks.slice(-12).reverse().map(t=>[t.id,t.model,t.type,t.status,t.thinking==null?null:t.thinking?'On':'Off',t.ms,t.tokens,t.validation,t.revision?t.status:'—']))
 $('checks').replaceChildren()
 for(const c of l.checks){
  const a=add($('checks'),'article')
  add(a,'b',c.status,c.status);add(a,'b',c.item);add(a,'span',c.message)
 }
}
let timer,paused=false,running=false
async function refresh(){
 if(paused||running)return
 running=true
 let delay=90
 try{
  const res=await fetch('/snapshot')
  if(!res.ok)throw Error()
  const data=await res.json()
  render(data);delay=data.refresh
 }catch{$('warning').textContent='Monitor unavailable. Displayed readings may be stale.'}
 running=false
 if(!paused)timer=setTimeout(refresh,delay*1000)
}
$('pause').onclick=()=>{
 paused=!paused
 $('pause').textContent=paused?'▶ Resume':'Ⅱ  Pause'
 clearTimeout(timer)
 if(!paused)refresh()
}
refresh()
