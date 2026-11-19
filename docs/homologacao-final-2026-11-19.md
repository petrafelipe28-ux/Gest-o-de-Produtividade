# Homologação do CD Logística — 19/11/2026

**Situação da liberação:** candidato para homologação controlada. A liberação operacional definitiva depende da verificação administrativa do Render e do Firebase, do ensaio do fluxo corporativo de backup e da homologação com os equipamentos do CD.

**Commit candidato ao deploy:** `570049899edb025c2ed01aa1f0ea9dd74657f648`. O relatório está em um commit documental posterior da mesma branch, `codex/validacao-final-cd-20261119`.

## Estado verificado

| Origem | Constatação |
| --- | --- |
| GitHub `main` | `1fbe60b9f54ab9f9b0ab2767c000c77a210a828c`. Mesma árvore de arquivos de `896a0c755f9e3dde34b0caab56d4fba1818b3821`, o SHA informado para o Render na verificação anterior. |
| Render público | `/api/health` e `/api/ready` responderam 200. O JavaScript servido na página inicial não contém os marcadores da fila persistente da PR #19. O SHA publicado, a escala, o auto-deploy, os limites, os logs e as métricas exigem a confirmação do workspace para consulta administrativa. |
| PR #19 | Rascunho aberto e sem conflitos, em `165a34f09d6d18eaf87c12af71cc95189f570239`. Base do candidato, incluindo fila por conta e backup criptografado. |
| PR #16 | Rascunho em `0e71c84fa1b7f3ca73d7e4ec566b47246b2a895b`, com conflitos. A confirmação dessa branch adota Firebase Admin SDK. A arquitetura escolhida é a conta técnica Firebase Auth por UID trazida pela PR #18. |
| PR #2 | Aberta e em conflito, em `8b9c7912d717fa1f17195eb5485d77807eeb3847`. A `main` já contém o cálculo de extremos das picklists do lote. Esta branch não é pré-requisito da liberação. |

Foram revisados a auditoria de 12/11, o relatório da PR #18, o roteiro de identidade técnica, o roteiro de operação definitiva, `firestore.rules`, a regra candidata e os caminhos de autenticação, persistência, cache e recuperação. As falhas da auditoria de 12/11 descrevem a revisão daquela data. A `main` atual já usa sessões revogáveis no Redis, cookies assinados com `HttpOnly`, `Secure` em produção e `SameSite=Strict`, inatividade de 20 minutos, verificação de origem, permissões por perfil e identidade obtida do servidor. Expiração, revogação e recuperação usam as credenciais já cadastradas. [Auditoria de 12/11](production-audit-2026-11-12.md) · [Liberação da PR #18](liberacao-cd-logistica.md) · [Identidade técnica](render-identidade-tecnica.md)

## Correções do candidato

- A fila guarda o identificador da confirmação com o conteúdo do lote antes do envio. A aplicação conserva ambos até salvar localmente a retirada dos itens confirmados. Rascunhos anteriores da PR #19 ainda são lidos. A confirmação individual e em lote rejeita um formulário associado a outra conta quando o cookie compartilhado entre abas já mudou.
- O servidor verifica sessão, origem e perfil antes de processar corpos grandes. As rotas de autenticação têm limite de 16 KiB. As rotas legadas para restaurar JSON e reiniciar a demonstração exigem o emulador local isolado. Importação normal, exportações e exclusões autorizadas seguem por suas rotas operacionais.
- O Redis só é tratado como pronto depois do evento `ready`. O exportador não abre Redis ao importar o cliente Firebase. A gravação do backup publica o arquivo criptografado completo de modo atômico e preserva destinos existentes. O uploader verifica AES-GCM antes de enviar e exige recibo compatível.
- O comando `backup:restore:emulator` aceita a cópia baixada, autentica e valida o arquivo e compara o inventário restaurado. A execução exige o projeto de demonstração e Auth e Firestore em loopback.
- O ensaio do emulador registra os processos que inicia e encerra o servidor local ao sair, para permitir repetição sem reaproveitar serviços de um ensaio anterior.

## Firestore e consistência dos dados

As regras versionadas em `firestore.rules` ainda concedem leitura anônima e permitem gravações e exclusões em vários caminhos. A regra efetivamente publicada permanece pendente de conferência no Firebase. Se a regra em execução for permissiva, a sessão da aplicação não impede o acesso direto ao banco. A candidata preserva as validações de formato e exige o UID técnico com provedor `password`. O UID de ensaio é fictício.

| Uso | Coleções |
| --- | --- |
| Contas e cadastros | `supervisores`, `separadores`, `produtos` |
| Base Geral, recuperação e trilha de alterações | `caixas_base`, `_cache_snapshots`, `caixas_base_changes` |
| Bipagens, tempo de operação e pausas | `lancamentos`, `tempos_operacao`, `tempos_ociosos` |
| Configuração, recibos, estados atuais e compatibilidade | `config`, `estados_atividade` |
| Auditoria de indicadores | `reinicios_produtividade`, `exclusoes_metricas_antigas`, `zeragens_metricas` |

