import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {TextDecoder} from 'node:util';
import {sha} from './validation.mjs';
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const ext=new Set(['.txt','.log','.json','.csv','.md','.py','.cfg','.conf','.config']);
function noLinks(p){
 if(!path.isAbsolute(p))throw Error('Invalid authorized path');
 const full=path.resolve(p),root=path.parse(full).root;
 if(full.startsWith('\\\\')||full.includes(':',root.length))throw Error('Invalid authorized path');
 let cur=root;
 for(const part of full.slice(root.length).split(path.sep).filter(Boolean)){
  cur=path.join(cur,part);const st=fs.lstatSync(cur);
  if(st.isSymbolicLink())throw Error('Linked paths are forbidden');
 }
 return full;
}
export function readAlias(aliases,alias,max=262144){
 if(typeof alias!=='string'||!Object.hasOwn(aliases??{},alias))throw Error('Unknown file alias');
 let fd;
 try{
  const p=noLinks(aliases[alias]);if(!ext.has(path.extname(p).toLowerCase()))throw Error('Unsupported file type');
  const before=fs.lstatSync(p);if(!before.isFile()||before.nlink!==1||before.size>max)throw Error('Invalid file size or type');
  fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));
  const st=fs.fstatSync(fd),after=fs.lstatSync(noLinks(p));
  if(!st.isFile()||st.nlink!==1||st.size>max||st.dev!==before.dev||st.ino!==before.ino||st.dev!==after.dev||st.ino!==after.ino||!same(fs.realpathSync(p),p))throw Error('File identity changed');
  const bytes=Buffer.alloc(st.size);let n=0;while(n<bytes.length){const r=fs.readSync(fd,bytes,n,bytes.length-n,null);if(!r)throw Error('File changed');n+=r;}
  if(fs.fstatSync(fd).size!==st.size||bytes.includes(0))throw Error('Invalid file content');
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  if(/^\s*(?:snmp-server\s+community\s+\S+|username\s+\S+.*?\b(?:password|secret)\s+\S+|(?:neighbor\s+\S+\s+password|radius-server\s+key|tacacs-server\s+key)\s+\S+)/im.test(text))throw Error('Possible credential in input');
  if(/^\s*(?:enable\s+)?(?:password|secret|community|key-string|pre-shared-key|authentication-key)\s+(?:\d+\s+)?\S+/im.test(text)||/["'](?:password|secret|community|api[_-]?key|access[_-]?token|private[_-]?key)["']\s*:/i.test(text))throw Error('Possible credential in input');
  if(/-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----|\b(?:Bearer\s+[A-Za-z0-9._~+\/-]{12,}|(?:api[_-]?key|access[_-]?token|password|secret)\s*[:=]\s*["']?[^\s"']{8,})/i.test(text))throw Error('Possible credential in input');
  return {text,bytes:bytes.length,sha256:sha(bytes)};
 }catch(e){if(['Invalid authorized path','Linked paths are forbidden','Unsupported file type','Invalid file size or type','File identity changed','File changed','Invalid file content','Possible credential in input'].includes(e.message))throw e;throw Error('Authorized file unavailable');}
 finally{if(fd!==undefined)fs.closeSync(fd);}
}
export function chunks(text,maxBytes=8000,maxChunks=32){
 if(!Number.isInteger(maxBytes)||maxBytes<256||maxBytes>24000)throw Error('Invalid chunk size');
 const lines=text.match(/[^\n]*\n|[^\n]+$/g)??[],out=[];let part='',offset=0,line=1,startLine=1,startByte=0;
 function flush(){if(part){out.push({text:part,start_byte:startByte,end_byte:startByte+Buffer.byteLength(part),start_line:startLine,end_line:line-1});part='';startByte=offset;startLine=line;}}
 for(const l of lines){const n=Buffer.byteLength(l);if(n>maxBytes)throw Error('Source line exceeds chunk limit');if(part&&Buffer.byteLength(part)+n>maxBytes)flush();part+=l;offset+=n;line++;if(out.length>=maxChunks)throw Error('Too many chunks');}
 flush();if(out.length>maxChunks)throw Error('Too many chunks');return out;
}
export function exportAlias(dirs,alias,content){
 if(typeof alias!=='string'||!Object.hasOwn(dirs??{},alias))throw Error('Unknown artifact destination');
 const dir=noLinks(dirs[alias]);if(!fs.statSync(dir).isDirectory()||!same(fs.realpathSync(dir),dir))throw Error('Invalid artifact destination');
 const id=randomUUID(),tmp=path.join(dir,id+'.tmp'),dest=path.join(dir,id+'.json');
 try{fs.writeFileSync(tmp,content,{flag:'wx',mode:0o600});fs.renameSync(tmp,dest);}finally{fs.rmSync(tmp,{force:true});}
 return {id,bytes:Buffer.byteLength(content),sha256:sha(content)};
}
