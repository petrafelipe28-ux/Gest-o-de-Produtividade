# Firestore-only — etapa 31: manifesto v2 de reinícios

## Alterações
- Novo opt-in `FIRESTORE_MANIFEST_V2_RESETS=true`, condicionado a `FIRESTORE_MANIFEST_V2_CONFIRMATIONS=true` e às exigências existentes do emulador.
- Inclusão de `reinicios_produtividade` e `estados_atividade` no armazenamento particionado, mantendo `tempos_operacao` compartilhada com confirmações.
- Publicação atômica do trio `tempos_operacao`, `reinicios_produtividade`, `estados_atividade` via `stageManifestBatch`.
- Validação de lotes exatos: rejeita subconjuntos ou coleções inesperadas, inclusive para confirmações.
- Não altera dados legados nem ativa o modo de produção.

## Testes
`node --experimental-strip-types --test tests/firestore-manifest-activation.test.mjs tests/firestore-manifest-batch.test.mjs tests/firestore-operational-repository.test.mjs`: 30/30 aprovados.

## Limitações
- Não houve teste no Firestore Emulator real nesta etapa.
- O código permanece bloqueado por `FIRESTORE_ONLY_NOT_READY`.
- Ainda é preciso validar ponta a ponta os reinícios, implementar coleta segura de páginas órfãs, auditar caminhos Redis e executar suíte/build completos.
- Estimativa de avanço técnico: ~80%, sem equivalência com prontidão para produção.