O Express decide as permissões dos colaboradores. A regra por UID protege os 14 caminhos contra acesso direto por anônimos ou usuários Firebase comuns. `config` inclui recibos, revisão da base e o estado de atividade atual. `estados_atividade` é preservado como caminho legado. A candidata bloqueia a exclusão de `reinicios_produtividade`, `caixas_base_changes` e `estados_atividade`. O backup inclui as 14 coleções e preserva os IDs. A restauração de ensaio exige um emulador vazio e exclusivo, confere o manifesto antes de escrever e verifica os hashes depois. Se houver falha parcial, deve ser repetida em outro destino vazio.

Manter uma instância. A idempotência do mesmo identificador usa recibo persistido com o lançamento. A prevenção de repetição da mesma caixa ou pedido com identificadores distintos também depende da serialização do processo. A fila não confirmada depende do armazenamento e dos bloqueios do navegador naquele equipamento. A sincronização operacional com SharePoint usa fila local do servidor e deve ser monitorada separadamente do backup integral.

## Evidência de testes isolados

- 220 testes Node.js e cinco testes Lua aprovados. TypeScript e build de produção passaram. O `npm audit` do lockfile da aplicação retornou zero vulnerabilidades conhecidas. O build avisou sobre o tamanho do bundle inicial.
- Firebase Auth e Firestore emulados verificaram leitura, contagem, criação, edição e exclusões das 14 coleções para UID técnico, anônimo e usuário comum. A renovação forçada preservou acesso. UID incorreto, Redis ausente, recuperação incompleta e chave técnica ausente impediram a abertura do servidor. Em execução, a interrupção do Firestore retornou HTTP 500 na confirmação e a do Redis retornou HTTP 503.
- Chromium validou login, troca de conta, revogação, acesso de gestor ao painel SharePoint, campo de bipagem em desktop, tablet e celular emulados, fila após fechar a aba, exclusividade entre abas, isolamento por conta, consulta interrompida e reenvio com a mesma confirmação depois que o servidor gravou e o navegador perdeu a resposta.
- O exportador criou um backup criptografado de 14 coleções, 30.000 caixas fictícias e 18 contas sintéticas. A restauração num emulador vazio conferiu hashes, IDs, timestamps, coordenadas, bytes e referências. Algumas coleções estavam vazias nesse ensaio. O comando administrativo restaurou o mesmo arquivo em outro emulador vazio e recusou a repetição sobre o destino preenchido, a frase incorreta e a ausência de emulador. O uploader foi testado com resposta simulada, arquivo truncado ou adulterado, reenvio determinístico e recibos válidos e inválidos.
- Passaram bipagem individual com reenvio, confirmação em lote, ranking, histórico, pausa de 67 minutos, reabertura de atividade, inclusão/edição/exclusão de produtos, importação e exclusão da caixa sem reaparecimento no Redis. A planilha de seis abas e 30 mil caixas foi gerada em 1,492 s em paralelo com o início da carga.

| Operadores simultâneos | Caixas novas | Recibos recuperados em reenvio | 10 buscas e primeira confirmação por operador |
| --- | --- | --- | --- |
| 5 | 50 | 5 | 431–668 ms |
| 10 | 100 | 10 | 190–698 ms |
| 15 | 150 | 15 | 104–999 ms |

O histórico confirmou 300 caixas únicas nas três ondas. Duas solicitações concorrentes para a mesma caixa com identificadores diferentes fizeram uma única inserção. As medições usam uma instância local com fixtures, emuladores e Redis local.

## Credenciais e rotação

A busca por padrões em 763 versões de arquivos de texto no histórico encontrou URL Redis com senha em `data/redis_config.json`, webhook assinado em `data/sharepoint_config.json` e literais administrativos históricos em `server/authSecurity.ts` e `src/components/AuthModal.tsx`. Os valores foram omitidos. A busca foi por padrões e não determina se algum dos valores já foi revogado. Os arquivos de configuração com credenciais ficaram fora da árvore atual. A chave do cliente Firebase no applet é uma configuração pública de SDK e não substitui as regras do banco.

1. Em janela autorizada, confirmar se a credencial Redis histórica ainda está ativa. Preparar uma credencial no mesmo datastore e validar conexão, sessões, TTLs e recuperação antes de revogar a antiga.
2. Preparar uma nova assinatura do webhook operacional e verificar recebimento de um evento autorizado, preservando a fila. Revogar a assinatura antiga após a troca. Usar assinatura própria para o fluxo de backup.
3. Confirmar e substituir, com autorização, a chave administrativa se a versão histórica ainda estiver ativa. Avaliar o bootstrap opcional `FELIPE_DEFAULT_PASSWORD` com o responsável. Preservar os hashes e as senhas individuais. Durante a revisão de incidentes, avaliar a possível exposição histórica de hashes sob regras públicas.
4. Guardar a configuração técnica e as credenciais em cofre, com responsáveis e registro de revogação. Registrar SHA, prazo e status de cada substituição. Uma reescrita do histórico exigiria decisão separada e não revogaria cópias que já saíram do GitHub.

