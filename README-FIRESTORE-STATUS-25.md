# Pacote 25 — recuperação de conflitos de confirmação

## Implementação

`server/db.ts`: `runFreshConfirmationWrite` executa no máximo três tentativas totais. Em conflito CAS `FIRESTORE_OPERATIONAL_CONFLICT`, relê `lancamentos`, `tempos_operacao` e `confirmacoes_lancamentos` do Firestore antes de refazer a função original `performAddLancamento`/`performBulkAddLancamentos`, revalidando duplicidade, recibo e tempos. A memória e os tokens de revisão são publicados somente após as três leituras bem-sucedidas. Falhas de rede ou confirmação ambígua não recebem repetição automática.

## Validação

`node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs tests/firestore-confirmation-conflict-recovery.test.mjs tests/firestore-confirmation-wiring.test.mjs`: 21/21 testes aprovados. Os testes novos de wiring são verificações estáticas, e os testes de concorrência do repositório usam armazenamento simulado. Nenhum Firestore Emulator foi executado. `node_modules` ausente; lint e build completos não executados.

## Riscos e pendências

- Testar com Firestore Emulator real: duas instâncias, perdas de conexão, commit ambíguo, concorrência e reinício.
- Revalidar concorrência com mudanças simultâneas de outras coleções (caixas, separadores, estados de atividade) e testar integralmente as regras de negócio.
- Particionar snapshots maiores que 700 KB; remover os caminhos restantes de Redis e concluir lint/build.
- O bloqueio `FIRESTORE_ONLY_NOT_READY` permanece no `server.ts`; nenhuma escrita em produção foi feita.
