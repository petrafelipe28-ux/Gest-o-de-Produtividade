# Conciliação da migração para cd-produtividade

## Estado verificável antes desta alteração

- PR #40: branch de preparação; não é uma migração concluída.
- PR #41 foi mesclada em main, commit 8b8d7dd75da97d48707aa13ba28f87397e779739. As mudanças de backoff e créditos agrupados de orçamento são preservadas nesta integração.
- Último deploy consultado no Render: dep-dcg19fa9lscs73ag34o0, live, bdbbea5b3499451760742d02a3967a454e8c8500. Auto-Deploy desativado. Nenhuma publicação ou alteração de configuração foi feita nesta etapa.
- Consulta de quatro comandos Redis, somente leitura: 41.687 caixas canônicas; complemento com 456 caixas e cinco recibos; mesma revisão de origem; diário de lançamentos com revisão 240; outbox SharePoint com 5.534 campos. Campos de fila não equivalem a pedidos distintos.
- A captura histórica registrava 5.330 campos na outbox. Ela não prova o estado atual nem uma pausa global de todos os escritores.
- Estatística retornada pelo Upstash: 435.086 comandos mensais, 64.914 restantes no limite informado de 500.000; 53.251 comandos diários. Os números do provedor têm atraso de aproximadamente dois minutos. Não constituem medição antes/depois de uma migração, pois a autoridade não mudou.

## Problemas corrigidos no importador

1. O corte silencioso em 3.500 lançamentos foi removido. O plano inclui todos os lançamentos confirmados; o orçamento interrompe a execução com retomada por recibo, sem declarar o restante concluído.
2. Conflitos, quantidades inválidas, recibos malformados e divergências de tempos bloqueiam todas as gravações de negócio. O relatório de auditoria continua disponível com contagens.
3. Provisórios mantêm zero materiais e são preservados separadamente em config, com seus recibos originais. Isso não os transforma em lançamentos confirmados nem comprova que o runtime já os recupera.
4. Exclusões e comprovantes de correção são preservados. IDs, hashes, salts e autoria não são substituídos por valores novos.
5. Recibos determinísticos e precondições create-only impedem sobrescrita de documentos existentes. Resposta perdida exige localizar o recibo original; ausência ou divergência não gera confirmação.
6. Todo conteúdo de destino é relido e comparado após os commits; recibos sozinhos não são apresentados como validação integral do conteúdo.
7. Orçamento persistente em _migration_budgets, compartilhado entre execuções por dia do provedor, exige baselines explícitos de consumo. Reservas são feitas antes dos commits e não são devolvidas após falha incerta. Há margem operacional; o limite interno não substitui a medição real do Firebase nem contabiliza clientes externos que não participem do protocolo.
8. Importação exige declaração de pausa e digest exato da fonte auditada. A auditoria --audit não usa Redis, não grava documentos, não muda autoridade nem imprime linhas ou credenciais.

## Arquivos

Validação local executada com Node v24.24.0: 328 testes Node aprovados, 12 invariantes Lua aprovadas, TypeScript e build com NODE_ENV=production aprovados. A suíte usa o baseline histórico fixado pelo teste de equivalência; a primeira execução sem o checkout Git foi repetida com o arquivo histórico permitido pelo próprio teste. Os dez testes novos cobrem corte de registros, provisórios, tombstones, conflitos, reserva recusada, timeout, retomada, conteúdo corrompido e controles da CLI. Isto não equivale a testes reais de produção ou do novo Firebase.

- scripts/cd-migration-operational-import.mjs: CLI de auditoria e adaptador REST create-only.
- scripts/cd-migration-reconcile.mjs: conciliação pura, destinos explícitos, inventário agregado de pendências.
- scripts/cd-migration-executor.mjs: retomada, confirmação incerta, verificação integral e orçamento.
- scripts/cd-migration-self-test.mjs e tests/cd-migration-reconciliation.test.mjs: fixtures exclusivamente sintéticas.
- .github/workflows/cd-migration-reconciliation-audit.yml: somente leitura do arquivo cifrado já existente; secrets restritos ao passo de auditoria; sem token Redis e sem acesso de escrita a GitHub/Render.

## Uso e limites

O modo --audit usa os secrets de migração já existentes no runner e imprime apenas contagens, digest e revisão. O arquivo de referência continua preliminar. A autenticação e a decifragem reais precisam ter uma execução aprovada para serem afirmadas.

