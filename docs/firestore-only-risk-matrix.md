# Matriz parcial de riscos Firestore-only

Esta matriz registra os fluxos examinados, não substitui a auditoria integral nem
reconciliação autenticada. Produção permanece bloqueada.

| Arquivo / fluxo | Dependência e risco | Severidade | Estado e evidência |
| --- | --- | --- | --- |
| `server/db.ts`, edição de lançamentos | Cadastro podia mudar entre validação e gravação; retry podia sobrescrever edição concorrente | Crítica | Mitigado para disputas durante a operação por CAS de lançamentos e cadastro, sem retry; `firestore-launch-edit-concurrency.test.ts` e teste de emulador |
| `server.ts`, rotas de edição | Rejeições assíncronas não eram encaminhadas ao tratamento de erros no Express 4 | Alta | Mitigado; `firestore-launch-edit-route.test.mjs` |
| `server/db.ts`, edição por cliente | API não exige revisão observada pelo usuário; uma requisição antiga enviada depois de outra ainda pode sobrescrevê-la | Alta | Aberto; requer contrato de versão ponta a ponta e testes de interface/API |
| `server/db.ts`, exclusões de intervalos | Caminho legado e falta de implementação Firestore-only | Alta | Bloqueado preventivamente; `firestore-interval-exclusions-guard.test.mjs`; funcionalidade ainda pendente |
| `server/firestoreOperationalRepository.ts` | Snapshots agregados limitados a 700.000 bytes; contenção e crescimento | Alta | Aberto; partição existente requer avaliação de compatibilidade e operação atômica |
| `server/firestoreManifestActivation.ts` | Modo experimental de manifestos precisa aceitar lotes completos de edição e reinício | Alta | Mitigado para os conjuntos explícitos por testes de CAS de manifestos; ativação restrita ao emulador, integração ponta a ponta pendente |
| `server/db.ts` e demais consumidores | Chamadas Redis/Upstash e caches ainda não foram classificados integralmente | Alta | Aberto; auditoria estática é inventário, não prova de execução |
| `server/firestoreStartupPolicy.ts` e `server/db.ts` | Ativação incompleta e remoção administrativa | Crítica | Bloqueios `FIRESTORE_ONLY_NOT_READY` e `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY` preservados |
| Integração SharePoint | Integração adiada explicitamente | Fora do escopo | Não alterada neste ciclo |

O CAS de edição regrava a fotografia do cadastro para comparar sua revisão na
mesma transação. Isso aumenta contenção e custos; não demonstra escalabilidade.
Dados reais não foram consultados nem reconciliados.
