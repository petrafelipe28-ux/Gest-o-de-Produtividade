# Firestore-only — pacote 18

Integração inicial de `addLancamento` e `bulkAddLancamentos` com a transação atômica `confirmBatch` em `server/db.ts`.

- Fila de confirmação local serializa chamadas individuais e em lote.
- Consulta recibos da coleção operacional antes de montar uma confirmação.
- Commit conjunto de lançamentos, tempos e recibo; revisão de três snapshots.
- Só publica os novos registros em RAM após o commit; invalida índice de lançamentos.
- Replay de ID já confirmado não repete o commit e não executa o publicador Redis.
- Demais gravações de lançamentos continuam bloqueadas no modo Firestore-only.

## Limitações críticas

- Não foram executados testes reais no Firestore Emulator nem lint/build completos.
- O repositório ainda armazena uma coleção inteira por documento (limite de 700 KB); lotes que excedem esse limite são rejeitados.
- Não há recuperação automática de conflitos entre instâncias distintas; CAS rejeita a confirmação e exige nova tentativa/reconciliação.
- A configuração de atividades, outras mutações de lançamentos, caixas, reinícios e demais dependências Redis ainda exigem migração.
- `FIRESTORE_ONLY_NOT_READY` permanece no startup; nenhum ambiente de produção foi alterado.