O modo --import não está acionado automaticamente. Além dos secrets existentes, exige CD_MIGRATION_PAUSED=yes, CD_MIGRATION_EXPECTED_SOURCE_DIGEST e baselines inteiros CD_MIGRATION_FIRESTORE_READS_BASELINE / CD_MIGRATION_FIRESTORE_WRITES_BASELINE, medidos antes do primeiro import do dia; devem permanecer iguais nas retomadas daquele dia. CD_MIGRATION_OPERATIONAL_ARCHIVE seleciona uma captura nova; ausência seleciona o arquivo histórico para auditoria. A declaração de pausa não paralisa o aplicativo: os escritores reais precisam estar parados antes da captura final. Não executar importação enquanto essa condição não puder ser comprovada.

Os documentos de caixas compactas, complementos de importação, diário histórico de caixas, estados de atividade, eventuais dados exclusivos do Firebase anterior e filas auxiliares ainda exigem conciliação e um adaptador de recuperação antes de qualquer handoff. Configurar REDIS_PRIMARY_TEMPORARY=false agora continuaria sendo incorreto. assertPrimaryModeCompatible e contingenciaAtiva não foram removidos ou contornados.

## Critério de ativação e rollback

Sem recuperação compacta validada no runtime, reconciliação do delta final, adaptação das funções administrativas que dependem do diário Redis, credenciais do novo projeto no Render e certificado verificável de transferência de autoridade, não publicar como migração concluída.

Antes do handoff: manter o deploy atual e seus diários. Após o handoff e qualquer nova gravação Firebase: usar um rollback autenticado que continue lendo o novo projeto e suas novas gravações. Não reativar a versão Redis como escritor nem restaurar um arquivo antigo sobre registros novos. Não excluir chaves Redis, arquivos de origem, documentos históricos ou filas para liberar um guard.

Limites oficiais Firebase Spark consultados: 50.000 leituras, 20.000 gravações e 20.000 exclusões por dia, 1 GiB armazenado. O dia de cota reinicia aproximadamente à meia-noite no horário do Pacífico, não no horário de São Paulo: https://firebase.google.com/docs/firestore/quotas.

## Evidências remotas obtidas nesta etapa

- Commit de integração da preparação com main: fdf4906721b3774746bcc683e799e02327f2091a, na PR #40. Não mesclado em main.
- [CI completa](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49368320154): instalação, testes Node, Lua, TypeScript e build aprovados. [Conciliação offline](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49368299952): aprovada.
- [Auditoria real somente leitura](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49368300249), job 151933904358, às 19:06:11 UTC de 14/12/2026: login no novo projeto e decifragem do arquivo existente aprovados; oito GETs Firestore, zero gravações, zero comandos Redis.
- Captura auditada: 5.458 linhas históricas, 3.924 linhas no diário; após conciliação, 5.339 confirmados e 578 provisórios. Quarenta exclusões preservadas; zero conflitos de IDs, quantidades, recibos ou tempos. Não somar partições com o diário: há sobreposição.
- O plano completo possui 6.353 destinos: 27 cadastros (oito contas e 19 separadores), 5.339 lançamentos confirmados, 578 provisórios em config, 176 recibos, 40 tombstones, 174 tempos de operação, 17 reinícios e dois controles. Isto é um plano validado contra a captura, não documentos efetivamente importados nesta etapa.
- O importador anterior selecionaria 3.500 dos 5.339 confirmados: faltariam 1.839 confirmados, além dos provisórios e controles não abrangidos por ele. Não foi executado para forçar uma carga parcial.
- Diário de caixas na captura: 14.774 campos, 14.768 upserts válidos, seis envelopes sem item, zero exclusões explícitas. Os seis não foram apagados nem tratados como exclusões; continuam preservados no arquivo e na fonte. As 1.628 caixas pendentes e 15 exclusões de intervalos também foram contabilizadas. A fila SharePoint permanece no Redis como recurso auxiliar.
- A captura possui revisão 227; o Redis consultado possui revisão 240. A leitura do novo processo Render recuperou 6.201 lançamentos após o diário, contra 5.917 na captura auditada. A diferença de 284 não foi descartada ou sobrescrita. Uma captura final precisa ocorrer após finalizar lotes e paralisar escritores de negócio.

## Mitigação publicada, sem trocar o banco

