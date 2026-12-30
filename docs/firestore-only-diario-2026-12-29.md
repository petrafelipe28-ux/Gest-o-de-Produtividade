# Diário de engenharia Firestore-only — 2026-12-29

**Branch:** `validacao-firestore-only`. **Ambiente:** CI e Firestore Emulator. **Estado de produção:** bloqueado; nenhuma leitura ou escrita de produção foi validada neste ciclo.

## Critério objetivo de acompanhamento

Este diário mede **12 entregas de engenharia e validação**, com resultado binário e evidência. Não mede a porcentagem de caixas reais migradas nem a prontidão para ativar produção. **6/12 entregas concluídas = 50% do plano diário de engenharia.** Os seis bloqueios restantes impedem o cutover.

| # | Entrega / critério de aceite | Estado em 29/12 | Evidência |
|---|---|---|---|
| 1 | Restringir scripts de promoção ao Firestore Emulator e projeto de demonstração | Concluído | `scripts/firestore-box-promotion-emulator.ts`; testes de alvo não isolado |
| 2 | Recuperar origem compacta com verificação de partes, contagens, IDs e checksum integral | Concluído | `server/compactCaixasRecovery.ts`; `tests/firestore-box-promotion.test.ts` |
| 3 | Exercitar volume sintético de 42.143 caixas / 57 partes com transações limitadas e repetição idempotente | Concluído | `tests/firestore-box-promotion-volume.test.ts`; CI 52563559669 |
| 4 | Testar preservação de dez coleções operacionais no Firestore Emulator | Concluído | `tests/firestore-operational-emulator.test.ts`; CI 52561877076 |
| 5 | Fazer leitura operacional obrigatória em duas passagens e recusar alterações detectadas | Concluído | `server/firestoreOperationalBootstrapRead.ts`; CI 52561487465 |
| 6 | Impedir que a promoção escalável publique manifesto canônico sem prova atômica da origem | Concluído | `server/firestoreBoxesPromotion.ts`; testes de corrida; CI 52563559669 |
| 7 | Validar bootstrap com caixas operacionais persistidas e candidata canônica, sem RAM-only | Pendente homologação da aplicação | Ensaio combinado com dados persistidos no Firestore Emulator, candidato reconciliado e duas contas; ainda falta boot completo do servidor e serviços. |
| 8 | Conciliar supervisores, credenciais e todas as contas existentes sem substituições | Pendente homologação real | O caminho fresh agora lê o cadastro completo e compara duas passagens; testes sintéticos e emulador adicionados. Falta conciliação com fonte de identidade/contas reais e prova de estabilidade atômica. |
| 9 | Recuperar e conciliar `_migration_operational_archive`, métricas e histórico integral | Pendente auditoria real e escopo integral | Leitor criptografado em duas passagens, autenticação e comparação sintética de seis categorias implementados; demais fontes e integridade real não comprovadas. |
| 10 | Definir garantia efetiva de imutabilidade/congelamento da origem para finalização escalável | Pendente prova externa de congelamento | Manifesto raiz revalidado antes/durante/depois do staging, mas não há snapshot global atômico ou certificado; finalizador continua bloqueado. |
| 11 | Auditar somente leitura em fonte real, com autorização própria e reconciliar todas as contagens | Pendente | Nenhuma leitura real foi executada |
| 12 | Homologar reversão, certificados e cutover mediante autorização explícita | Pendente | `FIRESTORE_ONLY_NOT_READY` e `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY` preservados |

## Evidências de CI

- 52560053169 — comparação canônica de caixas: sucesso.
- 52560482982 — consistência do bootstrap: sucesso.
- 52561104977 — wiring de recuperação: sucesso.
- 52561487465 — preservação de coleções no emulador: sucesso.
- 52561877076 — candidata canônica e dados operacionais: sucesso.
- 52562448511 — teste de 42.143 caixas: sucesso após correção de sintaxe.
- 52563559669 — staging escalável sem publicação insegura: sucesso.

**Interpretação:** os 50% são do plano diário de engenharia definido nesta tabela. A migração produtiva está **não pronta**. A candidata staged não é autoridade. Contagens do manifesto observado (42.143, 57) ainda não foram conferidas contra documentos reais. Nenhum gate pode ser removido com base apenas nesses testes sintéticos.

## Ordem de execução das pendências

1. Terminar teste de inicialização real no emulador com caixas persistidas e candidata verificada.
2. Construir reconciliação read-only do arquivo operacional e do cadastro completo de supervisores.
3. Provar integridade e imutabilidade da origem antes de criar qualquer manifesto canônico final.
4. Solicitar autorização específica antes de auditoria real e, separadamente, antes de qualquer escrita ou cutover.

