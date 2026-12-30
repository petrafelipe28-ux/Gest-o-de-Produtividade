# Pacote 21 — revisão crítica de reinícios

## Implementado
- `server/firestoreOperationalRepository.ts`: `prepareResetAndCommit` grava a exclusão de tempos e o registro de reinício em uma única transação com CAS; valida IDs e rejeita referências inexistentes e conflitos.
- `tests/firestore-operational-repository.test.mjs`: teste de transação atômica, validação e conflito.

## Validação
`node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs`: 14 aprovados, 0 falhas.

## Bloqueios de segurança
- A operação `reiniciarMetricasProdutividade` continua bloqueada no Firestore-only. A transação de tempos+marcador não cobre estados de atividade e caches derivados; não é seguro retornar sucesso antes de integrá-los.
- O helper pressupõe que o chamador construiu a lista de tempos a partir de um snapshot canônico com a revisão correspondente. Ainda precisa ser integrado a um fluxo que recupere e valide esse snapshot antes de gravar.
- Edições/exclusões de lançamentos, particionamento, concorrência e falhas no Firestore Emulator, lint/build e testes E2E ainda pendentes.
- `FIRESTORE_ONLY_NOT_READY` permanece ativo. Nenhuma operação de produção foi executada.