- Deploy dep-dcg3tdafngtc73cqdab0: live em 14/12/2026 às 19:10:42 UTC (16:10:42 de São Paulo), commit 8b8d7dd75da97d48707aa13ba28f87397e779739. É a otimização da PR #41, não a migração da PR #40.
- Logs do novo processo confirmam SHA, Redis ping de 1.173 ms, recuperação de cadastros e histórico, zero meses ausentes, RSS de 176 MiB e escuta 0.0.0.0:10000 após a recuperação.
- /api/ready observado no navegador: {"status":"ready","redisPrimary":true,"missingMonths":[]}. O Firebase não foi declarado como validado ou principal nesse deploy. Nenhuma variável ou regra foi alterada.
- Não foi medida indisponibilidade de ponta a ponta; tempo de build/deploy não deve ser apresentado como downtime.

## Recuperação compacta em validação

server/compactCaixasRecovery.ts reconstrói a cópia preliminar com contagens, índices das partes, IDs/códigos únicos, proveniência e checksum da raiz, incluindo a quantidade original de recibos. Não basta confiar no checksum que acompanha cada parte. Os três testes novos rejeitam substituição de parte mesmo com checksum local recalculado, ausência, duplicidade e metadados divergentes; data de captação ausente continua ausente.

O leitor não está conectado à liberação de gravações: sempre retorna authorityReady=false. A coleção preliminar ainda não é base canônica. O próximo passo remoto somente leitura verifica suas 57 partes sem repetir a decifragem do arquivo operacional, sem comandos Redis e sem alterações de produção.

O usuário confirmou que as credenciais técnicas no Render já pertencem ao novo projeto, mas a operação continua ativa e o uso diário do novo Firebase não pôde ser visualizado. Nenhum baseline de consumo real foi inventado. A importação de negócio e a troca de autoridade não foram acionadas.

[Verificação real da cópia compacta](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49370180139), job 151940577545, às 19:15:18 UTC de 14/12/2026: todas as 57 partes foram recuperadas; 42.143 caixas (41.687 base e 456 complemento), checksum integral da raiz conferido com os cinco recibos de origem. Foram 58 GETs, zero gravações e zero comandos Redis. A cópia permanece preliminar, sem promover revisão canônica. Commit edf825e1d0586bd92ea27c5cea12a36eeca80b82 na PR #40.

## Verificacao de continuidade - 16/12/2026

- HEAD remoto da branch `migration/cd-produtividade-preflight`: `89dbc492544b41a66ab49505dced1ef08774780c`. PR #40 permanece aberta e em rascunho; a CI `49384683172` terminou com sucesso. A branch de producao `main` permanece em `8b8d7dd75da97d48707aa13ba28f87397e779739`.
- Render: servico `gestao-produtividade-cd`, auto-deploy desligado, deploy live `dep-dcg3tdafngtc73cqdab0` no SHA `8b8d7dd75da97d48707aa13ba28f87397e779739`. `/api/health` e `/api/ready` responderam HTTP 200; a prontidao declarou `redisPrimary=true` e `missingMonths=[]`.
- A lista segura de nomes de variaveis diretas do Render inclui as credenciais Firebase de backend e `FIRESTORE_BACKEND_PROJECT_ID`, mas nao inclui `FIRESTORE_BACKEND_TARGET`. Variaveis vindas de grupos vinculados nao aparecem nessa lista; os valores nao foram consultados. Portanto, nao foi comprovada autenticacao no projeto novo a partir do processo atual, nem selecao de `cd-produtividade` pelo runtime.
- Logs consultados sem valores de ambiente incluem erros recentes de consulta a Base Geral, tratados pela aplicacao como indisponibilidade temporaria e sem classificar a caixa como avulsa. Isso nao e evidencia de perda ou de migracao.
- A operacao continua com Redis como autoridade. Nenhuma carga, escrita de negocio, mudanca de variaveis, cutover, merge ou deploy da PR #40 foi realizado nesta verificacao. Os bloqueios de pausa global, delta final, carga canonica e certificado de handoff permanecem.

A leitura seguinte reutiliza a cópia para comparar os seis envelopes sem item com as caixas compactadas, por código e updatedAt, além de reler o arquivo cifrado de alterações. Isso é uma investigação de dado inconsistente, não uma varredura da coleção nem uma autorização para inferir exclusões. Mesmo um registro encontrado sem updatedAt posterior não comprova qual era a alteração ausente.

## Resultado do cruzamento e persistência de cadastros

