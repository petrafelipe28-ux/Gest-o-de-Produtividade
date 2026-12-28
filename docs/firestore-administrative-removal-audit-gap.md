# Retirada administrativa — requisitos para integração Firestore-only

Estado: **bloqueada na aplicação** até existir equivalência de auditoria, comprovantes e índices com a contingência legada.

## Evidências verificadas

A implementação legada em `server/lancamentosContingencia.ts` (`retirarItalloContingencia`) não remove somente lançamentos. Ela exige exatamente 29 pares caixa:pedido, confere o operador ITALLO, a autoria `Importação administrativa (contingência)`, o comprovante de cada lote, a resposta registrada, a correspondência com os registros atuais e os aliases de deduplicação. A transação Redis atualiza os comprovantes, libera aliases e grava uma auditoria identificada por `admin_20261203_itallo_retirada_29_v1`.

A primitiva `createOperationalRemovalService` remove IDs de uma revisão de `lancamentos` em uma única transação CAS e falha sem exclusão parcial quando os IDs ou operadores divergem. **Ela não implementa a equivalência da auditoria nem dos comprovantes.**

## Condições obrigatórias antes de conectar à rota

1. Validar os 29 pares e a autoria contra registros canônicos do Firestore, com prova da origem e comprovante de lote para cada lançamento.
2. Registrar auditoria durável e idempotente com identificador fixo, operador, pares, registros completos removidos, data e identidade da operação.
3. Atualizar os comprovantes e liberar índices de deduplicação no mesmo limite transacional que a exclusão, ou projetar um protocolo de compensação comprovadamente seguro.
4. Preservar o encaminhamento de exclusões ao SharePoint com outbox durável e recuperável, sem tratar falha de sincronização como sucesso definitivo.
5. Testar concorrência, repetição após falha, replay divergente, corrupção de comprovante, colisão de aliases e falha de outbox no Firestore Emulator.
6. Somente depois substituir o erro `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY` no fluxo Firestore-only.

Não alterar `main`, não implantar em produção e não retirar `FIRESTORE_ONLY_NOT_READY` antes de validação completa.
