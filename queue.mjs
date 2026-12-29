import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const mkdir=p=>fs.mkdirSync(p,{recursive:true,mode:0o700});
function read(p,fallback){try{return JSON.parse(fs.readFileSync(p,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw new Error('Invalid bridge state; operator recovery required');}}
function write(p,v){const t=p+'.'+randomUUID()+'.tmp';fs.writeFileSync(t,JSON.stringify(v),{mode:0o600});fs.renameSync(t,p);}
function exists(p){return fs.existsSync(p);}
export class InferenceQueue {
  constructor(root,{capacity=16,breakerFailures=3,cooldownMs=30000,pollMs=200}={}){
    this.root=root;this.capacity=capacity;this.breakerFailures=breakerFailures;this.cooldownMs=cooldownMs;this.pollMs=pollMs;
    this.tickets=path.join(root,'queue');this.lock=path.join(root,'inference.lock');this.admit=path.join(root,'admission.lock');this.breaker=path.join(root,'breaker.json');
    mkdir(this.tickets);
  }
  status(){
    const b=read(this.breaker,{failures:0,openUntil:0});
    const owner=exists(this.lock)?read(path.join(this.lock,'owner.json'),{state:'unknown'}):null;
    return {queued:fs.readdirSync(this.tickets).filter(x=>x.endsWith('.json')).length,capacity:this.capacity,active:!!owner,state:owner?.state??'idle',circuit_open_until:b.openUntil?new Date(b.openUntil).toISOString():null};
  }
  async wait(signal){try{await delay(this.pollMs,undefined,{signal});}catch{throw new Error('Queue deadline or cancellation');}}
  alive(pid){
    if(!Number.isSafeInteger(pid)||pid<1)return true;
    try{process.kill(pid,0);return true;}catch(e){return e.code!=='ESRCH';}
  }
  async recover(client,signal){
    if(!exists(this.lock))return;
    const owner=read(path.join(this.lock,'owner.json'),null);
    if(!owner||owner.state!=='active'||this.alive(owner.pid))return;
    const guard=path.join(this.root,'automatic-recovery.lock');
    try{fs.mkdirSync(guard);}catch(e){if(e.code==='EEXIST')return;throw e;}
    try{
      const h=await client.health(signal);
      const current=read(path.join(this.lock,'owner.json'),null);
      if(h.busy||h.waiting||!current||current.pid!==owner.pid||current.ticket!==owner.ticket||current.state!=='active'||this.alive(current.pid))return;
      if(typeof current.ticket!=='string'||!/^\d{16}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/i.test(current.ticket))throw new Error('Invalid recovery ticket');
      const ticketFile=path.join(this.tickets,current.ticket),ticket=read(ticketFile,null);
      if(ticket&&ticket.pid!==current.pid)throw new Error('Recovery ticket owner mismatch');
      const moved=this.lock+'.recovered-'+randomUUID();
      fs.renameSync(this.lock,moved);
      fs.rmSync(ticketFile,{force:true});
      fs.rmSync(moved,{recursive:true});
    }finally{fs.rmdirSync(guard);}
  }
  async enter(signal,client){
    while(true){
      if(signal.aborted)throw new Error('Queue deadline or cancellation');
      try{fs.mkdirSync(this.admit);break;}catch(e){if(e.code!=='EEXIST')throw e;}
      await this.wait(signal);
    }
    let ticket;
    try{
      for(const n of fs.readdirSync(this.tickets).filter(x=>x.endsWith('.json'))){
        const f=path.join(this.tickets,n),v=read(f,null);
        if(v&&!this.alive(v.pid)){
          const owner=exists(this.lock)?read(path.join(this.lock,'owner.json'),null):null;
          if(owner?.ticket!==n)fs.rmSync(f,{force:true});
        }
      }
      const names=fs.readdirSync(this.tickets).filter(x=>x.endsWith('.json'));
      if(names.length>=this.capacity)throw new Error('Inference queue is full');
      const seqPath=path.join(this.root,'sequence.json'),seq=(read(seqPath,0)+1);
      if(!Number.isSafeInteger(seq))throw new Error('Invalid queue sequence');
      write(seqPath,seq);ticket=String(seq).padStart(16,'0')+'-'+randomUUID()+'.json';
      write(path.join(this.tickets,ticket),{pid:process.pid,created:new Date().toISOString()});
    }finally{fs.rmdirSync(this.admit);}
    try{
      while(true){
        if(signal.aborted)throw new Error('Queue deadline or cancellation');
        await this.recover(client,signal);
        if(exists(this.lock)){
          const owner=read(path.join(this.lock,'owner.json'),null);
          if(owner?.state==='uncertain'||owner?.state==='unknown')throw new Error('Inference blocked after uncertain completion; operator recovery required');
        }
        const first=fs.readdirSync(this.tickets).filter(x=>x.endsWith('.json')).sort()[0];
        if(first===ticket){
          try{fs.mkdirSync(this.lock);break;}catch(e){if(e.code!=='EEXIST')throw e;}
        }
        await this.wait(signal);
      }
      write(path.join(this.lock,'owner.json'),{pid:process.pid,ticket,state:'active',started:new Date().toISOString()});
      return ticket;
    }catch(e){fs.rmSync(path.join(this.tickets,ticket),{force:true});throw e;}
  }
  async run(client,signal,work){
    const start=performance.now(),ticket=await this.enter(signal,client),queueMs=performance.now()-start;
    let uncertain=false;
    try{
      const b=read(this.breaker,{failures:0,openUntil:0});
      if(b.openUntil>Date.now())throw new Error('Circuit breaker open until '+new Date(b.openUntil).toISOString());
      let h;
      try{h=await client.health(signal);}catch(e){this.fail(b);throw new Error('Garlic health unavailable; inference withheld');}
      while(h.busy||h.waiting>0){
        await this.wait(signal);
        try{h=await client.health(signal);}catch{this.fail(b);throw new Error('Garlic health unavailable; inference withheld');}
      }
      try{
        const result=await work(queueMs);
        write(this.breaker,{failures:0,openUntil:0});
        return result;
      }catch(e){
        uncertain=!!e.uncertain;
        if(uncertain){
          write(path.join(this.lock,'owner.json'),{pid:process.pid,ticket,state:'uncertain',since:new Date().toISOString()});
        }
        if(e.kind==='transport'||e.kind==='http'||uncertain)this.fail(b);
        throw e;
      }
    }finally{
      if(!uncertain){
        fs.rmSync(this.lock,{recursive:true,force:true});
        fs.rmSync(path.join(this.tickets,ticket),{force:true});
      }
    }
  }
  fail(b){const failures=(b.failures||0)+1;write(this.breaker,{failures,openUntil:failures>=this.breakerFailures?Date.now()+this.cooldownMs:0});}
}