- [Cruzamento real](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49370930665), job 151943214272, às 19:19:14 UTC: os seis envelopes estão sem item e as seis caixas estão ausentes da cópia compacta. Zero versões posteriores foram encontradas nessa cópia. Foram 66 GETs no novo Firebase, zero gravações, zero comandos Redis. O snapshot histórico já disponível no repositório contém as seis com materiais positivos. Isso comprova a divergência entre versões, mas não a intenção de excluí-las.
- Uma leitura adicional opcional verifica exclusivamente _cache_snapshots/deleted_caixas no projeto antigo, sem token ou chave. Uma negativa de acesso é registrada e não provoca busca por credenciais, outro caminho ou contorno das regras. Somente um tombstone explícito correspondente ao ID/código pode provar a exclusão; a ausência na base atual não é tratada como tal.
- Defeito concreto em server/db.ts, addSeparador/updateSeparador/bulkUpsertSeparadores: estado em RAM e nomes do histórico podiam ser alterados antes de o Firestore confirmar. Criação e atualização assíncronas podiam responder sucesso mesmo em falha. Agora os cadastros são preparados separadamente, aguardam a confirmação, e somente então são publicados em memória. Falha no cache auxiliar depois da persistência não desfaz o cadastro confirmado.
- IDs de cadastros existentes, nomes, status, hashes e salts são preservados. Novos IDs usam aleatoriedade criptográfica para evitar colisão no mesmo milissegundo; não há migração de IDs existentes.
- tests/separadores-durability.test.mjs: três cenários aprovados localmente, cobrindo criação atrasada/falha, reativação/renomeação falha e importação incompleta. Importações com vários lotes Firestore ainda podem ter lotes já persistidos se um lote posterior falhar; não são apresentadas como transação global nem autorizam restauração sobre novos registros.

Validação local final desta revisão: 337 testes Node aprovados, TypeScript e build de produção aprovados. Os 12 testes Lua já haviam passado na integração desta branch; as alterações posteriores não modificaram scripts Lua. A CI remota da revisão anterior também foi aprovada. A nova revisão ainda precisa ter seu resultado remoto conferido antes de ser declarada homologada.

## Limitação de origem comprovada e correções finais

- [Consulta final somente leitura](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49372464526), job 151948686904, às 19:26:18 UTC: 66 GETs no novo projeto e uma tentativa de GET no documento conhecido de exclusões do projeto antigo. O projeto antigo retornou HTTP 429. Não houve retry, chave alternativa, consulta a outro caminho antigo, importação ou gravação. A causa específica do 429 não foi inferida: o corpo do erro não foi registrado. A evidência de exclusão continua indisponível.
- As quatro verificações remotas desta etapa somam 198 GETs no novo Firestore, além da única tentativa no projeto antigo. São contagens de chamadas explícitas, não uma medição da fatura ou da cota total. Nenhuma consulta varreu caixas_base.
- No snapshot histórico já disponível, as seis caixas ausentes da cópia atual possuem ID e materiais positivos. Nenhum desses valores foi reaplicado à operação: reaplicar sem provar a exclusão poderia ressuscitar um registro legitimamente removido. A origem precisa esclarecer a remoção, ou uma política explícita deve preservar a ambiguidade sem aplicar a alteração.
- Cadastro de separadores também passa a ter uma fila local de mutações, independente da fila de bipagens. Criação simultânea do mesmo nome não produz dois IDs. Falhas não bloqueiam permanentemente a fila. Exclusão aguarda o lote Firestore antes de alterar RAM/tombstones, e propaga erros. Novos testes verificam concorrência e exclusão recusada. A persistência dos tombstones e a recuperação estrita por autoridade ainda precisam integrar o handoff; esta correção não certifica a arquitetura inteira.
- ResourceBudgetManager usava um único ledger Firestore para projetos distintos. O destino opt-in cd-produtividade passa a usar namespace separado, mantendo o ledger antigo intacto. O baseline do novo projeto exige dia e FIRESTORE_USAGE_BASELINE_PROJECT=cd-produtividade; valores antigos não são reutilizados. Baseline desconhecido aparece como desconhecido, sem inventar saldo. Dois testes aprovados para a separação.
- O orçamento de importação e o orçamento de runtime ainda precisam de checkpoint compatível na troca, para não contabilizar a mesma franquia como duas reservas independentes. Não ativar a autoridade nova sem essa passagem de consumo.
- Upstash após a mitigação: 437.062 comandos mensais, 62.938 restantes no limite de 500.000; 55.227 no dia; armazenamento informado 38.194.960 bytes; faturamento retornado zero. Antes: 435.086 mensais e 53.251 diários. A diferença de 1.976 inclui startup e operação ativa; não é prova de redução da taxa em cargas equivalentes.

