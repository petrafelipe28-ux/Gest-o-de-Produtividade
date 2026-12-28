# Pacote 24 — concorrência entre instâncias

## Mudança

`server/firestoreOperationalRepository.ts`: `confirmBatch` agora recupera a transação quando outra instância confirmou o mesmo ID e fingerprint entre a leitura inicial dos recibos e o compare-and-swap. Depois do conflito, relê os recibos, valida integralmente o ledger e retorna `replayed: true` somente quando o recibo corresponde. IDs diferentes continuam retornando conflito; não há rebase automático de snapshots obsoletos.

## Testes executados

`node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs`: 16 testes aprovados, 0 falhas. Dois testes novos simulam instâncias distintas compartilhando um storage com concorrência sincronizada. Não são testes reais do Firestore Emulator.

## Limitações e bloqueios

- Conflitos com IDs diferentes exigem recarga do estado e reconstrução da operação no chamador; o sistema ainda não implementa esse retry em todas as rotas.
- Os snapshots são documentos únicos de no máximo 700 KB; particionamento ainda não implementado.
- Não há validação de duas instâncias de processo com Firestore Emulator, falhas de rede, lint e build completos.
- `FIRESTORE_ONLY_NOT_READY` deve continuar ativo. Nenhuma operação de produção foi realizada.
