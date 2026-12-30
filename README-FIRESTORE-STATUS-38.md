# Pacote 38 — auditoria e edição transacional

## Correções implementadas
- `server/db.ts`: edição individual e em lote em modo Firestore-only usam `runFreshConfirmationWrite`, a fila local e até três tentativas de conflito CAS, recarregando os snapshots operacionais antes de revalidar.
- `commitLancamentoEdits` grava a coleção `lancamentos` pelo repositório operacional e só atualiza RAM/revisão após confirmação do Firestore.
- Mantido caminho legado sem alterações de semântica.
- Novo teste estático de integração para edição individual, lote e ordenação do commit.

## Verificação
`node --experimental-strip-types --test tests/firestore-lancamento-edit-wiring.test.mjs tests/firestore-confirmation-wiring.test.mjs tests/firestore-operational-repository.test.mjs`: 22/22 aprovados.

## Revisão de segurança e pendências críticas
- **Exclusão de lançamentos** ainda bloqueada em Firestore-only: exige transação atômica com atualização dos tempos e preservação da semântica dos lotes.
- **Inicialização Firestore-only** continua bloqueada em `assertFirestoreOnlyStartupSafe` até conclusão da auditoria de todos os caminhos mutáveis e workers.
- **Edição com mudança de pedido** no modo novo ainda não integra o outbox SharePoint: precisa de estratégia de evento pós-commit idempotente antes de liberação operacional.
- **Validação real no Firestore Emulator**, build completo, suíte integral e inspeção de recuperação de dependências ainda pendentes.
- Testes realizados são locais; não demonstram segurança de produção.
- Nenhum dado de produção foi alterado.

## Progresso
Estimativa histórica de 84% mantida até a conclusão de mais bloqueios funcionais e testes de integração.