### O que ainda impede declarar a migração concluída

1. Captura final conciliada após escritores de negócio pausados e lotes finalizados; o usuário informou que a operação continua ativa.
2. Evidência dos marcadores antigos indisponíveis, ou tratamento explícito dos registros ambíguos, preservando rastreabilidade. Não interpretar item ausente como null.
3. Importação canônica real e conferência independente dos destinos; nenhum dos 6.353 destinos do plano foi gravado nesta etapa.
4. Conectar a recuperação compacta verificada e os provisórios/controles ao startup por autoridade, sem misturar caches antigos ou reexecutar diários obsoletos. O leitor foi implementado e testado; ainda não libera a operação.
5. Adaptar assertPrimaryModeCompatible e contingenciaAtiva com prova de handoff e portar os caminhos administrativos que dependem do diário Redis. As proteções atuais continuam ativas; não basta mudar flags.
6. Transferir a reserva consumida na migração para o orçamento operacional, concluir testes de recuperação/handoff com falhas e estabelecer rollback compatível com novas gravações no Firebase.
7. Só então publicar a candidata final, verificar o Firebase recebendo novas gravações, login real, SharePoint, token, exportações e reinício controlado. Essas validações não foram alegadas como aprovadas.

O deploy de mitigação está operacional. A primeira publicação de autoridade Firebase, a segurança final desse novo caminho e a liberação integral da arquitetura migrada ainda não estão comprovadas. Não pausar a operação por uma promessa de cutover enquanto os pré-requisitos de software não estiverem preparados. A limitação dos backups operacionais permanece: não foi comprovada restauração integral de todo o Firestore antigo.

### Validação final da candidata

Executados novamente após a separação de orçamento e a fila de cadastros: **341 testes Node, 12 testes Lua, TypeScript e build de produção aprovados localmente**, em Node v24.24.0. Isso inclui 30 mil caixas fictícias, cinco operadores, exportação Excel de seis abas em paralelo, falhas de dependências, retomada e duplicidade. A CI remota da revisão 4f10d95ba54be6361a4f84c659e80ad7838f512e também aprovou instalação, 337 testes Node, Lua, TypeScript e build; a última revisão precisa confirmar sua própria CI. Render executa Node v24.14.1; seu startup real foi observado somente para a mitigação em main, não para a troca de autoridade candidata.

Nenhum novo serviço, banco, upgrade ou painel foi criado. As alterações novas desta etapa permanecem na PR #40. A autoridade de produção permanece Redis; o novo Firebase contém as cópias preliminares já existentes. Nenhuma regra, senha, chave de aplicação, URL de integração ou flag de autoridade foi alterada nesta etapa.

## Revalidacao antes de qualquer escrita - 16/12/2026

- PR #40 continua aberta e em rascunho. Base `main` em `8b8d7dd75da97d48707aa13ba28f87397e779739`; head `d4974c2b969b8aab607a6de8a3c5c06487f49589`. A CI `49813063980` do head terminou com sucesso: 362 testes Node, 12 invariantes Lua, typecheck e build. Esses testes nao representam reconciliacao nem teste funcional real no Firebase.
- Render permanece ligado a `main`, com auto-deploy desligado. O deploy live e `dep-dcg3tdafngtc73cqdab0`, SHA `8b8d7dd75da97d48707aa13ba28f87397e779739`. `/api/ready` respondeu HTTP 200 com `redisPrimary=true` e `missingMonths=[]`. Nenhuma variavel teve seu valor lido ou alterado.
- A verificacao atual de artefatos GitHub retornou zero artefatos disponiveis. O arquivo operacional historico foi armazenado no proprio Firestore novo em `_migration_operational_archive`: manifesto `aa8d392efb613825dd6b8135bd8c60cd76607768ead5aa95b6218fc33bb74ab7`, sete partes cifradas, oito gravacoes e sete leituras de verificacao na execucao original. A decifragem confirmou igualdade com aquela captura, mas o arquivo esta no mesmo projeto destino e nao comprova backup independente nem restauracao isolada.
- A copia compacta de caixas foi verificada historicamente com 42.143 registros em 57 partes e checksum de raiz, por 58 leituras e sem escritas naquela verificacao. Ela continua sendo snapshot preliminar; nao prova reconciliacao total do Firestore antigo ou carga canonica.
- Nao foi feita nova leitura de conteudo do Firestore nem do Redis nesta revalidacao. A captura operacional auditada e historica, nao uma captura final; os registros anteriores mostram revisao 227 na captura contra revisao 240 no Redis consultado, e diferenca de 284 lancamentos entre recuperacoes. Os seis envelopes sem prova de exclusao continuam em quarentena. A tentativa anterior no documento antigo de exclusoes retornou HTTP 429 e nao foi repetida.
- A restauracao integral do backup em ambiente isolado, a captura congelada atual, a reconciliacao por documento, a importacao canonica e a persistencia apos reinicio continuam sem evidencia. Nenhuma escrita de negocio, mudanca de autoridade, alteracao de regra, deploy ou merge foi executado nesta revalidacao.

