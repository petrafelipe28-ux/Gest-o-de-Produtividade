# CD Produtividade — revisão técnica e decisão de migração
**Data:** 2026-12-23  
**Estado:** IMPLEMENTAÇÃO EM BRANCH; MIGRAÇÃO DE PRODUÇÃO NÃO EXECUTADA  
**PR:** https://github.com/petrafelipe28-ux/Gest-o-de-Produtividade/pull/43

## Objetivo e invariantes
1. Confirmações novas no Firestore como fonte principal, sem perder histórico Redis.
2. Histórico legado importado separadamente em lotes idempotentes, com reconciliação completa.
3. Sem indisponibilidade operacional, perda de dados ou alteração do SharePoint.
4. Nenhuma substituição silenciosa de documentos, sobretudo supervisores, separadores, caixas, lançamentos e tempos.

## Estado comprovado
- Render: serviço `gestao-produtividade-cd`, deploy **live** `903bd09fc538c413fade802f650a408e027c4873` (base da branch segura); `main` estava 71 commits atrás do deploy.
- Upstash Redis (consulta somente leitura): `HGET upstash:lancamentos:contingencia:v1 __revision = 243`; `HLEN` do diário = 33.938 campos; `HLEN` de `upstash:lancamentos:firebase_mirror_ack:v1` = 127 campos. **Esses campos não são equivalentes a lançamentos migrados.**
- Firestore: investigação anterior indicou documentos operacionais preexistentes (incluindo supervisores e separadores). A equivalência integral origem/destino **não foi comprovada** e o ambiente de execução atual não possui conector Firebase para auditoria direta autenticada.

## Arquitetura existente
- `scripts/cd-migration-operational-import.mjs`: importação create-only de arquivo operacional reconciliado; exige flags explícitas, pausa da origem e baseline medido de cota.
- `scripts/cd-migration-finalize.mjs`: transferência **completa** de autoridade, sob manutenção verificada no Render; exige origem congelada, revalidação e certificado canônico.
- `server/migrationAuthority.ts`: modo Firebase primário depende de `FIRESTORE_BACKEND_TARGET=cd-produtividade` e `REDIS_PRIMARY_TEMPORARY!=true`.
- `server/db.ts`: modo Firebase primário recupera conjunto canônico inteiro; fora desse modo, lançamentos pendentes no Redis forçam contingência. O read-path híbrido e o marco de corte durável ainda **não existem de ponta a ponta**.

## Melhorias implementadas na PR #43
- Confirmação transacional de lançamentos: proteção de IDs contra sobrescrita, com testes.
- Picking: rejeição de IDs de tempo preexistentes ou repetidos, com testes.
- Validador *fail-closed* de formato de evidências pré-corte, ainda **não integrado à ativação**.
- Planejador determinístico de histórico com checkpoints, prefixo e hash do **snapshot integral** da origem: rejeita mudanças silenciosas mesmo em linhas futuras.
- Executor real existente: pré-verificação de recibos de todos os lotes e ocupação de documentos de supervisores, separadores e configuração ANTES da primeira gravação de negócio. Continua com precondição `exists:false` por documento e verificação posterior de integridade.
- Testes que reproduzem colisões em lotes posteriores, reinício/repetição, recibos conflitantes, documentos ausentes e alteração de sufixo histórico não processado.
- Workflow `hybrid-confirmation-safety.yml`: Node 24, lint, testes direcionados, testes sintéticos do planejador e reconciliador, build.

## Bloqueios concretos para produção (NO-GO)
1. **Destino ocupado:** criar tudo com `exists:false` colide com documentos preexistentes. O novo preflight interrompe cedo, mas NÃO concilia nem substitui registros. É necessária prova *read-only* de conteúdo igual/diferente por ID, inclusive campos de autenticação, sem expor segredos.
2. **Corte sem indisponibilidade:** o importador canônico exige manutenção e origem congelada. Não atende ao requisito de operação contínua. A aplicação atual não dispõe de fronteira durável de novos recibos, recuperação conjunta Redis+Firestore, unicidade cross-store e tratamento de todos os fluxos administrativos durante o período misto.
3. **Fonte histórica:** é necessário inventário de recibos, tombstones, revisões, histórico de picking e lançamentos canônicos sob snapshot estável e auditável. HLEN isolado não prova completude.
4. **Cota/credenciais:** sem leitura autenticada dos dados atuais do Firestore e baseline real do provedor, não é possível atestar limites, colisões nem um teste de recuperação real.
5. **Rollout:** não existe evidência de rollback/restart completo do novo modo híbrido em ambiente de homologação com dados reais.

## Procedimento seguro antes de qualquer ativação
- Auditar read-only a origem e o destino; gerar hashes e relatório de divergências por ID, sem revelar dados pessoais ou senhas.
- Completar e homologar a rota híbrida end-to-end, com alias e recibos duráveis; a importação histórica deve respeitar esta fronteira.
- Executar testes em emulador: concorrência, colisões, execução repetida, queda após commit, restart, deletions, quotas e migração parcial.
- Verificar as cotas reais, preparar recuperação sem ressuscitar dados excluídos, executar simulação de rollback.
- Somente após ZERO divergências bloqueantes e concordância de todas as evidências, considerar deploy do SHA validado e acompanhar métricas. **Não implantar `main` atual nem acionar `--execute` agora.**

## Segurança e não intervenção
Nenhuma escrita de produção em Redis ou Firestore; nenhuma troca de flags/credenciais; nenhum deploy; **SharePoint não foi alterado** pelo trabalho descrito. A PR permanece DRAFT.

