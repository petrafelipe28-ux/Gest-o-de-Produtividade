/** HTTP acceptance is not proof of a committed SharePoint write. */
export function checkSharePointAck(status:number, ack:unknown, event:{pedido:string;operacao:string;chave_evento:string}):string|null{
  if(status===202)return 'HTTP 202: recebido, mas sem confirmação de gravação.';
  if(status<200||status>=300)return 'Falha HTTP '+status+'.';
  if(!ack||typeof ack!=='object')return 'Resposta sem confirmação JSON.';
  const body=ack as Record<string,unknown>;
  if(body.ok!==true)return 'Fluxo não confirmou gravação (ok=true).';
  if(String(body.pedido)!==event.pedido)return 'Confirmação com pedido divergente.';
  if(body.operacao!==event.operacao)return 'Confirmação com operação divergente.';
  if(body.chave_evento!==event.chave_evento)return 'Confirmação com chave de evento divergente.';
  return null;
}
