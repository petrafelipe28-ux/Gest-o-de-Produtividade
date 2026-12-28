# Pacote 16 — confirmação em lote: fundamento transacional

## Implementado
- `createOperationalRepository(...).replaceBatch` valida e confirma várias coleções com controle de revisão, rejeitando coleções duplicadas, entradas inválidas e conflitos.
- `createFirestoreOperationalStorage(...).compareAndSwapBatch` executa leitura de todas as revisões e gravação de todos os documentos em **uma única transação Firestore**.
- Testes de atomicidade lógica, conflito e validação antes da escrita.

## Verificação
`node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs`: 11/11 aprovados.

## Ainda pendente
- Integrar `confirmLancamentos`/`performBulkAddLancamentos` ao novo `replaceBatch`, inclusive recibos idempotentes de confirmação e consistência após retry.
- Substituir outros fluxos de gravação Redis, particionar coleções, testar Firestore Emulator e executar lint/build com dependências instaladas.
- `FIRESTORE_ONLY_NOT_READY` permanece ativo. **Não usar em produção.**