## Conclusão
A migração ainda **NÃO ESTÁ FINALIZADA**. As proteções de código foram reforçadas, mas não há comprovação suficiente para uma virada segura com operação contínua. Ativar hoje violaria os requisitos de integridade e disponibilidade.

## Auditoria read-only após autorização de continuidade
- Reconsulta Upstash: revisão do diário `243`; `HLEN upstash:lancamentos:contingencia:v1=33938`; `HLEN upstash:lancamentos:firebase_mirror_ack:v1=127`. O valor de `HLEN` inclui campos auxiliares; não é a contagem de lançamentos.
- Reconsulta Render: versão ativa `903bd09fc538c413fade802f650a408e027c4873`; nenhum deploy novo.
- Firestore: **sem acesso autenticado de leitura neste ambiente**; não há inventário completo nem comparação de conteúdo/IDs. Auditoria end-to-end permanece NÃO COMPROVADA.
- Segurança adicional do planejador: JSON canônico com chaves de objeto ordenadas, sem tolerar campos indefinidos ou números não finitos. Isso evita falsos conflitos causados apenas pela ordem de propriedades e hashes que omitiriam valores.
- CI do último commit: consultar GitHub Actions antes de promover.
- **Autorização recebida:** continuar implementação e auditoria sem interromper o sistema; **virada de produção expressamente condicionada a evidências de integridade e recuperação**. Não constitui autorização para ligar flags ou executar importação sem comprovação.

## Revisão posterior — consulta autenticada e caminhos de exclusão/edição
- Neste ambiente, uma sessão já autorizada da CLI Firebase permitiu cinco consultas IAM de leitura limitada ao projeto `cd-produtividade`, banco `(default)`, sem expor credenciais. Foram observados oito supervisores com hash e salt preenchidos, 19 separadores e zero documentos de primeiro nível nas coleções `lancamentos`, `reinicios_produtividade` e `tempos_ociosos`. As consultas separadas não constituem snapshot global; não verificam senhas, subcoleções, conteúdo das caixas ou equivalência com Redis. A afirmação anterior de ausência de acesso Firestore não se aplica a esta sessão.
- `excluirLancamentosConfirmados` usava consulta sem `limit`, rejeitada pelo wrapper de orçamento. Agora a enumeração de tempos é paginada, com limite de 25 páginas, e a exclusão falha antes da escrita se ultrapassar limites. Cada tempo encontrado é relido dentro da transação e alterações concorrentes bloqueiam a operação. A ausência de novos tempos inseridos após a consulta ainda não é provada por revisão transacional global: isto continua bloqueando a homologação do corte.
- Uma edição em modo Firestore primário podia chamar uma função que divide listas a cada 150 itens, apesar de a operação permitir até 400. Para evitar sucesso parcial, edições maiores que 150 são recusadas antes de gravar. O orçamento deve considerar leituras dos tempos e retentativas das transações.
- Teste local com Firestore Emulator: 401 tempos paginados, exclusão transacional, conflito de tempo modificado após a consulta e preservação do lançamento no conflito. Não é evidência de produção nem substitui os testes de recuperação final.
- Suite focada local: 160/160, incluindo testes existentes de SharePoint sem modificá-lo; lint e build aprovados. A versão do CI remoto deve ser conferida para o commit específico.
- Nenhuma importação, escrita operacional em Redis/Firestore, deploy ou troca de flags foi realizada. O ramo híbrido continua bloqueado pela ausência de marco durável conectado, cobertura de revisão de todos os escritores, auditoria integral de origem/destino e rollback comprovado.

### Confronto read-only da origem nesta sessão
- O diário foi percorrido em 34 páginas: 192 recibos, 4.208 ocorrências de linhas, incluindo 578 provisórias; 40 ocorrências de registros removidos e 27 recibos com referências de correção. Não foram detectados IDs repetidos entre as linhas dos recibos. A revisão `243` não mudou entre as leituras inicial e final.
- Duas partições mensais continham 5.458 IDs: 1.741 de novembro e 3.717 de dezembro de 2026. Os digests SHA-256 foram recalculados a partir dos bytes de cada partição e corresponderam ao endereço no manifesto; os valores das partições e do manifesto também não mudaram na releitura. Isto não garante ausência de mudança fora do intervalo observado ou entre outras chaves.
- No confronto por ID e conteúdo JSON canônico, 3.465 linhas de recibos coincidiam com as partições, nenhuma divergia e 743 linhas de recibos não estavam nas partições. Não somar automaticamente esses grupos como histórico validado: exclusões, correções, semântica das linhas e dados de outras fontes ainda precisam de reconciliação.
- Dos 192 recibos, 127 tinham ACK com digest recalculado correspondente e 65 não tinham campo de ACK; nenhum ACK presente divergiu. Um ACK correspondente não substitui releitura do documento no Firestore nem prova o conteúdo do destino.
- A comparação e o inventário das listas consumiram 96 comandos Redis de leitura; uma consulta inicial adicional e uma pipeline de quatro comandos somaram 101 comandos nesta sequência. A contabilização do provedor é atrasada e inclui outros clientes. Antes dessa sequência, o provedor informava 471.585 comandos mensais de um limite de 500.000; não há reserva exclusiva nem congelamento global comprovado.
- Listas consultadas: oito supervisores, 19 separadores, 17 reinícios, zero tempos ociosos e 172 tempos operacionais. A igualdade dos valores nas releituras não prova um snapshot global nem a integridade referencial.
