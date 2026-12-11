import {createHash} from 'node:crypto';
export const RECOVERY_INBOX='upstash:recovery:unconfirmed-scans:v1';
export function normalizeRecoveryCode(value:unknown):string {
 if(typeof value!=='string')throw Object.assign(Error('Informe o código da caixa.'),{statusCode:400});
 const code=value.trim().toUpperCase();
 if(!/^[A-Z0-9][A-Z0-9._:/ -]{0,99}$/.test(code))throw Object.assign(Error('Código inválido.'),{statusCode:400});
 return code;
}
const SAVE="local old=redis.call('HGET',KEYS[1],ARGV[1]); if old then return old end; redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]); redis.call('PERSIST',KEYS[1]); return ARGV[2]";
export async function recordRecoveryScan(redis:any,code:string,operator:{id:string;nome:string},actor:{id:string;name:string},now=new Date()){
 if(!redis)throw Error('Redis indisponível.');
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const id=createHash('sha256').update(JSON.stringify([day,code])).digest('hex');
 const item={id,day,code,operatorId:operator.id,operatorName:operator.nome,actorId:actor.id,actorName:actor.name,createdAt:now.toISOString(),status:'pending-verification'};
 const saved=JSON.parse(String(await redis.eval(SAVE,1,RECOVERY_INBOX,id,JSON.stringify(item))));
 if(saved.id!==id||saved.code!==code||saved.day!==day||saved.status!=='pending-verification')throw Error('Registro provisório inconsistente.');
 if(saved.operatorId!==operator.id)throw Object.assign(Error('Caixa já recebida na fila provisória para outro separador; solicite conciliação.'),{statusCode:409});
 return saved;
}
export function recoveryPortalHtml():string {return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gestão GB | Contingência</title><style>body{font:16px system-ui;background:#f5f2ed;color:#30232a;margin:0}main{max-width:660px;margin:32px auto;padding:24px;background:white;border-radius:12px}h1{font-size:26px}p{line-height:1.5}label,input,select,button{display:block;width:100%;box-sizing:border-box;margin:8px 0}input,select,button{font:inherit;padding:12px;border:1px solid #ccc;border-radius:6px}button{background:#6b1d2f;color:white;cursor:pointer}button:disabled{opacity:.5}#notice{padding:12px;background:#fff3da;border-left:4px solid #b7791f;white-space:pre-wrap}a{color:#6b1d2f}</style><main><h1>Gestão GB — Contingência operacional</h1><p>Histórico incompleto. Consulte a cópia Redis e registre bipagens <strong>provisórias</strong>, sem confirmação oficial, sem ranking e sem integração automática. O histórico permanece protegido. Os registros precisam de conciliação posterior.</p><form id="login"><label>E-mail<input id="email" type="email" autocomplete="username" required></label><label>Senha<input id="password" type="password" autocomplete="current-password" required></label><button>Entrar</button></form><section id="work" hidden><p id="user"></p><label>Separador<select id="operator" required></select></label><form id="scan"><label>Código da caixa<input id="code" maxlength="100" autocomplete="off" required></label><button type="button" id="lookup">Consultar cópia Redis</button><button id="save">Guardar bipagem provisória</button></form><p>Confirmação provisória não comprova que a caixa ainda não foi lançada.</p><p><a href="/api/admin/recovery-queue">Exportar fila provisória (administrador)</a></p><button id="logout">Sair</button></section><p id="notice" role="status">Aguardando autenticação.</p><a href="/">Verificar retorno da operação normal</a></main><script>
const by=id=>document.getElementById(id);const notice=x=>by('notice').textContent=x;
async function api(url,body){const r=await fetch(url,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const v=await r.json();if(!r.ok)throw Error(v.error||'Operação indisponível');return v}
async function show(){const u=await api('/api/auth/session');const operators=await api('/api/recovery/operators');by('operator').replaceChildren(...operators.map(o=>{const x=document.createElement('option');x.value=o.id;x.textContent=o.nome;return x}));by('user').textContent='Sessão: '+u.name;by('login').hidden=true;by('work').hidden=false;notice('Modo provisório ativo. Nenhum lançamento oficial será confirmado.');by('code').focus()}
by('login').onsubmit=async e=>{e.preventDefault();try{await api('/api/auth/login',{email:by('email').value,password:by('password').value});by('password').value='';await show()}catch(e){notice(e.message)}};
by('lookup').onclick=async()=>{try{const x=await api('/api/recovery/lookup?code='+encodeURIComponent(by('code').value));notice('Cópia não validada: caixa '+x.caixa+' | pedido '+x.pedido+' | materiais '+x.itens+'\\nHistórico de lançamento desconhecido.')}catch(e){notice(e.message)}};
by('scan').onsubmit=async e=>{e.preventDefault();by('save').disabled=true;try{const x=await api('/api/recovery/scan',{code:by('code').value,operatorId:by('operator').value});notice('Guardado no Redis para conciliação: '+x.code+' | '+x.operatorName+' | '+new Date(x.createdAt).toLocaleString('pt-BR')+'\\nPENDENTE — não lançado no ranking.');by('code').value='';by('code').focus()}catch(e){notice(e.message)}finally{by('save').disabled=false}};
by('logout').onclick=async()=>{try{await api('/api/auth/logout',{});location.reload()}catch(e){notice(e.message)}};
show().catch(()=>{});
</script></html>`}
