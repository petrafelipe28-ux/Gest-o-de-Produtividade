# CD Produtividade — continuação Firestore-only (patch incremental)

Este pacote contém o código real atualizado a partir do ZIP enviado e inclui os patches anteriores. **Não está pronto para ativação nem produção.**

## Mudança nova
- `server.ts`: seleciona repositórios de sessão e rate limiting do Firestore quando `FIRESTORE_ONLY=true`, mesmo sem `FIRESTORE_BACKEND_TARGET` histórico; rejeita combinação contraditória com `REDIS_PRIMARY_TEMPORARY=true`.
- `tests/firestore-only-security-selection.test.mjs`: testes de regressão.
- Inclui `server/db.ts`, `server/firestoreFreshBootstrap.ts` e os testes dos patches anteriores.

O bloqueio `FIRESTORE_ONLY_NOT_READY` foi **preservado**. O sistema ainda tem dependências Redis, recuperação histórica e gravações que precisam ser convertidas. Não há demonstração de login/CRUD/reinício end-to-end.

## Aplicar
Compare as diferenças antes de sobrescrever arquivos; o ZIP fornecido pelo usuário pode estar desatualizado em relação ao checkout local.

## Testes
`node --experimental-strip-types --test tests/firestore-fresh-bootstrap.test.mjs tests/firestore-only-no-default-admin.test.mjs tests/firestore-only-security-selection.test.mjs`

Não foi executado lint, build ou Firestore Emulator; o projeto exportado não inclui `node_modules`. Nenhuma escrita em produção.
