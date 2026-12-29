import fs from 'node:fs'
import path from 'node:path'
import {configDir} from './config.mjs'
const defaults=JSON.parse(fs.readFileSync(new URL('./presets.json',import.meta.url),'utf8'))
const allowed={
 model:x=>['qwen9b','bonsai27b'].includes(x),
 thinking:x=>typeof x==='boolean',
 max_tokens:x=>Number.isInteger(x)&&x>=1&&x<=16384,
 output_format:x=>['code','text','markdown','json'].includes(x)
}
export function loadPresets(file=path.join(configDir(),'presets.json')){
 let local={}
 try{local=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}
 catch(e){if(e.code!=='ENOENT')throw Error('Invalid presets.json')}
 const object=x=>x&&typeof x==='object'&&!Array.isArray(x)
 if(!object(local)||Object.keys(local).some(k=>!Object.hasOwn(defaults,k)))throw Error('Invalid presets.json')
 const result=structuredClone(defaults)
 for(const [name,p] of Object.entries(local)){
  if(!object(p))throw Error('Invalid presets.json')
  Object.assign(result[name],Object.fromEntries(Object.entries(p).map(([k,v])=>{
   if(!Object.hasOwn(allowed,k)||!allowed[k](v))throw Error('Invalid presets.json')
   return [k,v]
  })))
 }
 for(const p of Object.values(result))for(const [k,v] of Object.entries(p))
  if(!Object.hasOwn(allowed,k)||!allowed[k](v))throw Error('Invalid presets.json')
 return result
}
export async function expand(a,base,signal){
 if(!Object.hasOwn(a,'preset'))return a
 const {preset,...args}=a,profiles=loadPresets()
 if(!Object.hasOwn(profiles,preset))throw Error('Invalid preset')
 const merged={...profiles[preset],...args}
 if(!Object.hasOwn(base.routing.profiles,a.task_type))throw Error('Unknown task type')
 if(preset==='structured_json'&&!merged.output_schema)throw Error('Missing output_schema')
 if(merged.output_schema&&merged.output_format&&merged.output_format!=='json')throw Error('Schema requires JSON format')
 if(base.routing.profiles[a.task_type]?.model==='supervisor'&&!a.allow_supervisor_override)return merged
 if(preset==='deep_analysis'||preset==='auto'){
  const models=await base.client.modelDetails(signal)
  const loaded=models.filter(m=>m.loaded)
  const aliases={'Qwen3.5-9B':'qwen9b','Ternary Bonsai 2.5 27B':'bonsai27b'}
  if(!merged.model&&loaded.length===1&&Object.hasOwn(aliases,loaded[0].id)){
   const alias=aliases[loaded[0].id]
   if(await base.client.resolve(alias==='qwen9b'?'9b':'27b',undefined,signal)===loaded[0].id)merged.model=alias
  }
  if(preset==='deep_analysis'){
   const model=merged.model??base.routing.profiles[a.task_type]?.model
   const id=await base.client.resolve(model==='bonsai27b'?'27b':'9b',undefined,signal)
   if(!models.some(m=>m.id===id))throw Error('Preset model unavailable')
  }
 }
 return merged
}