## Diagnostico controlado - 16/12/2026

Esta verificacao foi somente leitura. Nenhuma captura de conteudo, comando Redis de negocio, escrita Firestore, alteracao de configuracao ou deploy foi iniciado.

- PR #40 continua aberta, em rascunho e mergeable. Base `main` SHA `8b8d7dd75da97d48707aa13ba28f87397e779739`; head `15fd4d4d184fc2724b558ac5e38028d7dc3c57c6`. A CI associada ao head terminou com sucesso; isso valida o commit, nao a migracao de dados.
- Render continua na branch `main`, auto-deploy desligado, deploy live `dep-dcg3tdafngtc73cqdab0` no SHA `8b8d7dd75da97d48707aa13ba28f87397e779739`. `/api/ready` respondeu HTTP 200: `redisPrimary=true`, `missingMonths=[]`. Nenhum valor de variavel de ambiente foi consultado.
- Upstash identifica a instancia `CD Produtividade` como free, regiao primaria `sa-east-1`, com eviction habilitado e sem consistencia forte. O recurso anuncia limiar de memoria de 67.108.864 bytes; a estatistica de armazenamento mais recente foi 38.143.529 bytes (~57% desse limiar). Esse comparativo e indicativo do recurso e nao demonstra sozinho quanto dos dados de negocio esta sob risco de eviction.
- Estatisticas agregadas mais recentes retornaram 2.340 comandos no periodo diario (2.188 leituras e 152 escritas) e 458.757 requisicoes mensais (393.423 leituras e 65.334 escritas), contra o limite configurado de 500.000 requisicoes mensais na base. O contador mensal esta em ~91,8% do limite; a janela de medicao do provedor tem atraso e os totais nao identificam quais dados ou rotas geraram cada comando. Nao foi possivel obter latencia/anomalias pelo endpoint de Insights, que respondeu `INVALID_ARGUMENT`; a serie de keyspace tambem apresentou descontinuidade e nao foi usada como contagem confiavel de chaves.
- Os metadados do Render mostram as variaveis por nome, incluindo `REDIS_PRIMARY_TEMPORARY`, `FIRESTORE_BACKEND_*`, `FIRESTORE_INCREMENTAL_SYNC_AUTHORIZED` e `LANCAMENTOS_ESPELHAR_FIREBASE`; valores nao foram lidos. O readiness confirma Redis primario. No codigo desta revisao, o espelhamento diario retorna sem gravar quando Redis e primario, quando ha historico incompleto ou quando a autorizacao incremental nao esta explicitamente habilitada. Nao se deve remover esses bloqueios sem provar cobertura e conciliacao do outbox.
- Nao ha conector Firestore/Firebase disponivel nesta sessao. Por isso, projeto/database, regras implantadas, indices, colecoes atuais, erros recentes e colisao/conteudo de documentos nao puderam ser consultados novamente. As observacoes anteriores sobre o destino permanecem historicas, nao verificacao atual.
- O anexo desta instrução termina truncado em `Registros inv...`; as fases posteriores e eventuais critérios adicionais nao estavam presentes no arquivo recebido.

### Decisao operacional

