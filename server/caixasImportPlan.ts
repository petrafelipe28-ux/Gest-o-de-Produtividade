import {requirePositiveMaterials} from '../src/utils/materialQuantity';
import type {CaixaBase} from '../src/types';
type Input={caixa:string;pedido:string;itens:number;data_captacao?:string;cep_entrega?:string;rota?:string};
const dateKey=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():String(v??'');
export function planCaixasImport(current:CaixaBase[],rows:Input[],now:string){
  const original=new Map(current.map(item=>[item.caixa.trim().toUpperCase(),item]));
  const planned=new Map<string,CaixaBase>();
  let skipped=0;
  for(const row of rows){
    if(!row.caixa||!row.pedido)continue;
    const code=String(row.caixa).trim().toUpperCase();
    const old=planned.get(code)||original.get(code);
    const pedido=String(row.pedido).trim(),itens=requirePositiveMaterials(row.itens);
    const raw=row.data_captacao;
    const missing=raw==null||(typeof raw==='string'&&!raw.trim());
    if(!missing&&(typeof raw!=='string'||!Number.isFinite(Date.parse(raw))))throw Object.assign(Error('Data de captação inválida: '+code),{statusCode:400});
    const data_captacao=missing?old?.data_captacao:new Date(raw!).toISOString();
    const cep=String(row.cep_entrega||'').trim(),rota=String(row.rota||'').trim();
    const next:CaixaBase={...old,id:old?.id||'cx_'+code.replace(/[^A-Za-z0-9_-]/g,'_'),caixa:code,pedido,itens,data_captacao,cep_entrega:cep||old?.cep_entrega,rota:rota||old?.rota,updatedAt:now};
    const same=(a:CaixaBase,b:CaixaBase)=>a.pedido===b.pedido&&Number(a.itens)===Number(b.itens)&&dateKey(a.data_captacao)===dateKey(b.data_captacao)&&String(a.cep_entrega||'')===String(b.cep_entrega||'')&&String(a.rota||'')===String(b.rota||'');
    if(old&&same(old,next)){skipped++;continue;}
    if(planned.has(code))throw new Error('Caixa repetida com dados diferentes na mesma importação: '+code);
    planned.set(code,next);
  }
  const toSave=[...planned.values()],inserted=toSave.filter(x=>!original.has(x.caixa)).length;
  return {toSave,inserted,updated:toSave.length-inserted,skipped};
}
