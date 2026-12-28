# CD Produtividade — pacote consolidado 01–04

Este pacote reúne alterações dos patches anteriores (03 + 04, sendo 03 cumulativo de 01 e 02). **Não é a implementação final Firestore-only**.

## Arquivos
- `server.ts`: seleção do backend de segurança Firestore quando `FIRESTORE_ONLY=true`, sem liberar o servidor incompleto.
- `server/db.ts`: caminho de bootstrap de banco novo, sem contas administrativas padrão.
- `server/firestoreFreshBootstrap.ts`: verificação do marcador e supervisor provisionado.
- `server/firestoreSessionStore.ts`: IDs de limitação de login por SHA-256 e validação de parâmetros.
- `tests/*.test.mjs`: testes de regressão.

## Testes executados neste ambiente
`node --experimental-strip-types --test tests/*.test.mjs` — 13 aprovados, 0 falhas (Node 22.16.0).
Não foram executados: lint, build, Firestore Emulator, processo real do servidor.

## Bloqueios reais
- `FIRESTORE_ONLY_NOT_READY` continua ativo de propósito.
- O processo completo ainda tem consumidores Redis, dependências de recuperação e persistência não convertidas.
- Não há comprovação de login, CRUD e reinício do processo completo sem Redis.
- O bootstrap de supervisor está restrito ao emulador e a exclusividade com escritores externos ainda não está garantida.

## Aplicação
Compare com seu checkout antes de substituir arquivos. Não execute deploy ou escritas em produção. Não é necessário importar histórico.
