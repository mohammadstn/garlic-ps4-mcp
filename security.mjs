import net from 'node:net';
export function privateBase(base){
 let u;try{u=new URL(base);}catch{throw Error('Invalid API base');}
 const host=u.hostname.replace(/^\[|\]$/g,''),a=host.split('.').map(Number);
 const allowed=host==='::1'||(net.isIP(host)===4&&(a[0]===127||a[0]===10||(a[0]===172&&a[1]>=16&&a[1]<=31)||(a[0]===192&&a[1]===168)));
 if(!allowed||!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('API base must be a private IP literal without credentials or path');
 return u;
}