**Proibido sem autorização separada:** merge em `main`, deploy, Firebase/Firestore real (gravação e exclusão), Redis/Upstash, SharePoint ou retirada dos bloqueios de migração.

## Seguimento: reconciliação de supervisores

- `server/firestoreSupervisorRoster.ts`: falha fechada em perda, duplicidade, credenciais incompletas, alteração entre leituras ou divergência do bootstrap.
- `server/db.ts`: inicialização emulada lê a coleção completa `supervisores`, sem reduzir a memória ao administrador bootstrap.
- `tests/firestore-supervisor-roster.test.ts` e teste persistido em `tests/firestore-operational-emulator.test.ts`: recuperam contas existentes e simulam mudança concorrente de hash.
- CI anterior `52576485185`: verde antes do teste adicional de emulador; exigir novo CI verde para este acréscimo.
- **Limitação:** duas passagens não equivalem a um snapshot atômico nem garantem a equivalência com identidades externas. Não classificar a entrega 8 como concluída antes de auditoria de todas as contas reais autorizada separadamente.

Os seis itens concluídos continuam sendo **6/12 (50%)**. Sem deploy, leitura real, remoção de gates ou promoção canônica.

## Seguimento: revisão sênior do bootstrap, arquivo e concorrência

- **Bootstrap:** ensaio combinado no Firestore Emulator com coleção operacional persistida, candidatas, lançamento, supervisor bootstrap e conta adicional; conflito de caixas dispara erro sem sobrescrever a base. A verificação de identidade do documento `supervisores/{id}` bloqueia `id` divergente, e a comparação de snapshots não considera mudanças superficiais na ordem das propriedades.
- **Arquivo operacional:** `server/firestoreOperationalArchiveRead.ts` recompõe o envelope cifrado com validação estrita de raiz, partes e checksum em duas leituras. `auditEncryptedArchive` compara os registros reconciliados com seis coleções operacionais **em memória**. Ausência ou divergência torna `importable=false`; não entrega certificados ou dados sensíveis.
- **Escala e concorrência:** `publishBoxCandidateScalable` verifica também o manifesto de origem em fases separadas e rejeita manifesto canônico concorrente, mas não publica manifesto/certificado. Uma alteração ABA ou alteração depois da última leitura ainda demanda congelamento externo efetivo. Contrato e matriz de aceite em `docs/firestore-only-cutover-contract.md`.
- **CI:** testes do novo leitor de arquivo, reconciliação e bootstrap incluídos na validação automática. Resultados devem ser vinculados ao SHA final, não inferidos de execuções anteriores.
- **Progresso honesto:** permanecem 6 de 12 concluídas (50%). Os itens 7–12 não são homologados em produção. Nenhuma conta real, Firestore real, Redis/Upstash ou SharePoint foi auditado ou modificado nesta continuação.

**Próximo gate sem autorização implícita:** acesso read-only a fontes reais somente após autorização específica; deploy/cutover após outra aprovação. Não fundir `main`, remover gates ou assumir imutabilidade apenas por duas leituras.

## Seguimento: preparação de acesso read-only por impersonação

- `scripts/firestore-impersonation-probe.mjs` prepara operações separadas: teste de impersonação sem leitura, leitura limitada a no máximo um documento de supervisores e inventário de contagens de coleções de primeiro nível. O token e o conteúdo dos documentos não são impressos. Contagens separadas não constituem snapshot global atômico.
- `tests/firestore-impersonation-probe.test.mjs` testa isolamento de dados, alvo fixo, requisição única e falhas com dependências simuladas. Isso **não** comprova IAM, acesso real ou integridade de dados.
- O ambiente desta execução não possui sessão Google Cloud conectada. O operador informou que uma consulta à política mostrou o papel Token Creator diretamente na conta de auditoria; em seguida informou `AUTENTICACAO_OK` e uma leitura que retornou um documento na primeira página de supervisores. Trata-se de evidência transmitida pelo operador, não de verificação direta por este ambiente. Nenhuma política IAM foi alterada nesta execução.
- O relatório de uma única página não é contagem nem auditoria completa. As entregas permanecem 6/12; congelamento global e rollback seguem não homologados.

## Evidência de inventário agregado informada pelo operador

