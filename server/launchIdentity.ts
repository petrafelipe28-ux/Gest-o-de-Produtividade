import {createHash} from 'node:crypto';
export function launchIdentity(value:unknown){
 const clean=String(value||'').trim().toUpperCase().replace(/[\x00-\x1F\x7F]/g,'').trim();
 if(!clean||clean==='PED-000'||clean==='PED-')return '';
 const stripped=clean.replace(/^(CX|PED|BOX|CAIXA|PEDIDO)[-_:\s]*/i,''),digits=stripped.replace(/\D/g,'');
 return digits?'digits:'+digits.replace(/^0+/,''):'prefix:'+stripped;
}
export function launchAliasKeys(row:any){return [...new Set([row.caixa,row.pedido].map(launchIdentity).filter(Boolean).map(v=>createHash('sha256').update(v).digest('hex')))];}
