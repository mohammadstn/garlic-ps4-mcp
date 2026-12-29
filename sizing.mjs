export function budget(messages,{context=null,output=1024,thinking=false,reserve=4096,margin=1024}={}){
 const bytes=Buffer.byteLength(JSON.stringify(messages)),estimate=bytes+32*messages.length;
 const capacity=Number.isSafeInteger(context)&&context>0?context:8192;
 const reasoning=thinking?reserve:0,available=capacity-output-reasoning-margin;
 return {estimated_prompt_tokens:estimate,estimate_method:'UTF-8 bytes plus message overhead',context:context??null,planning_capacity:capacity,reasoning_reserve:reasoning,margin,request_bytes:bytes,ok:bytes<1000000&&available>=estimate};
}
