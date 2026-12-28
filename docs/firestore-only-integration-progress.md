# Acompanhamento da integração Firestore-only

Atualizado em 2026-12-28. Branch: `validacao-firestore-only`.

## Índice de conclusão por marcos verificáveis

**50% (5/10 marcos concluídos)**. Trata-se de um indicador de entrega técnica, **não** de cobertura de linhas de código, volume de rotas migradas ou autorização para produção.

| Marco | Estado | Evidência / ressalva |
| --- | --- | --- |
| 1. Código consolidado importado | Concluído | Commit 89dcaf9 |
| 2. Build e TypeScript | Concluído | Workflow remoto aprovado |
| 3. Repositório operacional com revisão CAS | Concluído | `server/firestoreOperationalRepository.ts` |
| 4. Confirmação atômica e idempotente (primitiva) | Concluído | `confirmBatch` e testes sintéticos |
| 5. Reinício atômico (primitiva) e testes | Concluído | `prepareResetAndCommit` e testes sintéticos |
| 6. Rotas Express de lançamentos/correções/exclusões | Parcial, não contabilizado | `server.ts` usa `db`; `server/db.ts` já possui caminhos Firestore, mas ainda há fluxos legados |
| 7. Remoção dos caminhos operacionais Redis/Upstash | Pendente | `server/db.ts` ainda importa funções de Redis/Upstash |
| 8. Testes de integração com Firestore Emulator | Pendente | Testes atuais usam armazenamento simulado |
| 9. Revisão de segurança, autorização e regressão de todas as rotas | Pendente | Build não valida comportamento completo |
| 10. Liberação controlada do startup Firestore-only | Pendente | `FIRESTORE_ONLY_NOT_READY` deve continuar bloqueando |

## Observações de integração

- O serviço `server/firestoreOperationalMutations.ts` implementa inserção, correção e exclusão com CAS, mas não foi conectado automaticamente às rotas Express; o fluxo principal usa métodos de `server/db.ts`.
- O módulo `server/db.ts` contém ramificações para Firestore-only em separadores, caixas, lançamentos, tempos ociosos, atividade e reinícios; isso **não** comprova cobertura funcional completa.
- A transferência administrativa legada `transferirLoteAdministrativo` ainda grava via `saveLancamentosToUpstash`; requer revisão explícita antes de qualquer ativação.
- A existência da dependência `ioredis` não significa, por si só, que cada rota ainda dependa do Redis; é necessário auditar os caminhos de execução.
- O índice será alterado somente quando cada marco tiver evidência verificável.

## Restrições obrigatórias

Não habilitar `FIRESTORE_ONLY=true` em produção, não remover `FIRESTORE_ONLY_NOT_READY`, não modificar `main`, não executar deploy e não acessar dados operacionais reais durante os testes.
