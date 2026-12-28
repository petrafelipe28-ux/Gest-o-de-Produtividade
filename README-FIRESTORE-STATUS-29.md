# Pacote 29 — manifesto v2 para lançamentos e tempos

## Implementado
- `stageManifestBatch`: valida todas as coleções antes de preparar páginas imutáveis; rejeita nomes duplicados, revisões inválidas e limites excedidos.
- `ManifestBatchStore.publishManifests`: transação Firestore que lê todos os manifestos antes de escrever; publica todos ou nenhum, mediante CAS por revisão.
- Três testes novos: publicação conjunta, conflito sem publicação parcial e validação antecipada.

## Validação
`node --experimental-strip-types --test tests/firestore-manifest-batch.test.mjs tests/firestore-operational-manifest.test.mjs tests/firestore-manifest-activation.test.mjs`: 14 aprovados, zero falhas.

## Não ativado / pendências
- Ainda não há ativação de lançamentos e tempos em `createFirestoreOperationalStorage`.
- Confirmações exigem publicação atômica de lançamentos, tempos e recibos, com releitura segura e reexecução de regras de negócio.
- Reinícios exigem três manifestos (tempos, auditoria, estados).
- Falta estratégia de coleta de páginas órfãs com proteção a leitores, testes no Firestore Emulator real, lint/build completos e auditoria dos caminhos Redis.
- `FIRESTORE_ONLY_NOT_READY` permanece ativo. Nenhuma operação em produção.