Em `2026-12-29T18:16:29.806303+00:00`, o operador informou o resultado de consultas de contagem de primeiro nível, somente leitura, autenticadas por impersonação no projeto `cd-produtividade`, banco `(default)`. Esta execução não teve acesso direto ao Cloud Shell para verificar o resultado de forma independente.

| Coleção | Documentos declarados na resposta |
| --- | ---: |
| `supervisores` | 8 |
| `separadores` | 19 |
| `lancamentos`, `tempos_ociosos`, `tempos_operacao`, `reinicios_produtividade` | 0 cada |
| `_operational_v1` | 0 |
| `_migration_caixas_stage` | 5000 |
| `_migration_compact_caixas` | 58 |
| `_migration_operational_archive` | 8 |
| `_migration_receipts` | 23 |
| `_canonical_caixas_snapshots`, `_launch_snapshots`, `config` | 0 cada |

As contagens são consultas independentes, não um snapshot global; não incluem subcoleções e não comprovam conteúdo, integridade nem equivalência. Os 58 e 8 documentos compactos/arquivo **não** são contagens de caixas ou lançamentos. A ausência de documentos nas coleções operacionais de primeiro nível impede concluir a recuperação, mas não prova perda: o arquivo preliminar e outras fontes autorizadas ainda precisam ser inspecionados. Nenhum dado foi escrito.

Em consulta posterior de metadados, o operador informou um manifesto compacto com `status=preliminary_verified`, 57 partes e 42.143 caixas declaradas (41.687 base e 456 overlay), e um manifesto de arquivo operacional com `status=preliminary_not_canonical`, 7 partes e formato `operational-preliminary-v1`. Não havia próxima página nas duas listagens. Esses valores são metadados declarados, não verificação de conteúdo nem prova de integridade.

O modo `--verify-staging` da sonda foi preparado para verificar checksums de partes e contagens em memória, sem imprimir registros. O compromisso de raiz do compacto ainda depende do número original de recibos do overlay; o arquivo cifrado não é autenticado ou decifrado por essa sonda. Uma única passagem não prova imutabilidade. Testes sintéticos não são evidência de execução real.

Em `2026-12-29T18:21:46.936Z`, o operador informou execução bem-sucedida dessa sonda: 66 leituras, nenhuma escrita, 42.143 linhas nas 57 partes compactas e checksums individuais corretos; 7 partes do arquivo com checksums e digest cifrado conferidos. O compromisso de raiz do compacto, a autenticação/decifragem do arquivo e o conteúdo operacional continuam não verificados. O resultado é de passagem única, não prova imutabilidade, e foi transmitido pelo operador.

O modo `--verify-rosters` prepara a análise paginada de campos cadastrais dos supervisores e separadores em memória, retornando apenas contagens de registros inválidos e emails duplicados. Não solicita hashes ou sais, não retorna nomes, emails ou identificadores e não concilia a fonte externa de identidade. Credenciais permanecem sem verificação. Nenhuma execução real desse modo é presumida aqui.

## Evidência real: diagnóstico estrutural dos cadastros — 2026-12-29

O operador informou a execução no Cloud Shell de `node scripts/firestore-impersonation-probe.mjs --verify-rosters` em `2026-12-29T18:29:41.028Z`, utilizando a conta de auditoria `firestore-auditoria-ro@cd-produtividade.iam.gserviceaccount.com` no projeto `cd-produtividade`, banco `(default)`.

- `supervisores`: 8 documentos, 0 inválidos, 0 e-mails duplicados, 1 página.
- `separadores`: 19 documentos, 0 inválidos, 0 e-mails duplicados, 1 página.
- 2 requisições de leitura; 0 escritas. Escopo: `masked_fields_single_pass_not_atomic`.
- Provedor de identidade não verificado (`identityProvider: not_checked`); credenciais não lidas (`credentials: not_read`).

**Interpretação:** cadastro estrutural verificado nesta passagem, com resultado transmitido pelo operador; não equivale à homologação da entrega 8, que exige conciliação de credenciais, identidades e estabilidade da origem. As entregas homologadas permanecem **6/12**. Nenhum cutover, deploy, merge, promoção canônica ou remoção de bloqueios foi realizado.

## Rastreamento da chave do arquivo operacional — 2026-12-29

A inspeção do código da branch identificou a origem do envelope: `scripts/cd-migration-operational-archive.mjs` recebe a frase secreta exclusivamente por `process.env.CD_MIGRATION_ARCHIVE_PASSWORD` no processo de captura. `encrypt` usa `scryptSync(password,salt,32)`, AES-256-GCM e gzip; o manifesto Firestore guarda `salt`, `iv`, `tag` e o digest do payload base64, **não** a frase secreta. `scripts/cd-migration-archive-audit.mjs` implementa autenticação/decifragem em memória e relatório agregado, e `scripts/cd-migration-operational-import.mjs` tem modo de auditoria, mas depende também de credenciais Firebase e não deve ser acionado como importação.

