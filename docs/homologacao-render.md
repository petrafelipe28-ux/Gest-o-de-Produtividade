# Homologação isolada da PR #16

Use um serviço separado, a branch `security/etapa-critica-homologacao` e apenas dados sintéticos. Não altere o serviço ativo, não compartilhe Redis, Firebase ou arquivos de credenciais com produção e não configure o webhook operacional.

| Campo no Render | Valor |
| --- | --- |
| Runtime | Node; use uma versão compatível com o lock, por exemplo a série 24 usada na validação |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `node scripts/start-homologation.mjs` |
| Health Check Path | `/api/health` |
| Auto-Deploy | Desativado; selecione o commit da PR explicitamente |
| Instâncias | Uma |

`/api/health` comprova que o processo está no ar. `/api/ready` só deve passar depois que a base sintética estiver recuperada. Assim o serviço vazio pode subir para preparação sem ser confundido com um ambiente pronto. Não use a URL de homologação na operação até receber HTTP 200 e JSON `{"status":"ready"}`.

## Configuração exclusiva da homologação

- `PUBLIC_APP_ORIGIN`: URL HTTPS do serviço separado, sem barra no final.
- `FIREBASE_PROJECT_ID`: projeto de homologação. Se necessário, informe `FIRESTORE_DATABASE_ID`; sem ele, usa-se o banco padrão desse projeto.
- `GOOGLE_APPLICATION_CREDENTIALS`: caminho para o arquivo Admin do projeto de teste, fornecido como Secret File do Render (por exemplo, `/etc/secrets/firebase-homologacao.json`). Restrinja os acessos da conta de serviço ao ambiente de teste. Não faça commit do arquivo.
- `REDIS_URL`: URL TLS `rediss://` do banco Upstash dedicado à homologação. `CD_PRODUCTION_REDIS_HOST` recebe **somente o hostname** do Redis de produção para bloquear seu uso acidental no serviço isolado.
- `SESSION_SECRET` e `ADMIN_MASTER_KEY`: valores aleatórios exclusivos do ambiente de homologação. Não copie os de produção.
- `FELIPE_DEFAULT_PASSWORD`: deixe ausente. Prepare perfis fictícios e hashes pelo fluxo aprovado no banco de teste. Não copie credenciais reais.

O inicializador recusa o projeto Firebase gravado no repositório, credencial Admin de outro projeto, o host Redis de produção informado e a origem pública do serviço ativo. Também desativa a leitura de .env e usa diretório temporário vazio para ignorar configurações, planilhas e filas legadas presentes no checkout.

## Aceite

1. No painel do Render, compare o SHA do deploy de produção com o merge da PR #15: `6c77324e872eb2523c5837095cb071782df34cf9`. A resposta de `/api/ready` sozinha não identifica o commit.
2. No serviço isolado, compare o SHA do deploy com o HEAD da PR #16. Valide `/api/health`, prepare a base sintética e confirme `/api/ready` com status 200.
3. Teste login de operador e gestor, bloqueio de ação administrativa para operador, bipagem com leitor físico, reenvio do mesmo lote, ranking, pausa e exportação. Registre latência e falhas observadas.
4. Valide reinício e restauração apenas no ambiente isolado. Confirme também a existência e a possibilidade de recuperação do backup de produção, sem importar ou alterar o banco ativo.
5. Registre o resultado na revisão. A promoção exige autorização separada.
