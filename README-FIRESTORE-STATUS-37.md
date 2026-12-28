# Pacote 37 — política de inicialização Firestore-only

## Implementado
- `server/firestoreStartupPolicy.ts`: política pura e testável de seleção de autoridade, exigência de Redis, portal de recuperação legado e bloqueio de inicialização.
- `server.ts`: seleção de stores de segurança a partir da política; bloqueio Firestore-only preservado; portal de recuperação Redis não é selecionado no modo novo.
- `server/migrationAuthority.ts`: `redisRequiredForStartup` deixa de exigir Redis em `FIRESTORE_ONLY=true`, mesmo sem a flag histórica de destino.
- Testes novos da política e atualização dos testes estáticos para verificar o guard centralizado.

## Verificações
`node --experimental-strip-types --test tests/firestore-startup-policy.test.mjs tests/firestore-only-fail-closed.test.mjs tests/firestore-only-security-selection.test.mjs`: 11/11 aprovados.

A suíte `tests/firestore-backend-config.test.mjs` não pôde executar neste ambiente porque `ioredis` não está instalado; não contabilizar como aprovação. Build e emulador real não foram executados.

## Bloqueios ainda existentes
- `FIRESTORE_ONLY_NOT_READY` continua impedindo a inicialização do modo novo.
- `recoveredDependencies()` e fluxos de recuperação ainda precisam ser unificados sob a política antes da liberação do guard.
- Edição e exclusão de lançamentos no Firestore-only, revisão de workers, validação com emulador e build completo continuam pendentes.
- Sem alterações em banco de produção.

## Progresso
Estimativa histórica de 84% mantida: a refatoração de inicialização não equivale a modo Firestore-only liberado.
