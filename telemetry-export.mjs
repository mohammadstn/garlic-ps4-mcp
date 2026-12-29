import {Telemetry,dataRoot} from './storage.mjs';
const format=process.argv[2]??'json';
if(!['json','csv'].includes(format))throw new Error('Use json or csv');
const data=new Telemetry(dataRoot()).export(format,500);
console.log(format==='json'?JSON.stringify(data,null,2):data);