O operador verificou que o Cloud Shell atual não expõe variáveis com nomes de segredo/arquivo; a API Secret Manager do projeto foi reportada como desabilitada. Isso **não prova ausência da frase secreta no ambiente original** de captura. Não tentar adivinhar, regenerar ou imprimir a frase. Investigar primeiro registros de configuração do processo de captura e do operador, retornando somente existência e localização, nunca valores. Não solicitar ativação da API Secret Manager. Até recuperar a frase original e verificar autenticação, o arquivo permanece `preliminary_not_canonical`, sem autoridade para importação ou cutover. Progresso homologado permanece 6/12.

## Decisão de escopo do operador — cutover mínimo com preservação SharePoint (2026-12-29)

O operador solicitou explicitamente não transportar para a nova aplicação o histórico de `lancamentos`, `tempos_ociosos`, `tempos_operacao` e `reinicios_produtividade`. **Exceção mandatória:** preservar o que já chegou ao SharePoint e todos os eventos de lançamento ainda pendentes de entrega, inclusive confirmações/ACK e dados necessários à retransmissão idempotente. Não executar exclusões no sistema antigo, no SharePoint, na origem da outbox ou no arquivo cifrado.

Inspeção do código: `scripts/cd-migration-sharepoint-plan.mjs` compila `sharepoint:pedidos:outbox:v1` e `sharepoint:pedidos:ack:v1` a partir de um snapshot da origem; eventos pendentes entram em `_sharepoint_outbox` com `status=permanent` e `lastError=migration_reconciliation_required`, isto é, **retidos sem despacho** até conciliação externa. `server/firestoreSharePointOutbox.ts` implementa ACK por `chave_evento`, proteção contra duplicidade, lease e isolamento; nenhuma dessas funções prova que os eventos pendentes históricos estejam presentes no Firestore. O arquivo operacional cifrado contém potencialmente esses dados, e sua senha não foi recuperada. Portanto, retirar a obrigação de importar histórico não remove a obrigação de recuperar/verificar a outbox e os ACKs.

**Plano mínimo para liberação:** (1) identificar a fonte atual autorizada da outbox e dos ACKs SharePoint e provar acesso read-only; (2) congelar os writers dessa fonte e produzir contagem e prova de integridade dos eventos pendentes/ACKs, com destino SharePoint reconciliado; (3) transportar de modo idempotente apenas pendências e ACKs, mantendo eventos retidos até confirmação de não duplicidade; (4) verificar cadastros/identidades e caixas canônicas e inicialização real; (5) ensaiar rollback e cutover com aprovação específica. Não remover `FIRESTORE_ONLY_NOT_READY` nem `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY` com base só nesta decisão de escopo. Nenhuma escrita real foi executada por esta atualização documental.

## Fila SharePoint preservada no Firestore — execução confirmada pelo operador

O operador apresentou saída do Cloud Shell no projeto `cd-produtividade`: `{"result":"IMPORT_COMPLETE","created":5614,"already":0,"total":5614,"dispatch":"BLOCKED"}` após importação de JSONL extraído de backup RDB Upstash. SHA-256 de validação informado: `d42d616f8fdc842bdafdd24a328505b0dd339ced9b816b948fb2f198cf6270e0`. Destino declarado pelo importador: `_sharepoint_outbox`. Não houve envio ao SharePoint. **Limitação:** RDB antigo e Redis atual tinham mesma contagem 5614, sem comparação de conteúdo registro a registro; ACK no Redis consultado tinha contagem 0, o que não prova ausência de eventos no SharePoint. Necessária reconciliação com SharePoint antes de liberar dispatch.

**Não declarar cutover:** a branch mantém `FIRESTORE_ONLY_NOT_READY` em `server/firestoreStartupPolicy.ts`; `server/db.ts` ainda possui múltiplos fluxos não prontos para Firestore-only. O bootstrap administrativo real e a autoridade canônica das caixas ainda não foram comprovados; a inicialização Redis em Render commit `903bd09fc538c413fade802f650a408e027c4873` falha com `estado-ausente`. O pedido de corte imediato não autoriza retirar proteções sem resolver esses pontos. Preservar Redis, backup e coleção importada. Sem alterações de produção nesta atualização documental.
