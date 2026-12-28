// Bounded production READ checks; never outputs token, values, field names or IDs.
const url='https://sensible-drake-283529.upstash.io';
const token=process.env.CD_MIGRATION_READ_ONLY_TOKEN;
if(!token||!token.trim()||/^\*+$/.test(token.trim())){console.error(JSON.stringify({etapa:'configuracao',comando:null,categoria:'entrada_vazia_ou_mascarada'}));process.exitCode=1;return;}
if(/[\x00-\x1f\x7f]/.test(token)||Array.from(token).some(c=>c.codePointAt(0)>255)){console.error(JSON.stringify({etapa:'configuracao',comando:'GET',categoria:'token_com_caractere_invalido_para_header'}));process.exitCode=1;return;}
const safeMessage=value=>typeof value!=='string'?null:value.split(token).join('[removido]').replace(/"[\s\S]*?"|'[\s\S]*?'/g,'[valor removido]').replace(/Bearer\s+\S+/gi,'Bearer [removido]').replace(/(?:password|token|authorization|secret|credential)\s*[:=]\s*\S+/gi,'[credencial removida]').replace(/https?:\/\/\S+/gi,'[url removida]').replace(/[\r\n\t]+/g,' ').slice(0,300);
const probes=[
 ['GET','upstash:supervisores'],['TYPE','base:caixas:v2'],
 ['HLEN','base:caixas:v2'],['HMGET','base:caixas:v2','__revision','__count'],
 ['HSCAN','base:caixas:v2','0','COUNT','1']
];
(async()=>{
 for(const command of probes){
  const name=command[0];let response;
  try{response=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),redirect:'error',signal:AbortSignal.timeout(15000)});}
  catch(e){const code=e?.cause?.code||e?.name||'NETWORK_ERROR';console.error(JSON.stringify({etapa:'conexao',comando:name,categoria:code==='UND_ERR_INVALID_ARG'||e?.name==='TypeError'&&!e?.cause?'argumento_ou_configuracao':'rede_ou_timeout',codigo:code,mensagem:safeMessage(e?.message),causa:safeMessage(e?.cause?.message)}));process.exitCode=1;return;}
  let body;try{body=await response.json();}catch{console.error(JSON.stringify({etapa:'resposta',comando:name,categoria:'resposta_nao_json',http:response.status}));process.exitCode=1;return;}
  if(!response.ok||body.error||!Object.hasOwn(body,'result')){
   const raw=typeof body.error==='string'?body.error:typeof body.message==='string'?body.message:'';
   const clean=raw.split(token).join('[removido]').replace(/Bearer\s+\S+/gi,'Bearer [removido]').replace(/(?:password|token|authorization|secret|credential)\s*[:=]\s*\S+/gi,'[credencial removida]').replace(/https?:\/\/\S+/gi,'[url removida]').replace(/[\r\n\t]+/g,' ').slice(0,300);
   const code=(clean.match(/^(?:ERR\s+)?([A-Z][A-Z0-9_]{1,40})\b/)||[])[1]||null;
   const category=name==='HSCAN'&&/NOPERM|forbidden|not allowed|denied/i.test(clean)?'hscan_restrito':response.status===401||response.status===403||/NOAUTH|WRONGPASS|UNAUTHORIZED/i.test(clean)?'autenticacao_ou_permissao':'erro_provedor_ou_configuracao';
   console.error(JSON.stringify({etapa:'resposta',comando:name,categoria:category,http:response.status,codigo:code,mensagem:clean||null}));process.exitCode=1;return;
  }
 }
 console.log(JSON.stringify({status:'capture_read_commands_available',requests:probes.length,readOnlyIdentityNotProven:true,contentLogged:false,writes:0}));
})().catch(()=>{console.error(JSON.stringify({etapa:'interno',comando:null,categoria:'erro_configuracao'}));process.exitCode=1;});
