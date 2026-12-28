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

### Protecao de cota antes do handoff

O runtime do Firebase novo agora recusa leituras, gravações ou exclusões sem baseline medido do dia atual do provedor (Pacific Time) para `cd-produtividade`, ou orçamento de leitura/gravação herdado de certificado validado. O baseline manual precisa conter timestamp ISO com fuso nos últimos cinco minutos; contador ausente, inválido, futuro ou de outro dia bloqueia a operação. Uma virada do dia Pacific invalida reservas em memória. Exclusões têm limite e ledger próprios; o certificado atual não herda uso de exclusões, então elas exigem medição atual mesmo após o handoff. No Render, configure `FIRESTORE_USAGE_BASELINE_PROJECT=cd-produtividade`, `FIRESTORE_USAGE_BASELINE_DAY`, `FIRESTORE_USAGE_BASELINE_AT`, `FIRESTORE_DAILY_READS_BASELINE`, `FIRESTORE_DAILY_WRITES_BASELINE` e `FIRESTORE_DAILY_DELETES_BASELINE`. O finalizador e o importador também exigem `CD_MIGRATION_FIRESTORE_BASELINE_PROJECT=cd-produtividade`, `CD_MIGRATION_FIRESTORE_BASELINE_DAY` igual ao dia Pacific corrente, `CD_MIGRATION_FIRESTORE_BASELINE_AT` recente e os três contadores inteiros medidos. Foram removidos os valores presumidos de 10.000 leituras e 5.500 gravações do finalizador. O limite interno deixa 10% de margem; não mede nem controla clientes Firebase externos, logo o baseline não é uma garantia da cota total sem inventário e pausa comprovada desses clientes.

## Fechamento dos bloqueios de pre-migracao — 16/12/2026

### Evidencias locais e de servicos

