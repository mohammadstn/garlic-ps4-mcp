import {syntaxCode} from './boundary.mjs';
import {createHash} from 'node:crypto';
export const sha=s=>createHash('sha256').update(s).digest('hex');
export function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
const keys=new Set(['type','properties','required','additionalProperties','items','enum','minimum','maximum','minLength','maxLength','minItems','maxItems','uniqueItems']);
const types=['object','array','string','number','integer','boolean','null'];
export function checkSchema(s,depth=0,budget={n:0}){
 if(!s||typeof s!=='object'||Array.isArray(s)||depth>12||++budget.n>512||Object.keys(s).some(k=>!keys.has(k))||!types.includes(s.type))throw Error('Unsupported output schema');
 if(s.enum!==undefined&&(!Array.isArray(s.enum)||!s.enum.length||s.enum.length>128||s.enum.some(x=>x!==null&&!['string','number','boolean'].includes(typeof x))))throw Error('Invalid schema enum');
 const applicable={object:['properties','required','additionalProperties'],array:['items','minItems','maxItems','uniqueItems'],string:['minLength','maxLength'],number:['minimum','maximum'],integer:['minimum','maximum'],boolean:[],null:[]};
 if(Object.keys(s).some(k=>!['type','enum',...applicable[s.type]].includes(k)))throw Error('Invalid schema keyword');
 if(s.type==='object'){
  if(!s.properties||typeof s.properties!=='object'||Array.isArray(s.properties)||s.additionalProperties!==false)throw Error('Object schemas require properties and additionalProperties false');
  for(const [k,v] of Object.entries(s.properties)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Invalid schema property');checkSchema(v,depth+1,budget);}
  if(s.required!==undefined&&(!Array.isArray(s.required)||s.required.some(k=>typeof k!=='string'||!Object.hasOwn(s.properties,k))||new Set(s.required).size!==s.required.length))throw Error('Invalid required fields');
 }
 if(s.type==='array')checkSchema(s.items,depth+1,budget);
 for(const k of ['minLength','maxLength','minItems','maxItems'])if(s[k]!==undefined&&(!Number.isSafeInteger(s[k])||s[k]<0||s[k]>100000))throw Error('Invalid schema limit');
 for(const k of ['minimum','maximum'])if(s[k]!==undefined&&!Number.isFinite(s[k]))throw Error('Invalid schema limit');
 if(s.uniqueItems!==undefined&&typeof s.uniqueItems!=='boolean')throw Error('Invalid uniqueItems');
 for(const [a,b] of [['minimum','maximum'],['minLength','maxLength'],['minItems','maxItems']])if(s[a]!==undefined&&s[b]!==undefined&&s[a]>s[b])throw Error('Inverted schema limits');
 return s;
}
export function validateValue(s,v){
 checkSchema(s);const errors=[];
 const err=(p,m)=>{if(errors.length<12)errors.push(p+' '+m);};
 function visit(s,v,p){
  if(s.enum&&!s.enum.some(x=>canonical(x)===canonical(v)))err(p,'not in enum');
  const ok=s.type==='null'?v===null:s.type==='array'?Array.isArray(v):s.type==='object'?v!==null&&typeof v==='object'&&!Array.isArray(v):s.type==='integer'?Number.isInteger(v):typeof v===s.type&&(s.type!=='number'||Number.isFinite(v));
  if(!ok){err(p,'expected '+s.type);return;}
  if(s.type==='object'){
   for(const k of s.required??[])if(!Object.hasOwn(v,k))err(p+'.'+k,'required');
   for(const [k,x] of Object.entries(v)){if(!Object.hasOwn(s.properties,k))err(p+'.'+k,'unexpected');else visit(s.properties[k],x,p+'.'+k);}
  }
  if(s.type==='array'){
   if(v.length<(s.minItems??0)||v.length>(s.maxItems??Infinity))err(p,'array length out of range');
   if(s.uniqueItems&&new Set(v.map(canonical)).size!==v.length)err(p,'items must be unique');
   v.forEach((x,i)=>visit(s.items,x,p+'['+i+']'));
  }
  if(s.type==='string'&&(v.length<(s.minLength??0)||v.length>(s.maxLength??Infinity)))err(p,'string length out of range');
  if(['number','integer'].includes(s.type)&&(v<(s.minimum??-Infinity)||v>(s.maximum??Infinity)))err(p,'number out of range');
 }
 visit(s,v,'$');return errors;
}
function at(v,path){if(!Array.isArray(path)||path.length>12||path.some(k=>typeof k!=='string'&&!Number.isSafeInteger(k)))throw Error('Invalid rule path');for(const k of path){if(['__proto__','constructor','prototype'].includes(k)||v===null||typeof v!=='object'||!Object.hasOwn(v,k))return undefined;v=v[k];}return v;}
export function validateRules(v,rules=[]){
 if(!Array.isArray(rules)||rules.length>32)throw Error('Invalid semantic rules');const errors=[];
 for(const r of rules){
  if(!r||!['equals','unique','sorted'].includes(r.kind)||Object.keys(r).some(k=>!['kind','path','field','value'].includes(k)))throw Error('Invalid semantic rule');
  const x=at(v,r.path);
  if(r.kind==='equals'){if(!Object.hasOwn(r,'value'))throw Error('Missing rule value');if(canonical(x)!==canonical(r.value))errors.push('Rule equals failed at '+JSON.stringify(r.path));}
  else{if(!Array.isArray(x)){errors.push('Rule requires array at '+JSON.stringify(r.path));continue;}
   const vals=x.map(y=>r.field===undefined?y:at(y,[r.field]));
   if(r.kind==='unique'&&new Set(vals.map(canonical)).size!==vals.length)errors.push('Rule unique failed at '+JSON.stringify(r.path));
   if(r.kind==='sorted'&&vals.some((y,i)=>!['string','number'].includes(typeof y)||(i>0&&(typeof y!==typeof vals[i-1]||y<vals[i-1]))))errors.push('Rule sorted failed at '+JSON.stringify(r.path));
  }
 }
 return errors.slice(0,12);
}
export function normalize(raw,{format='json',strip_fence=false,lf=false,unwrap_key}={}){
 if(typeof raw!=='string')throw Error('Invalid answer');let value=raw;const log=[];
 if(lf&&/\r/.test(value)){value=value.replace(/\r\n?/g,'\n');log.push('line_endings');}
 if(strip_fence){const m=value.match(/^\s*```(?:json|python|py|text|javascript|js|typescript|ts|yaml|yml|bash|sh|csv)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*\s*$/i);if(m&&!/^\s*```/m.test(m[1])){value=m[1];log.push('single_fence');}}
 if(unwrap_key!==undefined){if(typeof unwrap_key!=='string'||! /^[A-Za-z0-9_-]{1,64}$/.test(unwrap_key))throw Error('Invalid envelope key');let x;try{x=JSON.parse(value);}catch{}if(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===1&&Object.hasOwn(x,unwrap_key)){value=JSON.stringify(x[unwrap_key]);log.push('unwrap_single_key');}}
 return {value,log,raw_sha256:sha(raw),normalized_sha256:sha(value)};
}
export function assess(raw,contract){
 const n=normalize(raw,contract.normalization??{});let errors=[],parsed,failure_code=null;
 if(contract.output_schema){try{parsed=JSON.parse(n.value);}catch(error){failure_code=syntaxCode(error,n.value);errors.push('Invalid JSON');}
  if(!errors.length){
   const shape=validateValue(contract.output_schema,parsed);
   const rules=validateRules(parsed,contract.validation_rules??[]);
   if(shape.length)failure_code='schema_violation';
   else if(rules.length)failure_code='rule_violation';
   errors.push(...shape,...rules);
  }
 }else if(contract.validation_rules?.length)throw Error('Rules require an output schema');
 if(Buffer.byteLength(n.value)>1048576)errors.push('Output exceeds byte limit');
 if(errors.length)failure_code??='output_limit';
 return {...n,failure_code,errors:errors.slice(0,12),parsed};
}
