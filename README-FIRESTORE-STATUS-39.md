# Pacote 39 — exclusão operacional Firestore-only

## Implementação
- Novo `server/firestoreLaunchDeletion.ts`: plano puro de exclusão; marca `loteExcluido` apenas quando não restam lançamentos no lote, preserva tempos não relacionados e gera tombstone quando falta o tempo do lote.
- `server/db.ts`: exclusão individual/em lote no modo Firestore-only com `replaceBatch` atômico de `lancamentos` e `tempos_operacao`; revisão CAS, repetição controlada após conflito, memória atualizada somente após commit e encaminhamento posterior ao outbox SharePoint.
- Modo legado preservado. Bloqueio específico de exclusão removido.

## Validação
`node --experimental-strip-types --test tests/firestore-launch-deletion.test.mjs tests/firestore-operational-repository.test.mjs`: 21/21 testes aprovados (5 novos).

## Limitações e próximos passos
- Testes com Firestore Emulator real e múltiplas instâncias ainda pendentes.
- Auditar reinícios, demais caminhos Redis e fluxos auxiliares antes de retirar `FIRESTORE_ONLY_NOT_READY`.
- Build e suíte completa ainda não validados.
- Exclusão e sincronização SharePoint não são uma única transação distribuída; outbox é posterior ao commit e exige reconciliação.
- A estimativa histórica de 84% é mantida: não corresponde a prontidão de produção.
