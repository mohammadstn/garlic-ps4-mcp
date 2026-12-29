import {createHmac,randomBytes} from 'node:crypto';

// Deliberately unexported. Correlation is limited to a single server process.
const key=randomBytes(32);
export function boundary(answer){
  const bytes=Buffer.byteLength(answer);
  const result={answer_bytes:bytes,answer_shape:'text'};
  if(!bytes)return {...result,answer_shape:'empty'};
  result.answer_hmac=createHmac('sha256',key).update(answer).digest('hex');
  try{
    const value=JSON.parse(answer);
    result.answer_shape=Array.isArray(value)?'array':value===null?'null':typeof value;
  }catch{}
  return result;
}

// Never walk arbitrary payloads or interpret role-tagged chat transcripts.
export function clarification(envelope){
  for(const field of ['questions','messages','question']){
    if(!Object.hasOwn(envelope,field))continue;
    const value=envelope[field];
    const items=Array.isArray(value)?value:[value];
    const questions=[];
    for(const item of items.slice(0,16)){
      let text=item;
      if(item && typeof item==='object' && !Array.isArray(item)){
        if('role' in item || 'tool_calls' in item || 'reasoning_content' in item)continue;
        text=['question','text'].map(k=>Object.hasOwn(item,k)?item[k]:null)
          .find(s=>typeof s==='string' && s.trim());
      }
      if(typeof text!=='string')continue;
      text=text.trim();
      if(!text || text.length>512 || /[\x00-\x08\x0b-\x1f\x7f]/.test(text))continue;
      questions.push(text);
      if(questions.length===4)break;
    }
    if(questions.length)return {field,questions};
  }
  return {field:'none',questions:[]};
}

// Classify parser evidence only. Unexpected EOF says nothing about its cause.
export function syntaxCode(error,value){
  const msg=String(error.message);
  const pos=msg.match(/at position (\d+)/);
  return /unexpected end of JSON input|unterminated string in JSON/i.test(msg) ||
    (pos && Number(pos[1])===value.length) ? 'incomplete_json':'invalid_json';
}
