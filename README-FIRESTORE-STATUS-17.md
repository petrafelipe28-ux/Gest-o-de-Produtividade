# Continuação 17 — recibos de confirmações atômicos (infraestrutura)

## Implementado
- Nova coleção operacional `confirmacoes_lancamentos` recuperada no bootstrap junto das seis anteriores.
- `confirmBatch` no repositório: grava lançamentos, tempos e recibo na mesma transação CAS, com revisão por coleção.
- Repetição do mesmo ID/fingerprint devolve a resposta persistida; fingerprint diferente é rejeitado.
- Validação do orçamento do documento de recibos antes de escrever.

## Limitações importantes
- `confirmLancamentos` em `server/db.ts` ainda usa o fluxo legado; `runLancamentosWrite` continua bloqueando FIRESTORE_ONLY.
- O método do repositório exige que o chamador construa snapshots completos e mantenha serialização; ele ainda não é integrado à rota.
- O ledger é um documento único e não escala além do limite de 700 KB; particionamento permanece pendente.
- Os testes são unitários com armazenamento simulado, não são testes de integração com o Firestore Emulator.
- `FIRESTORE_ONLY_NOT_READY` permanece ativo. Nenhuma operação de produção foi realizada.