## Sequência de publicação

### Etapa A — backend autenticado

No serviço existente, conferir o SHA `live`, a configuração, a instância única, o auto-deploy e a disponibilidade do artefato de retorno. Guardar as regras efetivamente ativas. Validar o UID técnico, o banco, as credenciais e as permissões com a arquitetura atual. Usar build `npm ci --include=dev && npm run build` e start `npm start`, com a versão Node verificada no serviço. A homologação local usou Node `24.22.1`.

| Local | Variáveis |
| --- | --- |
| Render | `NODE_ENV`, `PUBLIC_APP_ORIGIN`, `SESSION_SECRET`, `ADMIN_MASTER_KEY`, `REDIS_URL` |
| Identidade técnica no Render | `FIRESTORE_BACKEND_EMAIL`, `FIRESTORE_BACKEND_PASSWORD`, `FIRESTORE_BACKEND_UID`, `FIRESTORE_BACKEND_API_KEY`, `FIRESTORE_BACKEND_PROJECT_ID`, `FIRESTORE_BACKEND_DATABASE_ID`, `FIRESTORE_BACKEND_ALLOW_CLOUD` |
| Integrações já configuradas | `SHAREPOINT_WEBHOOK_URL`, `NETWORK_DB_PATH` quando houver montagem de rede, `FELIPE_DEFAULT_PASSWORD` apenas se o bootstrap ainda for necessário |
| Ambiente administrativo do backup | Identidade Firebase técnica, `CD_BACKUP_PASSPHRASE`, `CD_BACKUP_WEBHOOK_URL`, `CD_BACKUP_MAINTENANCE_CONFIRMED` e `CD_BACKUP_ALLOW_PRODUCTION_READ` durante a janela autorizada |

Depois da autorização de deploy, pausar novas confirmações durante a transição para evitar concorrência entre a instância anterior e a de reposição. Publicar o SHA candidato com as regras existentes. Confirmar identidade no log, endpoints, login com as contas existentes, funções por perfil, leitores do CD, bipagem individual e em lote, retomada, histórico, pausas, ranking, importação, exportação e SharePoint. Testes com dados fictícios ficam no ambiente isolado. Acompanhar por pelo menos 90 minutos e conferir a renovação de token e o retorno de um restart autorizado. Medir p95 de busca e confirmação, erros, CPU, memória, recuperação do cache e cotas reais antes de avaliar capacidade.

Se a Etapa A apresentar falha, suspender novas confirmações e devolver o serviço ao deploy anterior confirmado e compatível com as regras em vigor. Marcar as confirmações pendentes pelo ID antes de retomar. Confirmar configurações, saúde e auto-deploy após o rollback. O retorno do código não desfaz gravações nem reconstitui dados. [Rollback no Render](https://render.com/docs/rollbacks)

### Etapa B — regras restritivas

Avançar após comprovar a identidade técnica, a renovação e o retorno autenticado na Etapa A. Confirmar que o backup externo é recuperável e que o acesso direto de terceiros e integrações foi inventariado. Gerar a candidata com `scripts/render-backend-rules.mjs` e o UID real no ambiente autorizado. Revisar o diff, o banco e os 14 caminhos, ensaiar a regra correspondente no emulador e solicitar autorização específica para publicar. Confirmar o bloqueio direto e repetir a homologação operacional.

Se a transição falhar, suspender gravações afetadas e usar o artefato autenticado da Etapa A. Uma falha na própria identidade técnica exige recuperar a identificação autorizada no Firebase. Qualquer mudança de regra exige decisão específica. Conservar as filas locais e conciliar recibos antes de permitir reenvios.

## Backup periódico e riscos pendentes

Proposta para aprovação do CD. Capturar diariamente depois do fechamento do turno, com todas as gravações suspensas, incluindo importações e clientes externos. Dimensionar a janela com leituras, memória, tamanho e cotas. Conservar sete diários, quatro semanais e seis mensais, com expiração autorizada, proprietário definido e acesso restrito. Registrar data, tamanho, hash, inventário e recibo. Alertar o responsável se faltar arquivo confirmado no horário acordado, o hash divergir ou o fluxo falhar. Ensaiar a restauração em destino vazio antes da liberação e mensalmente durante a operação. Ajustar frequência, retenção, perda aceitável e prazo de recuperação com o responsável com base no primeiro ensaio corporativo. [Roteiro do fluxo exclusivo e da restauração](OPERACAO-DEFINITIVA.md)

O ambiente Microsoft precisa confirmar a licença existente, a pasta exclusiva, a criação idempotente do arquivo e o hash após download. O upload aceita arquivos criptografados de até 50 MiB antes da expansão base64. O tamanho, as leituras e a suspensão das gravações de produção ainda precisam ser confirmados. O bundle inicial do navegador tem cerca de 1,28 MB minificado (346 kB gzip). As medições emuladas orientam a homologação, com latência, capacidade, leitores físicos e acesso ao backup corporativo ainda pendentes.
