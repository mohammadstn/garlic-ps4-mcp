// Operator-only recovery. Stop all MCP hosts first.
import fs from 'node:fs';
import path from 'node:path';
import {loadConfig} from './config.mjs';
import {createClient} from './core.mjs';
import {dataRoot} from './storage.mjs';
const cfg=loadConfig(),root=dataRoot(),guard=path.join(root,'recovery.lock');
if(process.argv[2]!=='--confirm-all-hosts-stopped')throw Error('Stop all MCP hosts, verify console idle, then pass --confirm-all-hosts-stopped');
const h=await createClient({base:cfg.GARLIC_BASE_URL,key:cfg.GARLIC_API_KEY,timeout:10000,retries:0}).health();
if(h.busy||h.waiting)throw Error('Console is not idle');
fs.mkdirSync(root,{recursive:true});fs.mkdirSync(guard);
function alive(pid){if(!Number.isSafeInteger(pid)||pid<1)return true;try{process.kill(pid,0);return true;}catch(e){return e.code!=='ESRCH';}}
try{
 const lock=path.join(root,'inference.lock'),owner=path.join(lock,'owner.json');
 if(fs.existsSync(lock)){
  if(!fs.existsSync(owner))throw Error('Owner missing; inspect state manually with hosts stopped');
  const v=JSON.parse(fs.readFileSync(owner,'utf8'));if(alive(v.pid))throw Error('Owner process may still be alive');
  fs.rmSync(lock,{recursive:true});
 }
 const tickets=path.join(root,'queue');if(fs.existsSync(tickets))for(const n of fs.readdirSync(tickets).filter(x=>x.endsWith('.json'))){
  const f=path.join(tickets,n),v=JSON.parse(fs.readFileSync(f,'utf8'));if(!alive(v.pid))fs.rmSync(f);
 }
 const admit=path.join(root,'admission.lock');
 if(fs.existsSync(admit))throw Error('Admission lock requires manual inspection with hosts stopped');
 console.log('Recovery complete. Restart the MCP host.');
}finally{fs.rmdirSync(guard);}
