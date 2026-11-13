# Validação local e publicação controlada no Render atual

Não criar serviços, bancos ou planos novos. Validar a PR #16 em emulador Firestore, Redis local e Chromium com dados sintéticos. Quando houver autorização expressa, usar o serviço Render, o projeto/banco Firebase e a instância Upstash já utilizados.

## Configuração preparada (ainda não aplicada)

| Campo | Valor a conferir no serviço atual |
| --- | --- |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| NODE_ENV | `production` |
| PORT / HOST | Render fornece PORT; deixar HOST ausente para bind em 0.0.0.0 |
| PUBLIC_APP_ORIGIN | `https://gestao-produtividade-cd.onrender.com`, sem barra final |
| SESSION_SECRET | Segredo aleatório exclusivo do servidor, com pelo menos 32 caracteres |
| ADMIN_MASTER_KEY | Chave administrativa aprovada, armazenada só no Render. Não é senha de colaborador |
| REDIS_URL | URL TLS da instância atual; preservar valor, persistência e TTL existentes |
| GOOGLE_APPLICATION_CREDENTIALS | Arquivo secreto da conta de serviço Admin do projeto atual, por exemplo `/etc/secrets/firebase-admin.json` |
| FIREBASE_PROJECT_ID / FIRESTORE_DATABASE_ID | Projeto e ID exato do banco atual; se omitidos, usa o config do repositório |
| FELIPE_DEFAULT_PASSWORD | Deixar ausente se a conta já tem hash válido; nunca usá-la para substituir senha existente |
| CD_DATA_DIR / NETWORK_DB_PATH | Preservar os caminhos atuais; não apagar o diretório e não mover o backup para disco efêmero |
| FIRESTORE_EMULATOR_HOST / DATASTORE_EMULATOR_HOST | Ausentes no Render |
| Health check | Preserve inicialmente o atual; confirme `/api/ready` manualmente com HTTP 200 e JSON `{"status":"ready"}` |

Não inserir valores de segredos nesta PR, no chat ou em arquivos versionados. Alterar env/secret files no Render pode disparar deploy: preparar valores em local seguro e aplicar apenas na janela autorizada. Conferir permissões IAM mínimas necessárias no banco correto. Verificar no painel que o SHA atual corresponde à versão de rollback; o JSON público de prontidão não comprova SHA.

## Inventário e backup

No workspace, há cópias de caixas com 20.000, 21.000, 22.500 e 23.565 registros; elas representam momentos diferentes e a maior foi marcada como não validada. A comparação offline confirmou que os 22.500 IDs da cópia de 25/10 aparecem na cópia de 26/10 (23.565 IDs); isso não comprova a presença no Firestore atual. Não há acesso ao disco atual do Render para comprovar se restaram produtos, lançamentos ou configurações apenas locais. O download JSON da aplicação é uma visão de sua memória e **não é** um backup completo do Firestore.

Antes da promoção, preservar em local seguro o backup autoritativo existente do Firestore, a exportação da aplicação e os arquivos de operação local (incluindo filas e configurações pertinentes). Confirmar que o backup autoritativo cobre coleções de dados, auditoria e recibos. Não criar exportação gerenciada paga nem fazer leitura integral sem autorização. Se não houver cópia comprovadamente recuperável, adiar a promoção.

Em estação autorizada e offline, usar `node scripts/compare-backup-inventory.mjs copia-local.json referencia-autoritativa.json`. A ferramenta mostra somente contagens por coleção; não chama Firebase. IDs ausentes na referência são **candidatos** a registro local exclusivo: verificar a cobertura, o momento de coleta, exclusões legítimas e identificadores históricos antes de qualquer migração. Coleção ausente na referência produz resultado indeterminado.

Proteger a exportação JSON já obtida: fornecer `CD_BACKUP_PASSPHRASE` no ambiente de um terminal privado, guardada separadamente em gerenciador de segredos. Executar `node scripts/backup-file.mjs encrypt origem.json copia.enc`. Para conferir, `node scripts/backup-file.mjs decrypt copia.enc verificacao.json` em diretório isolado e comparar o hash. O script usa AES-256-GCM e scrypt; rejeita arquivos adulterados e não sobrescreve arquivos. Restringir acesso, guardar a cópia fora do Render e descartar a cópia de verificação conforme política local. A ferramenta protege o arquivo que recebe; não produz uma cópia integral da nuvem.

## Publicação controlada e retorno

1. Validar localmente build, emulador, sessão, leitor em estação local, confirmação/reenvio, cálculos, ranking, relatórios e recuperação. Registrar SHA anterior, variáveis atuais (nomes, não valores no relatório), regras vigentes e comprovação do backup. Confirmar se clientes externos usam a rota de lotes de produtos.
2. Somente após autorização, usar janela de menor movimento. Conferir se o auto-deploy vinculado a main poderá disparar ao fazer merge. Preparar credenciais Admin antes de promover o commit testado; **manter regras Firebase atuais**. Não limpar Redis e não restaurar snapshots antigos.
3. Conferir SHA ativo, logs de inicialização, prontidão, login com a mesma senha, recarga de sessão, ranking, leitura de caixa, confirmação e exportação. Usar apenas operações de produção previamente combinadas; não criar cadastros ou caixas fictícias no ambiente ativo. Monitorar erros e cotas.
4. Abortar se houver falha de autenticação, divergência de dados, prontidão indisponível, erro de persistência ou pico inesperado de cota. Reverter somente o deploy e a configuração para a versão anterior registrada; manter dados, cache e regras atuais. Conferir registros confirmados durante a janela sem restaurar por cima deles.
5. Considerar as regras restritivas em decisão posterior, após confirmar que o backend Admin cobre todos os fluxos e que não há dependentes diretos. Depois da troca de regras, rollback para um SDK cliente pode exigir reavaliação das regras; manter versão de contingência compatível com Admin.

## O que o teste local não prova

IAM e índices reais, TLS e proxy do Render, credenciais e hash de cada conta real, configuração real do Upstash, recuperação do backup de produção, dependências externas e latência ou cotas sob carga real. Alternativa sem infraestrutura adicional: inspeção somente leitura no painel, teste local com leitor físico e dados fictícios, e validação assistida no serviço atual durante a janela autorizada, com o deploy anterior preservado. Até lá, a PR permanece em rascunho.
