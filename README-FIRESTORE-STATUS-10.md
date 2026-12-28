# Pacote 10 — proteção de limites do repositório operacional

Alterado `server/firestoreOperationalRepository.ts` para rejeitar coleções não previstas, objetos circulares e snapshots maiores que 700.000 bytes (margem abaixo do limite de 1 MiB por documento do Firestore). Três testes novos em `tests/firestore-operational-repository.test.mjs`.

Validação: `node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs`: 9/9 aprovados.

Bateria `tests/firestore-*.test.mjs`: 38 aprovados, 13 falhas; dependências não instaladas (`node_modules` ausente), impossibilitando validação integral. Não confundir estes números com testes de integração bem-sucedidos.

**Pendências não resolvidas:** particionamento de dados grandes, ligação do repositório aos métodos de `server/db.ts`, eliminação dos consumidores Redis, persistência e recuperação duráveis após reinício, login/CRUD em emulador, lint/build e testes de integração. `FIRESTORE_ONLY_NOT_READY` permanece. Nenhum acesso a produção.
