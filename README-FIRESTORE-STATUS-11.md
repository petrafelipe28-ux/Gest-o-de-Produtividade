# Pacote 11 — integração de leitura em server/db.ts

- `initializeFreshFirestore` agora recupera as seis coleções por `createOperationalRepository(createFirestoreOperationalStorage(client))` antes de publicar o estado RAM.
- Falhas ou snapshots corrompidos interrompem a inicialização; nenhum fallback silencioso para arrays vazios após erro.
- Contagem de caixas deriva do estado recuperado.
- 9 testes do repositório + 2 testes de integração estrutural passaram.

## Pendências bloqueantes

- Escritas operacionais ainda não foram integradas ao repositório; `persist()` agenda somente Excel.
- A leitura de coleções ausentes ainda representa array vazio, sem manifesto transacional de instalação.
- Documentos de coleção ainda não estão particionados; limite de 700 KB.
- Consumidores Redis restantes, login/CRUD/restart no Firestore Emulator, lint/build não validados.
- `FIRESTORE_ONLY_NOT_READY` deve permanecer ativo. Não usar em produção.
