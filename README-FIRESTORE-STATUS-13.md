# Pacote 13 — proteção de persistência (não concluído)

## Alterações
- `server/db.ts`: `persist()` não agenda exportação Excel em FIRESTORE_ONLY. Excel não é persistência transacional.
- `server/db.ts`: gravações de lançamentos que passam por `runLancamentosWrite` são bloqueadas com erro 503 e código `FIRESTORE_ONLY_LANCAMENTOS_WRITE_NOT_MIGRATED`, antes de acessar os fluxos legados de Redis.
- `tests/firestore-only-fail-closed.test.mjs`: três testes de regressão.

## Validação
`node --experimental-strip-types --test tests/firestore-only-fail-closed.test.mjs tests/firestore-db-operational-wiring.test.mjs tests/firestore-operational-repository.test.mjs`: 14/14 aprovados.
Sem node_modules, não foi possível validar lint/build e integração com emulador.

## Bloqueios
Não foram migradas as escritas de lançamentos, caixas, reinícios e tempos; snapshots ainda sem particionamento; existem outros consumidores Redis. Sem testes E2E, reinício ou validação de produção. `FIRESTORE_ONLY_NOT_READY` permanece. Não usar em produção.
