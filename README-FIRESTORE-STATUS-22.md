# Pacote 22 — reinício de produtividade Firestore-only

## Alterações
- `estados_atividade` adicionada às coleções operacionais recuperadas durante o bootstrap; revisão controlada.
- `prepareResetAndCommit` passa a validar e gravar em uma única transação CAS três snapshots: `tempos_operacao`, `reinicios_produtividade`, `estados_atividade`.
- `Database.reiniciarMetricasProdutividade` utiliza fila específica para Firestore-only, evitando o bloqueio genérico de `runLancamentosWrite`.
- Operação prepara o corte de tempos e a reabertura de estados; só publica memória após confirmação de todas as gravações.
- Falha de revisão ou gravação não produz sucesso nem altera o estado em memória.
- Fluxo legado permanece inalterado.

## Testes
`node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs tests/firestore-db-reset-wiring.test.mjs tests/firestore-db-operational-wiring.test.mjs`
Resultado: 19/19 aprovados.

## Limitações importantes
- Não executado Firestore Emulator; testes de transação usam adapter em memória e testes de wiring estático.
- `estados_atividade` ainda precisa ser usado nas operações individuais de encerramento e reabertura: atualmente esses caminhos legados continuam fora do snapshot operacional, e podem divergir do reset após reinício. Antes de liberar o modo completo, migrar esses escritores para a mesma coleção e proteger concorrência.
- Outros escritores de `tempos_operacao` devem ser auditados quanto a revisões concorrentes; CAS rejeita conflito, não reexecuta automaticamente.
- Snapshots seguem limitados a 700 KB, sem particionamento.
- `FIRESTORE_ONLY_NOT_READY` mantido. Sem acesso a produção.