Nao executar captura, importacao, escrita de teste ou cutover. A aplicacao esta ativa e ainda grava no Redis; nao ha pausa global demonstrada. Tambem faltam backup independente restaurado em ambiente isolado, inventario/conferencia atual do Firestore e resolucao das seis exclusoes ambiguas ja registradas. Os dados mensais do Upstash justificam acompanhamento e mitigacao de carga, mas nao autorizam trocar a autoridade. Preservar as protecoes, evitar leituras amplas ou retries no documento antigo que retornou 429, e preparar plano de contencao reversivel e medido antes do handoff.

### Resultado das fases observaveis

- Diagnostico de aplicacao, Render e estatisticas agregadas do Redis: parcial; sem latencia confiavel, perfil de comandos conclusivo ou inspeccao atual do Firestore.
- Backup independente e restauracao isolada: pendente.
- Reconciliacao atual por identificador entre Redis e Firestore: pendente.
- Escrita/importacao e validacao funcional do destino: nao executadas com seguranca.
- Handoff, persistencia apos reinicio e rollback com gravacoes novas: pendentes.

## Solicitacao de troca de autoridade e erro no import picking - 16/12/2026

Nova verificacao solicitada pelo operador. Nenhuma flag foi alterada e nenhum lote foi importado.

- `/api/ready` continua HTTP 200, `redisPrimary=true`, `missingMonths=[]`. Render continua na branch `main`, auto-deploy desligado. A listagem de nomes de variaveis diretas nao contem `FIRESTORE_BACKEND_TARGET` nem os nomes de baseline de uso Firestore; grupos vinculados nao aparecem na listagem, portanto nao e possivel concluir que estejam ausentes. Valores secretos nao foram lidos.
- `/api/admin/resources`, que apresentaria reservas e baselines internos, respondeu HTTP 401 sem sessao administrativa. A aplicacao registra `quotaConfirmed:false` no snapshot de recursos; nao foi possivel observar consumo atual do projeto Firebase nem confirmar o saldo diario do destino. O limite interno estimado nao substitui o medidor do Firebase e nao inclui clientes ou processos externos.
- A troca de uma flag isolada nao e um procedimento valido: se `FIRESTORE_BACKEND_TARGET=cd-produtividade`, o startup exige certificado `config/migration_authority_v1`, identidade validada, revisoes Redis congeladas iguais ao certificado e lease do escritor Firebase. Sem esse certificado, o startup falha. Se o destino nao estiver selecionado, `assertPrimaryModeCompatible` bloqueia o startup quando encontra o diario Redis de caixas com alteracoes. O estado atual nao foi provado compativel com nenhuma dessas condicoes.
- Diagnostico do erro de caixas no picking: `resolvePickingBaseMissing` usa a copia operacional local. Com Redis primario, para uma caixa ausente nessa copia, retorna `missing` sem consultar o Firestore. O importador recusa o lote com `Caixa sem correspondencia na fonte consultada` quando provisórios nao foram autorizados. Portanto, uma caixa que existe no Firestore mas ainda nao esta no snapshot Redis pode aparecer como nao encontrada. Codigo invalido, duplicidade/colisao caixa-pedido e materiais ausentes ou nao positivos tambem impedem confirmacao. A regra atual protege a cota e nao confunde consulta indisponivel com ausencia, mas nao confirma a causa de um identificador especifico.
- Nao foi possivel obter o endpoint administrativo ou uma tentativa recente identificavel de importacao com a sessao disponivel. A configuracao Upstash indica eviction habilitado; nao ha evidencia nesta verificacao de que uma chave especifica tenha sido removida. Nao afirmar eviction como causa do picking.
- O plano gratuito Firestore Standard oferece 50.000 leituras, 20.000 escritas e 20.000 exclusoes por dia, 1 GiB armazenado e 10 GiB de transferencia mensal; a cota reinicia por volta da meia-noite do Pacific Time ([precos](https://firebase.google.com/docs/firestore/pricing), [limites](https://firebase.google.com/docs/firestore/quotas)). Sem leitura do medidor atual e do consumo de todos os clientes do projeto, nao se pode definir um lote que garanta nao ultrapassar a franquia.

Decisao: manter Redis como primario e nao importar agora. Antes de uma transferencia em lotes, obter baseline diario do projeto destino, backup independente validado, captura/revisao atual congelada da origem, conciliacao dos destinos e certificado de handoff. Para o picking, reconciliar especificamente os identificadores ausentes entre snapshot Redis e fonte canonica, sem marcar como avulso qualquer item cuja consulta ou origem nao esteja comprovada.
