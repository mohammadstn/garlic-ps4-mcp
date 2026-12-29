import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const configDir=(env=process.env)=>path.join(env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'GarlicPS4');
const oldKeys=['GARLIC_API_KEY','GARLIC_MODEL_9B','GARLIC_MODEL_27B','GARLIC_TIMEOUT_MS','GARLIC_RETRIES','GARLIC_ARTIFACT_MAX_FILES','GARLIC_ARTIFACT_MAX_BYTES','GARLIC_ARTIFACT_TTL_HOURS'];
const numeric={GARLIC_TIMEOUT_MS:[1000,3600000],GARLIC_RETRIES:[0,10],GARLIC_ARTIFACT_MAX_FILES:[1,256],GARLIC_ARTIFACT_MAX_BYTES:[1024,33554432],GARLIC_ARTIFACT_TTL_HOURS:[1,720],GARLIC_INPUT_MAX_BYTES:[1024,1048576],GARLIC_BATCH_MAX:[1,8],GARLIC_CONTEXT_MARGIN:[128,32768],GARLIC_REASONING_RESERVE:[0,65536],GARLIC_CONSOLE_REASONING_LIMIT:[1,65536]};
const extra=['GARLIC_BASE_URL','GARLIC_INPUT_ALIASES','GARLIC_ARTIFACT_DIRS',...Object.keys(numeric).filter(k=>!oldKeys.includes(k))];
function read(file,keys){try{const v=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error();return v;}catch(e){if(e.code==='ENOENT')return {};throw new Error('Cannot read Garlic PS4 configuration');}}
export function loadConfig({env=process.env,file=path.join(configDir(env),'config.json'),file21=path.join(path.dirname(file),'config-v2.1.json')}={}){
 const stored={...read(file,oldKeys),...read(file21,[...oldKeys,...extra])},out={};
 for(const k of [...new Set([...oldKeys,...extra])]){
  const v=env[k]??stored[k];if(v===undefined||v==='')continue;
  if(numeric[k]){const n=Number(v),[lo,hi]=numeric[k];if(!Number.isInteger(n)||n<lo||n>hi)throw Error('Invalid '+k);out[k]=n;}
  else if(k==='GARLIC_INPUT_ALIASES'||k==='GARLIC_ARTIFACT_DIRS'){
   let x=v;try{if(typeof x==='string')x=JSON.parse(x);}catch{throw Error('Invalid '+k);}
   if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length>64||Object.entries(x).some(([a,b])=>! /^[A-Za-z0-9_-]{1,64}$/.test(a)||typeof b!=='string'||!path.isAbsolute(b)||b.length>1024))throw Error('Invalid '+k);out[k]=x;
  }else{if(typeof v!=='string'||v.length>(k==='GARLIC_API_KEY'?8192:512)||/[\r\n]/.test(v))throw Error('Invalid '+k);out[k]=v;}
 }
 return out;
}
