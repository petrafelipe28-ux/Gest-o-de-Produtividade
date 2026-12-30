# CD Produtividade — continuação 07

Este arquivo registra o estado verificável da implementação, não uma conclusão de migração.

## Alterações
- `server/firestoreSessionStore.ts`: a contagem de tentativas de login rejeita registros ativos corrompidos, negativos ou saturados em vez de permitir contador inválido; janelas novas usam expiração validada.
- `tests/firestore-rate-limit-integrity.test.mjs`: dois testes de regressão direcionados.
- `scripts/firestore-only-readiness-audit.mjs`: inventário conservador de chamadas Redis e bloqueios de inicialização. `node scripts/firestore-only-readiness-audit.mjs --json` imprime JSON e retorna código 1 enquanto houver pendências.

## Evidências
- 23/23 testes direcionados passaram no Node 22 (sem serviços externos).
- `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` excedeu 90 segundos neste ambiente; portanto lint e build não foram executados.
- Firestore Emulator, Auth Emulator, login/CRUD, reinício e recuperação durável não foram validados.

## Pendências bloqueantes
- Remover todas as dependências operacionais de Redis com equivalentes duráveis Firestore, sem perder atomicidade.
- Persistir e recuperar caixas, lançamentos e demais coleções de um banco novo.
- Validar identidade, sessão, autorização e CRUD com emuladores em execução, inclusive após reinício.
- Instalar dependências e passar lint/build e testes de integração.
- Somente depois reavaliar o bloqueio `FIRESTORE_ONLY_NOT_READY`.

Não executar este projeto em produção com FIRESTORE_ONLY=true; o modo está deliberadamente bloqueado. Nenhum acesso a produção foi feito.
