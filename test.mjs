import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createClient } from './core.mjs';

test('model resolution, loading retry and outbound body',async()=>{
  let calls=0, body, authorization;
  const server=http.createServer(async(req,res)=>{
    authorization=req.headers.authorization;
    res.setHeader('content-type','application/json');
    if(req.url==='/health'){res.end(JSON.stringify({status:'ok',busy:false,waiting:0}));return;}
    if(req.url==='/v1/models') {res.end(JSON.stringify({data:[{id:'test-9B',loaded:true},{id:'test-27B',loaded:false}]}));return;}
    let raw=''; for await(const chunk of req) raw+=chunk; body=JSON.parse(raw);
    if(++calls===1){res.writeHead(503,{'retry-after':'0'});res.end(JSON.stringify({error:{code:'model_loading'}}));return;}
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'ok'}}],usage:{completion_tokens:2}}));
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    const c=createClient({base:'http://127.0.0.1:'+server.address().port,key:'test-key',timeout:5000});
    const model=await c.resolve('9b'); assert.equal(model,'test-9B');
    assert.equal(await c.resolve('27b'),'test-27B');
    const r=await c.chat(model,'hello',32,true);
    assert.equal(r.attempts,2); assert.equal(authorization,'Bearer test-key');
    assert.deepEqual(body,{model:'test-9B',messages:[{role:'user',content:'hello'}],stream:false,max_tokens:32,chat_template_kwargs:{enable_thinking:true}});
  } finally {server.close();}
});

test('ordinary failures are not retried and cancellation works',async()=>{
  let calls=0;
  const server=http.createServer((req,res)=>{calls++;res.writeHead(503);res.end(JSON.stringify({error:{message:'unavailable'}}));});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    const c=createClient({base:'http://127.0.0.1:'+server.address().port,timeout:5000});
    await assert.rejects(c.chat('x','hello',1,false),/HTTP 503/); assert.equal(calls,1);
    const ac=new AbortController();ac.abort();
    await assert.rejects(c.models(ac.signal),/cancelled/);
  } finally {server.close();}
});

test('stdio discovery and validation',async()=>{
  const p=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['pipe','pipe','pipe']});
  const exited=once(p,'exit');
  let buf=''; const responses=[];
  p.stdout.on('data',d=>{buf+=d; let i; while((i=buf.indexOf('\n'))>=0){responses.push(JSON.parse(buf.slice(0,i)));buf=buf.slice(i+1);}});
  const send=(id,method,params)=>p.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  const wait=async id=>{for(let i=0;i<200;i++){const r=responses.find(x=>x.id===id);if(r)return r;await new Promise(r=>setTimeout(r,25));}throw new Error('timeout');};
  try {
    send(1,'initialize',{protocolVersion:'2025-06-18'}); assert.equal((await wait(1)).result.serverInfo.name,'garlic-ps4');
    send(2,'tools/list'); const listed=(await wait(2)).result.tools; assert.ok(['ps4_health','ps4_list_models','ps4_chat_9b','ps4_chat_27b','ps4_thinking','ps4_benchmark','ps4_submit_task','ps4_revise_task','ps4_session_status','ps4_session_reset','ps4_get_artifact','ps4_telemetry'].every(n=>listed.some(t=>t.name===n)));
    send(3,'tools/call',{name:'ps4_chat_9b',arguments:{prompt:'x',max_tokens:0}}); assert.equal((await wait(3)).result.isError,true);
  } finally {p.stdin.end(); await exited;}
});

test('invalid successful completions are rejected',async()=>{
  const server=http.createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({error:{message:'failed'}}));});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    const c=createClient({base:'http://127.0.0.1:'+server.address().port,timeout:5000});
    await assert.rejects(c.chat('x','hello',1,false),/Invalid chat completion/);
  } finally {server.close();}
});

test('cancellation interrupts loading backoff',async()=>{
  const ac=new AbortController();
  const server=http.createServer((req,res)=>{
    res.writeHead(503,{'content-type':'application/json','retry-after':'60'});
    res.end(JSON.stringify({error:{code:'model_loading'}}));
    setTimeout(()=>ac.abort(),50);
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    const c=createClient({base:'http://127.0.0.1:'+server.address().port,timeout:5000});
    await assert.rejects(c.models(ac.signal),/cancelled/);
  } finally {server.close();}
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadConfig} from './config.mjs';
test('configuration precedence, validation and redaction',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'garlic-test-'));
  const file=path.join(dir,'config.json');
  try {
    assert.deepEqual(loadConfig({file,env:{}}),{});
    fs.writeFileSync(file,'\uFEFF'+JSON.stringify({GARLIC_API_KEY:'dummy',GARLIC_RETRIES:2}));
    assert.equal(loadConfig({file,env:{GARLIC_API_KEY:'override'}}).GARLIC_API_KEY,'override');
    assert.equal(loadConfig({file,env:{}}).GARLIC_RETRIES,2);
    assert.equal(loadConfig({file,env:{GARLIC_RETRIES:'0'}}).GARLIC_RETRIES,0);
    fs.writeFileSync(file,'secret-invalid-json');
    assert.throws(()=>loadConfig({file,env:{}}),e=>!e.message.includes('secret-invalid-json'));
  } finally {if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);}
});