- Revisao do diff: `PASS` para os caminhos alterados. O Firebase novo exige projeto configurado igual a `cd-produtividade`, projeto do backend correspondente, dia do provedor, timestamp ISO recente (ate 5 minutos, tolerancia futura de 30 segundos) e contadores inteiros seguros para leituras, gravacoes e exclusoes. O controle falha fechado antes de usar reservas locais quando a medicao esta ausente, invalida, velha ou atravessa a virada do dia Pacific. As operacoes de exclusao tem reserva separada. O orcamento herdado do certificado legado so cobre leituras/gravacoes; nao libera exclusoes sem medicao.
- Testes direcionados de reconciliacao, limites do SDK Firestore e `ResourceBudgetManager`: `PASS`, 37/37. Incluem projeto/dia incorretos, baseline ausente ou vencido, contadores malformados, relogio futuro, virada Pacific, falha fechada mesmo com creditos locais e compatibilidade de certificado herdado.
- `npm run lint` (`tsc --noEmit`): `PASS`.
- `npm run build`: `PASS`; Vite indicou um bundle cliente maior que 500 kB.
- Suíte Node completa (60 arquivos) em Windows: `FAIL/INCONCLUSIVE` para validacao integral. O runner encontrou falhas no harness de testes com caminhos Windows (`C:\C:\...`) e bundles ESM usando `dotenv`/`fs` por dynamic require; a primeira execucao tambem teve saida excessiva truncada. Isso nao e registrado como aprovacao da suite. Reexecutar em CI/Linux e necessario. A instalacao local informou scripts de dependencias ignorados, uma limitacao adicional deste ambiente.
- `git diff --check`: `PASS` depois desta atualizacao.
- Upstash, consulta somente leitura em 16/12/2026: 459.207 comandos mensais de 500.000 (91,84%); 393.853 leituras, 65.354 gravacoes, 38.143.283 bytes de armazenamento. No periodo diario: 2.584 comandos (2.427 leituras, 157 gravacoes) e 31.959.109 bytes de trafego. Os agregados do provedor podem atrasar cerca de dois minutos e nao identificam chave, cliente ou processo. Configuracao informa eviction habilitado e maxmemory de 67.108.864 bytes; nao foi verificada eviction de chave especifica.
- Render, consulta somente leitura em 16/12/2026: `gestao-produtividade-cd`, branch `main`, auto-deploy desligado, instancia unica Free, manutencao desabilitada, servico ativo. Nenhuma variavel ou configuracao foi alterada; nao houve pausa nem deploy.
- Firebase: baseline `INCONCLUSIVE`. Nao ha conector Firebase disponivel nesta sessao; consulta administrativa anterior respondeu HTTP 401. Nenhum uso real do projeto foi obtido. Portanto leituras, gravacoes, exclusoes, uso por cliente/servico, saldo restante e projecao da migracao sao desconhecidos. Contadores internos da aplicacao nao substituem o medidor do projeto. Os limites Spark publicados sao 50.000 leituras, 20.000 gravacoes e 20.000 exclusoes por dia; reinicio aproximado a meia-noite Pacific ([quotas Firestore](https://firebase.google.com/docs/firestore/quotas), [monitoramento de uso](https://cloud.google.com/firestore/docs/monitor-usage), [precos](https://firebase.google.com/docs/firestore/pricing)). Dashboard, metricas de monitoramento e faturamento podem ter escopo/atraso diferentes; nao foi possivel atribuir consumo aos clientes sem metrica observavel por identidade.

### Escritores, backup e reconciliacao

- Inventario estatico de escritores do servico: `PASS` parcial. Rotas mutadoras estao em `server.ts` (lancamentos, picking/caixas, produtos, separadores, tempos de operacao, usuarios/sessoes, configuracao/sincronizacao e `/api/firebase/sync`). Existem escritas indiretas/outbox e retentativas em `server/db.ts`, `server/lancamentosContingencia.ts`, `server/caixasConfirmedChanges.ts`, `server/caixasImportacaoPendente.ts`, `server/recoveryPortal.ts`, modulos de cache/indexacao e reconstrucao. Timers ativos incluem reconciliacao de picking, retries de recuperacao, fila/reconciliacao SharePoint e persistencia de chaves em reconexao Redis. `scripts/consolidate_caixas.ts` e processos/workflows externos tambem podem escrever.
- Identidade completa de todos os clientes/cron externos, confirmacao de pausa, drenagem de operacoes em voo e checkpoint: `PENDING/INCONCLUSIVE`. Nao existe evidencia de barreira operacional observada; Render estava ativo com manutencao desativada. Nenhum escritor foi pausado.
- Backup independente fora de Redis e do Firestore de destino, com verificacao criptografica e restauracao isolada comparada: `PENDING`. Arquivo historico no Firestore destino nao e copia independente validada. Nenhum dado de negocio foi capturado nesta etapa.
- Inventario atual e reconciliacao Redis/Firestore por identificador: `PENDING`. Nenhuma chave de negocio Redis nem documento Firestore foi lido. As seis exclusoes ambiguas anteriormente registradas seguem `PENDING`, sem restauracao ou exclusao.

### Matriz de decisao

| Item | Estado | Evidencia / bloqueio |
|---|---|---|
| Protecao local de baseline, contadores e quota por operacao | PASS | Revisao do diff e 37 testes direcionados |
| Typecheck e build | PASS | `npm run lint`; `npm run build` |
| Suite completa e testes de integracao em ambiente compativel | INCONCLUSIVE | Falhas do harness Windows; CI/Linux pendente |
| Baseline real total de `cd-produtividade` e margem | INCONCLUSIVE | Sem metrica autentica; HTTP 401 anterior |
| Projecao da carga de migracao contra saldo real | INCONCLUSIVE | Baseline total e carga atual nao observados |
| Inventario e pausa comprovada de todos os escritores | PENDING | Somente inventario estatico parcial; sem pausa/drain/checkpoint |
| Backup independente com restore isolado e comparacao | PENDING | Nao produzido/restaurado |
| Inventario/reconciliacao atual e seis exclusoes | PENDING | Sem leitura atual de origem/destino |
| Producao sem alteracao; Redis permanece autoridade | PASS | Nenhuma importacao, flag, pausa ou deploy executado; Render reporta branch main e auto-deploy off |

### Decisao objetiva

**1. Migracao bloqueada.** Os testes direcionados, typecheck e build validam parte das protecoes locais, mas o handoff seguro nao esta comprovado: falta baseline do provedor, pausa e drenagem verificadas dos escritores, backup restaurado isoladamente e conciliacao atual, incluindo seis exclusoes ambiguas. Nao iniciar importacao canonica nem cutover. Manter Redis como autoridade ate que cada bloqueio tenha evidencias auditaveis e a suite completa passe em ambiente compativel. Nenhuma acao de producao foi realizada nesta verificacao.

## Nova solicitacao de cutover - 16/12/2026

- O Firebase CLI autenticado confirmou o projeto `cd-produtividade`, Firestore Standard `(default)`, regiao `nam5`. O indice composto `(operadorId, timestampConfirmacao)` foi publicado; a consulta posterior retornou `CREATING`, sem confirmacao de prontidao.
- Render consultado ao vivo: `gestao-produtividade-cd` esta ativo em `main`, auto-deploy desligado, manutencao desabilitada. As variaveis diretas incluem `REDIS_PRIMARY_TEMPORARY` e `FIRESTORE_BACKEND_*`, mas nao `FIRESTORE_BACKEND_TARGET`; variaveis de grupos vinculados nao sao visiveis por esta consulta.
- O banco Upstash `CD Produtividade` esta no plano Free, ativo em `sa-east-1`, com eviction habilitado. A solicitacao de backup manual foi recusada pelo provedor porque backups manuais exigem plano pago.
- A autoridade nao foi alterada e nenhum dado de negocio foi importado. O finalizador exige manutencao confirmada, captura/freeze da origem, conciliacao, baseline de cota e certificado `config/migration_authority_v1`; o runtime valida esse certificado e revisoes antes de aceitar Firestore como primario. Esses requisitos ainda nao tem evidencia atual nesta sessao.
- O indice enviado e as otimizacoes locais de consulta nao foram implantados no Render. `npm run lint` passou (`tsc --noEmit`).

## Auditoria da missao Firestore primary - 16/12/2026

### Estado dos recursos

- Render consultado novamente: servico ativo, branch `main`, auto-deploy desligado, manutencao desabilitada. Deploy live `dep-dcg3tdafngtc73cqdab0`, commit `8b8d7dd75da97d48707aa13ba28f87397e779739`. As variaveis diretas incluem `REDIS_PRIMARY_TEMPORARY` e credenciais Firebase, mas nao `FIRESTORE_BACKEND_TARGET` nem as variaveis diretas de baseline Firestore; grupos de ambiente vinculados nao aparecem na listagem.
- O checkout esta na branch `migration/cd-produtividade-preflight`, HEAD `fc4b212cba308277703c05b2ee4c4e925dff35d9`, correspondente ao head remoto do PR #40, que permanece aberto como rascunho. O repositório do Render e o remoto local sao aliases do mesmo projeto GitHub; a branch `main` implantada continua no commit anterior.
- Firestore `projects/cd-produtividade/databases/(default)`: Standard, `nam5`, retencao de versao de 3600s, protecao contra exclusao e PITR desabilitados. O indice de `tempos_operacao` para `(operadorId ASC, timestampConfirmacao ASC)` foi confirmado `READY`. Nao ha outros indices compostos ou overrides registrados.
- Upstash `CD Produtividade`: Free, `sa-east-1`, eviction habilitado. Backup gerenciado manual indisponivel neste plano. O exportador logico cifrado `scripts/cd-migration-capture.mjs` existe, pagina hashes com `HSCAN`, valida contagens/revisoes e limita chamadas; nao foi executado porque nao ha pausa de escritores verificada nem credenciais de captura disponiveis nesta sessao.

### Codigo, seguranca e validacao

- O codigo de migracao existe na branch de preflight; nao esta em `main` nem no deploy live. O handoff depende de captura final, conciliacao, baseline medido, importacao/verificacao do conteudo e certificado de autoridade. A configuracao direta atual nao seleciona Firestore como primario.
- `firestore.rules` no checkout permite leituras sem autenticacao e contem regras `allow read, write: if true` para colecoes de operacao/configuracao. Nao foi possivel ler as regras publicadas pela CLI; portanto, o estado remoto das regras e `INCONCLUSIVE`. Nao publicar a migracao ate confirmar e corrigir/testar as regras destinadas ao modelo de identidade do servidor.
- `npm run lint` (`tsc --noEmit`): PASS. `npm run build`: PASS, com aviso de bundle cliente acima de 500 kB. Testes Node locais: 267/291 PASS, 24 FAIL. Falhas incluem importacao de caminhos `C:\\C:\\...` no harness Windows, testes de boot/handoff Firestore e fixtures de durabilidade/Redis; a suite nao prova o cutover. Python/Lua nao estao instalados neste ambiente, entao as invariantes Lua nao foram executadas agora.
- Nao foi executado CRUD real na nuvem, teste com Redis indisponivel, teste de persistencia apos reinicio, teste de concorrencia real, teste funcional completo ou reconciliacao integral entre origem e destino. Nenhum registro de negocio foi criado ou alterado nesta auditoria.

### Atualizacao da auditoria — 16/12/2026, 20:45 UTC

Esta atualizacao substitui os pontos acima que diziam que o indice continuava `CREATING`, que nao havia CRUD sintetico na nuvem e que as regras locais ainda permitiam acesso publico. O estado remoto publicado das regras continua sem leitura direta nesta sessao.

- Render consultado ao vivo: `gestao-produtividade-cd` ativo, branch `main`, auto-deploy desligado, manutencao desabilitada, plano Free e uma instancia. Continua sem a variavel direta `FIRESTORE_BACKEND_TARGET`; tem `REDIS_PRIMARY_TEMPORARY`, `REDIS_URL` e credenciais Firebase. Nenhuma configuracao foi alterada.
- Upstash consultado ao vivo: `CD Produtividade`, ID `56057a24-719f-46d8-ad24-412dcc00d3cf`, ativo no plano Free em `sa-east-1`, eviction habilitado e consistencia regional indicada como nao consistente. Estatistica do dia: 5.578 comandos (5.306 leituras e 272 gravacoes). Metricas de trafego nao sao backup, inventario por chave nem prova de completude.
- Inventario Redis somente leitura: `DBSIZE=28`; `INFO keyspace` informa 28 chaves e `INFO stats` informa `expired_keys=0`, `evicted_keys=0`. `HLEN` retornou 41.689 campos em `base:caixas:v2`, 887 em `base:caixas:redis_primary:v1`, 14.774 em `upstash:caixas_base:confirmed_changes:v1`, 33.938 em `upstash:lancamentos:contingencia:v1`, 15 em `cd:produtividade:intervalos-excluidos:v1` e 5.614 em `sharepoint:pedidos:outbox:v1`; o manifesto de lancamentos tem 303 bytes. Sao contagens estruturais pontuais, nao contagens de registros conciliados nem verificacao dos conteudos. Nenhuma linha/payload foi impressa ou exportada.
- Firebase CLI autenticado: projeto `cd-produtividade`; `firestore:indexes` confirmou o indice de `tempos_operacao` por `operadorId ASC`, `timestampConfirmacao ASC` e `__name__ ASC`. O estado operacional do indice e READY conforme verificacao anterior no console/administracao; nao foi criado outro indice.
- Regras locais propostas agora negam leitura/escrita anonima e para UID diferente do backend, validam gravacoes e mantem default deny. Emulator Firestore real: `tests/firestore-rules.test.mjs` PASS 3/3 (negacao publica/UID alheio, CRUD validado com UID do backend, validadores e consulta indexada). Build `npm run build`: PASS; `npm run lint` (`tsc --noEmit`): PASS. Build conserva aviso de bundle cliente de 1.353,57 kB.
- Canary de CRUD sintetico no projeto Firestore real: GitHub Actions run `49899732507` PASS. Um documento descartavel em `_migration_checks` foi criado, consultado, atualizado, lido novamente e apagado com precondicao; `redisCommands=0`. Isso valida apenas identidade/conectividade e esse caminho sintetico, nao importa dados de negocio, nao valida toda a aplicacao e nao demonstra comportamento do sistema com Redis indisponivel.
- A suite Node completa executada nesta etapa anterior teve 267 PASS e 24 FAIL (291 no total), incluindo falhas do harness Windows e caminhos de persistencia/fixtures. Portanto regressao integral permanece FAIL/INCONCLUSIVE. Testes de indisponibilidade Redis/Firestore, reinicio, concorrencia real e aplicacao completa ainda nao passaram.
- Reexecucao da suite Node em 16/12/2026 no Windows nao terminou nem emitiu progresso durante aproximadamente dois minutos; foi interrompida. Mantem-se como ultimo resultado completo o 267/291 acima, sem tratar esta repeticao como aprovacao.
- PR #40 continua aberta, rascunho e mergeable; head `7b633fa2c75d7217673997ac5822fd2f3b6a2c9e`; nao foi mesclada nem implantada.
- Nenhuma captura/exportacao de negocio foi executada, nenhum dado foi reconciliado/importado, nenhum escritor foi pausado, e nenhuma regra/variavel foi alterada no ambiente publicado. Permanecem pendentes backup logico restauravel, conciliacao integral (inclusive seis exclusoes ambiguas), baseline de cota real, validacao do app com Redis indisponivel, handoff/certificado e deploy.

**Decisao atualizada: BLOQUEADA; Firestore ainda nao e autoridade da producao.** O canary e as regras do emulador elevam a evidência de validacao tecnica, mas nao satisfazem os requisitos de transferencia de dados e autoridade. Nao emitir certificado de sucesso.

## Correcao de harness e nova validacao — 17/12/2026

- Causa reproduzida de falhas Windows: filtros esbuild em testes usavam `server/arquivo.ts` e nao correspondiam ao caminho `server\arquivo.ts`; mocks nao eram aplicados e alguns testes importavam Firebase real. Os filtros agora aceitam ambos os separadores. Causa adicional em dois testes: `pathToFileURL(URL.pathname)` duplicava o prefixo `C:\`; agora a importacao usa a URL `file:` original. O comparativo de relatorios agora normaliza CRLF antes de procurar delimitadores, mantendo a comparacao funcional.
- Os quatro arquivos que falhavam na primeira repeticao foram corrigidos: `caixas-recovery.test.mjs`, `operation-report-equivalence.test.mjs`, `production-summary.test.mjs` e `firestore-rules.test.mjs`. Tambem foram corrigidos os demais harnesses com o mesmo filtro Windows, evitando falhas latentes em suites individuais.
- A suite geral omite a execucao das tres regras quando o emulador nao esta ligado; a cobertura e executada em passo dedicado na validacao final da PR, com Firebase CLI `15.40.0`. Teste geral local: **367 aprovados, 0 falhos, 3 reservados ao emulador**; terminou naturalmente em 33,3 s, sem `--test-force-exit`. Emulator Firestore: **3/3 aprovados**. Total combinado nesta execucao: **370 aprovados, 0 falhos**.
- `npm run lint`: PASS. `npm run build`: PASS, mantendo aviso de bundle cliente de 1.353,57 kB. Os testes Lua locais nao foram executados: neste Windows ha apenas aliases da Microsoft Store para Python e nenhum interpretador Lua. A CI da PR deve validar Lua em Ubuntu.
- Render e PR consultados novamente em 17/12: servico segue em `main`, auto-deploy desligado, manutencao desligada; `FIRESTORE_BACKEND_TARGET` continua ausente e a variavel de modo Redis continua configurada. PR #40 aberta, em rascunho, head anterior `7b633fa2c75d7217673997ac5822fd2f3b6a2c9e`. Nenhum deploy, alteracao de variavel ou mudanca de autoridade foi feito.
- Upstash somente leitura em 17/12: `CD Produtividade` permanece ativo no plano Free em `sa-east-1`; estatistica consultada reportou 582 comandos no dia (544 leituras, 38 gravacoes), sujeita ao atraso do provedor. A contagem estrutural Redis e HLENs do dia 16/12 acima nao sao um snapshot consistente, prova de integridade ou base para cutover.

### Estado de migracao

Os testes corrigidos removem bloqueios do harness e validam regressao local; nao conciliam os dados atuais. As seis caixas continuam ausentes da copia compacta, com envelopes sem `item`; nao ha tombstone comprovado. O acesso ao documento conhecido de tombstones antigos respondeu HTTP 429 na tentativa historica. Captura final consistente, revisao de destino, zero divergencias, teste real da aplicacao sem Redis, autorizacao da transferencia de autoridade e deploy continuam pendentes. **STATUS: BLOQUEADA; nao emitir certificado e manter a PR em rascunho.**

### Decisao

**STATUS: BLOQUEADA; autoridade nao transferida.** Nao gerar certificado de sucesso e nao alterar as variaveis de producao enquanto pausa/captura, backup logico verificado, regras seguras, baseline, carga/reconciliacao e testes de integracao permanecerem sem evidencia. O Firestore e o destino configurado e indexado, mas Redis continua primario na producao.

### Validacao local continuada — 17/12/2026

- `npm run lint` (`tsc --noEmit`): PASS nesta branch.
- Suíte Node completa com o runtime Node do ambiente: 371 testes encontrados, 368 aprovados, 0 falhos e 3 legitimamente reservados ao emulador. A execução terminou naturalmente.
- `npm run build`: PASS nesta sessão.
- Auditoria sintética de reconciliação e recuperação: o compilador em lote continua rejeitando destinos acima de 750 kB com diagnóstico somente de coleção e tamanho, sem registrar ID ou payload.
- Nenhuma credencial de produção nova foi criada ou publicada nesta sessão. Nenhuma escrita foi executada no Redis ou no Firestore de produção, nenhuma captura operacional foi iniciada e nenhuma variável do Render foi alterada.
- Permanecem pendentes: captura final congelada, backup restaurável, reconciliação integral, resolução das seis exclusões ambíguas, baseline medido da cota do provedor, execução real sem Redis, confirmação humana do cutover e deploy controlado.

### Continuacao operacional — Etapa A — 17/12/2026

- Autorizacao recebida para pausa controlada, captura final, backup restauravel, reconciliacao e preparacao de cutover/rollback.
- Baseline informada pelo responsavel: limite de 50.000 leituras/dia e 20.000 gravacoes/dia. O codigo de protecao ja usa limites padrao iguais, mas o painel do provedor ainda nao foi consultado e o consumo atual nao foi confirmado.
- Branch verificada: `migration/cd-produtividade-preflight`.
- Commit verificado: `61054d3498c0d005987272d884995bd0985a7977`.
- Endpoint remoto `/api/ready` respondeu `status=ready` e `redisPrimary=true`. Nao confirmou manutencao ativa nem commit; portanto nao existe evidencia local de pausa.
- Consulta ao Render com timeout na primeira tentativa; uma nova tentativa terminou com resposta remota valida.
- Testes offline direcionados: 25 aprovados, 0 falhos, incluindo reconcilicao sintetica, handoff, snapshots compactos, reservas e diagnosticos seguros de documento.
- Nenhuma credencial local de Render, Redis somente leitura, Firestore ou janela de migracao estava presente nesta sessao. Nenhum escritor foi pausado, nenhuma chave foi alterada e nenhuma captura/bulk import foi iniciado.
- Restricao atual: Etapa B bloqueada ate que a pausa real no Render possa ser confirmada ou executada por credencial externa autorizada.

### Continuacao operacional — verificacao da pausa — 17/12/2026

- O responsavel informou que `CD_MIGRATION_MAINTENANCE=true` aparece no painel do Render.
- `/api/ready` continua respondendo `status=ready` e `redisPrimary=true`.
- Uma requisicao POST controlada para uma rota inexistente foi repetida apos a declaracao. Nao recebeu `MIGRATION_MAINTENANCE`; recebeu a contingencia generica do modo Redis.
- Portanto nao existe prova remota de que o processo publicado carregou a manutencao. Pode haver diferenca entre painel, servico publicado, instancia antiga ou deploy ainda nao aplicado.
- Nenhum escritor foi confirmado como pausado por evidencia externa.
- Nenhum Redis, Firestore ou Render foi alterado por esta sessao.
- Nenhuma captura final, backup, reconciliacao, importacao ou cutover foi iniciado.
- `CD_MIGRATION_PAUSED=yes` e as credenciais Redis somente leitura ainda nao estao presentes nesta maquina. GitHub Actions tambem nao pode ser acionado com autorizacao verificada sem secrets disponiveis.
- Decisao: manter Etapa B e captura bloqueadas ate que a manutencao publicada seja comprovada pelo codigo `MIGRATION_MAINTENANCE` ou por outra evidencia inequívoca do deploy.

### Correcao da pausa efetiva — 17/12/2026

- Causa real encontrada no codigo: `CD_MIGRATION_MAINTENANCE` era reconhecido pela aplicacao, mas `CD_MIGRATION_PAUSED=yes` nao era usado como estado de pausa dos HTTP writes ou dos workers.
- Correcao implementada: o modulo de autoridade agora agrega ambas as variaveis em `migrationPauseState`.
- `CD_MIGRATION_MAINTENANCE=true` continua ativando manutencao.
- `CD_MIGRATION_PAUSED=yes` agora tambem ativa a pausa efetiva.
- Os middlewares de escrita, SharePoint, Picking automatico, compactacao e espelhamento incremental passam a usar a pausa efetiva.
- `/api/ready` passa a informar separadamente `maintenance`, `paused` e `migrationPause`, alem do estado Redis/Firebase.
- Teste focado PASS: a pausa responde corretamente aos dois nomes e rejeita variacoes com caixa ou valor incorretos.
- Lint PASS e 26 testes direcionados PASS.
- Esta correcao ainda nao foi publicada no Render: o endpoint remoto nao pode comprovar um codigo novo ate que o redeploy manual seja concluido.
- Nenhuma captura ou alteracao operacional foi iniciada.

### Publicacao da correcao de pausa — 17/12/2026

- Commit enviado e publicado: `ac906a38d0c10db600f389ce182b42553e9677ab`.
- `/api/ready` agora confirma o novo modelo remoto: `firebasePrimary=false`, `maintenance=false`, `paused=false`, `migrationPause=false`, `redisPrimary=true`, `commit=ac906a38d0c10db600f389ce182b42553e9677ab`.
- Os campos novos comprovam que o deploy carregou o codigo corrigido.
- Os dois campos de pausa resultam false no processo publicado. Portanto `CD_MIGRATION_MAINTENANCE=true` e `CD_MIGRATION_PAUSED=yes` nao estavam carregados no Environment desse processo no momento da verificacao, ou nao pertenciam ao mesmo servico publicado.
- O arquivo enviado pelo responsavel na etapa seguinte mostra o console do Firestore, nao o Environment do Render; nao substitui a comprovacao remota.
- Nao existe evidencia de pausa efetiva de escritores: nenhuma captura foi iniciada e Redis permanece primario.

### Investigacao do Render ignorando flags — 17/12/2026

- Referencias verificadas: `CD_MIGRATION_MAINTENANCE` e `CD_MIGRATION_PAUSED` agora possuem parser unico em `server/migrationAuthority.ts`.
- A aplicacao aceita `true/1/yes/on` para manutencao e `yes/true/1/on` para pausa; caixa e espacos externos sao normalizados.
- Valores ausentes ou invalidos ficam false e o endpoint informa `maintenancePresent` e `pausedPresent` separadamente, sem registrar valores ou credenciais.
- O endpoint `/api/ready` e a inicializacao do servidor passaram a reportar estado efetivo e presença das variaveis.
- Testes obrigatorios locais: 26 testes direcionados PASS, incluindo manutencao habilitada, pausa habilitada, ausente e invalida.
- A causa remota nao pode ser atribuida ao parser antes do redeploy: o deploy anterior ja mostrava commit novo, mas os dois flags estavam false.
- A imagem mais recente confirma que os nomes/valores existem no painel do mesmo servico, mas nao comprova que o processo foi reiniciado apos o Save Changes.
- Bloqueio atual: redeploy desta versao no servico publicado e nova consulta a `/api/ready`.
- Redis, keys, captura e cutover nao foram alterados.

### Diagnostico remoto definitivo das variaveis — 17/12/2026

- Commit publicado: `195ac3ad8ef508d95b6b73b17e5595015a4d35d2`.
- `/api/ready` prova a leitura do processo: `maintenancePresent=true`, `pausedPresent=true`.
- `/api/ready` prova que os valores efetivos nao ativaram o modo: `maintenance=false`, `paused=false`, `migrationPause=false`.
- Campos seguros adicionados: `maintenanceValid=false`, `pausedValid=false`.
- Conclusao: a aplicacao recebe os nomes das variaveis no processo, mas os valores efetivos nao sao exatamente aceitos pelo parser no ambiente publicado.
- Apos normalizacao, apenas os valores habilitados foram aceitos em testes locais: manutencao `true/1/yes/on`; pausa `yes/true/1/on`.
- A probabilidade operacional mais direta e valor contaminado por aspas, caracteres ocultos ou configuracao aplicada em ambiente errado.
- Nenhum valor foi removido, nenhuma credencial foi alterada e Redis continua primario.
- Nenhuma captura, backup, reconciliacao operacional, importacao ou cutover foi iniciado.

### Resultado da ultima tentativa de deployment — 17/12/2026

- `/api/ready` voltou ao payload antigo, sem `commit`, `maintenance`, `paused`, `migrationPause`, `maintenancePresent` ou `pausedPresent`.
- Isso comprova que o processo publicado nao esta executando o commit diagnostico 195ac3 nem a branch corrigida.
- A resposta POST continua com a contingencia Redis generica; nao prova manutencao.
- Portanto o unico bloqueio imediato da Etapa B nao e o parser: o deploy publicado esta em uma revisao anterior.
- Redis permanece primario.
- Nenhuma chave Redis foi alterada, nenhuma captura foi iniciada e nenhum backup foi criado.

### Pausa efetiva comprovada — 17/12/2026

- Deploy explicito da branch de migracao no commit `195ac3ad8ef508d95b6b73b17e5595015a4d35d2`.
- `/api/ready` remoto: `redisPrimary=true`, `firebasePrimary=false`, `maintenance=true`, `paused=true`, `migrationPause=true`, `maintenanceValid=true`, `pausedValid=true`.
- Prova POST sem dados: HTTP 503, `Retry-After=60`, codigo `MIGRATION_MAINTENANCE`.
- Evidencia: middleware ativo impede novas mutacoes HTTP durante a manutencao; Redis permanece primario.
- Os workers SharePoint, Picking automatico, compactacao e espelhamento incremental estao protegidos pela pausa efetiva no codigo publicado.
- Ainda nao existe evidencia externa de zero novas gravacoes em todas as origens; Redis continua requerendo telemetria de contadores e leitura de revisoes antes da captura.
- Captura final bloqueada neste ambiente pela ausencia das credenciais Redis somente leitura e da senha de arquivo.

### Continuacao apos execucao operacional — 17/12/2026

- Historico reconciliado: local e origem remota da branch `migration/cd-produtividade-preflight` alinham em `a9bd7c0949f381af1f118ae1875014dbc0200e47`.
- O commit publicado no Render e parte do mesmo historico: `195ac3ad8ef508d95b6b73b17e5595015a4d35d2` e ancestral dos commits de documentacao posteriores. As correcoes de codigo necessarias ja estavam publicadas.
- `/api/ready` continua com Redis primario, Firebase nao primario e modo de manutencao ativo.
- Suíte Node completa nesta etapa: 372 testes encontrados, 369 aprovados, 0 falhos.
- Testes direcionados de autoridade, handoff, pausas, reconcilicao e snapshots: 45 aprovados, 0 falhos.
- Emulador Firestore: 3 testes de regras aprovados, incluindo negacao publica, acesso por outro UID, CRUD do UID backend, validadores e consultas indexadas.
- Teste de backup: 1 aprovado; criptografia e restauracao recuperaram os bytes exatos; senha incorreta, adulteracao e sobrescrita foram rejeitados. A restauração foi isolada e sintetica, nao com dados de producao.
- `npm run lint`: PASS.
- `npm run build`: PASS.
- Invariantes Lua nao foram executadas localmente nesta repeticao porque Python/Lua nao estao instalados no ambiente Windows. O repositório possui tres testes Lua, mas a confirmação completa depende da CI Ubuntu ou de um interpretador disponibilizado.
- PR #40 consultada pela API: aberta, nao mesclada, na branch `migration/cd-produtividade-preflight`, head `a9bd7c0949f381af1f118ae1875014dbc0200e47`, e continua descrita como rascunho.
- Credenciais locais ausentes: `CD_MIGRATION_CAPTURE_AUTHORIZED`, `CD_MIGRATION_READ_ONLY_TOKEN`, `CD_MIGRATION_ARCHIVE_PASSWORD`, `CD_MIGRATION_FIREBASE_API_KEY`, `CD_MIGRATION_FIREBASE_EMAIL`, `CD_MIGRATION_FIREBASE_PASSWORD`, `CD_MIGRATION_FREEZE_AT` e `CD_MIGRATION_EXPECTED_COMMIT`.
- Por seguranca, nenhuma captura Redis, backup real, consulta de reconciliacao em producao, importacao ou cutover foi iniciado.
- Baseline informada nao foi confirmada no painel do provedor nesta etapa; nao existe valor real de consumo atual.
- Indices locais: o unico indice Firestore configurado continua sendo `tempos_operacao(operatorId ASC, timestampConfirmacao ASC, __name__ ASC)`. Isso e inventario local, nao comprovacao do estado publicado.
- Regras locais: publicacao ainda nao ocorreu e o estado de producao nao foi alterado; a aprovacao obtida ocorreu exclusivamente no emulador.
- Seis exclusoes: continuam sem tombstone inequívoco ou prova de exclusao, sem alteracao de registros ambíguos.

### Execucao operacional independente — 17/12/2026

- Revalidacao apos a ultima ordem: `npm run lint` PASS e `npm run build` PASS.
- Suite Node completa: 372 testes encontrados, 369 aprovados, 0 falhos.
- Autoridade/reconciliacao/handoff/regras de configuracao: 45 testes aprovados, 0 falhos.
- Regras Firestore no emulador: 3 testes aprovados, 0 falhos.
- Teste sintético de backup/restauracao: 1 aprovado; bytes exatos restaurados e adulteracao/senha incorreta/sobrescrita rejeitados.
- Testes Lua: executados pelos tres arquivos Python, mas 12 testes ficaram skipped por ausencia da biblioteca compartilhada Lua 5.4. Nenhuma prova Lua foi considerada aprovada nesta maquina.
- Ambiente encontrado: Python 3.15.2 isolado em cache UV. Nao existem executavel Lua, Lua 5.4 DLL ou biblioteca compartilhada no PATH/locais pesquisados.
- Captura real nao iniciada: os quatro pre-requisitos operacionais e a leitura Redis nao estao presentes neste ambiente.
- Credenciais ausentes neste ambiente: `CD_MIGRATION_CAPTURE_AUTHORIZED`, `CD_MIGRATION_PAUSED`, `CD_MIGRATION_READ_ONLY_TOKEN`, `CD_MIGRATION_ARCHIVE_PASSWORD`, credenciais tecnicas Firebase e congelamento operacional.
- Pausa remota mantida no commit publicado `195ac3ad8ef508d95b6b73b17e5595015a4d35d2`: Redis primario, Firebase nao primario, manutencao e pausa validas.
- Nenhuma chave Redis foi alterada, nenhum documento de negocio foi criado/removido e nenhuma importacao foi executada.
- Baseline informada permanece sujeita a confirmacao no painel; consumo atual nao foi consultado.
- PR #40 continua aberta, nao mesclada e em rascunho, head `09b2dd90acc8189167321da0144a8264520a8262`.

### Implementacao Redis ACL somente leitura — 17/12/2026

- Adicionado [scripts/cd-migration-redis-acl.mjs](../scripts/cd-migration-redis-acl.mjs) para configurar e validar o usuario `migracao_ro`.
- Comandos permitidos explicitamente: `GET`, `TYPE`, `SCAN`, `HSCAN`, `HLEN`, `HMGET`, `HGETALL`, `PING` e `SELECT`.
- A configuracao usa `reset`, `resetkeys` e `resetcommands`; nao concede categorias administrativas nem scripting.
- Padrões de chave limitados aos namespaces do projeto: `upstash:*`, `base:*`, `caixas:*`, `cd:*`, `sharepoint:*`, `operador:*` e `metricas:*`.
- Adicionados scripts npm `migration:redis-acl:setup` e `migration:redis-acl:validate`.
- Teste focado adicionado para impedir comandos mutaveis e categorias administrativas.
- Testes focados da implementacao: 20 aprovados, 0 falhos.
- `npm run lint`: PASS.
- `npm run build`: PASS.
- Nenhuma senha fornecida pelo responsavel foi escrita no repositorio ou em logs.
- Nenhum `ACL SETUSER`, senha administrativa ou comando Redis real foi executado nesta maquina.
- A configuracao real exige variables separadas de host, porta, TLS, credenciais administrativas temporarias e senha exclusiva de `migracao_ro`.
- A persistencia gerenciada pelo Upstash nao foi presumida: `ACL SAVE` e a disponibilidade do usuario devem ser comprovados no provedor antes da captura.

### Execucao P0 — independencia operacional parcial do Redis — 18/12/2026

- Startup Firebase: removida a obrigacao de Redis ping e o guard Redis, quando `FIRESTORE_BACKEND_TARGET=cd-produtividade` e `REDIS_PRIMARY_TEMPORARY=false`.
- `recoveredDependencies` nao exige Redis no modo Firestore-primary.
- Redis-primary preservado: ping, guard e recuperacao Redis continuam ativos.
- Sessões: implementado store Firestore com documento por sessao, revogacao por `revokedAt`, validade por issued/lastActivity e expiracao por `expiresAt`.
- Rate limiting de login: implementado store transacional Firestore por IP no namespace `_login_rate_limits`.
- SharePoint: implementada outbox Firestore com idempotencia por chave de evento, claim por lease, ACK persistente e dispatch sem Redis no modo Firestore-primary.
- Workers: Redis ping, SharePoint Redis e espelhamento incremental permanecem separados pelos guards existentes.
- Regras: adicionados matches backend-only para `_sessions`, `_login_rate_limits`, `_sharepoint_outbox` e `_sharepoint_ack`.
- Suite Node completa: 379 testes encontrados, 375 aprovados, 0 falhos.
- Emulador: 4 testes de regras aprovados, incluindo sessoes, rate limit e outbox.
- `npm run lint`: PASS.
- `npm run build`: PASS.
- Nenhum Redis real foi consultado.
- Nenhum Firestore de producao foi alterado.
- Nenhuma regra ou variavel remota foi publicada.
- Nenhum certificado foi criado e nenhum cutover foi executado.
- A independência completa ainda nao esta comprovada: SharePoint tem implementação Firestore inicial, mas falta homologacao real de reinicio, lease, ACK e concorrencia; a sessao Firestore precisa ser validada contra armazenamento transacional real; as regras remotas nao foram publicadas; ainda existem caminhos Redis no app no modo Redis-primary por compatibilidade.
- Outbox SharePoint agora persiste cursor em `_sharepoint_cursor/main` e continua por paginas documentadas sem Redis no modo Firestore-primary.
