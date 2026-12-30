# Pacote 15 — gravação individual de tempos de operação

## Alterações
- `server/db.ts`: `registrarConfirmacaoLote` serializa gravações no modo Firestore-only; usa snapshot transacional com revisão para `tempos_operacao`; só altera a memória após confirmação.
- `prepararConfirmacaoLote`: não consulta Redis para recuperar o último bipe no modo Firestore-only; usa histórico operacional recuperado.
- Novo teste `tests/firestore-tempos-operacao-wiring.test.mjs`.

## Verificação
`node --experimental-strip-types --test tests/firestore-tempos-operacao-wiring.test.mjs tests/firestore-db-operational-wiring.test.mjs tests/firestore-operational-repository.test.mjs` — 14/14 aprovados.

## Limitações importantes
- Confirmações em lote e outros caminhos de escrita em `tempos_operacao` ainda precisam ser auditados/integrados.
- Lançamentos, caixas e reinícios ainda não têm migração completa de escrita.
- Repositório operacional ainda armazena cada coleção em um único documento (limite 700 KB); particionamento pendente.
- `FIRESTORE_ONLY_NOT_READY` permanece. Sem integração no emulador, lint e build. Sem escrita em produção.
