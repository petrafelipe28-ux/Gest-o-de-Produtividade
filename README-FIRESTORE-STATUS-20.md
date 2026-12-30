# Firestore-only — pacote 20

## Mudanças verificadas

- `server/db.ts`: quatro operações de caixas (upsert, importação, exclusão, limpeza) gravam no snapshot operacional versionado (`caixas_base`) antes de publicar o estado em memória. A fila `runCaixasWrite` já serializa essas mutações por instância.
- A recuperação fresh de caixas é a fonte canônica; `ensureCaixasAtualizadas` não executa consultas legadas em Firestore-only.
- Edição e exclusão de lançamentos e reinício de produtividade ficam bloqueados explicitamente no modo fresh, evitando gravações nos documentos antigos antes da implementação transacional completa.

## Testes

- 18/18 testes direcionados passaram (`node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs tests/firestore-db-operational-wiring.test.mjs tests/firestore-caixas-wiring.test.mjs`). Incluem verificações estáticas da ligação de caixas e testes do repositório; não são testes end-to-end.
- Não foi possível rodar lint/build completos nem Firestore Emulator nesta rodada; `node_modules` está ausente.

## Bloqueadores críticos restantes

1. Implementar reinícios atômicos e alterações/exclusões de lançamentos sem dependências legadas.
2. Executar cenários reais de falha de conexão, concorrência entre instâncias e reinício no Firestore Emulator.
3. Particionar documentos acima de 700 KB (inclusive recibos) mantendo idempotência e transações.
4. Auditar outros caminhos de escrita, autorização e remoção de Redis; instalar dependências e corrigir a suíte completa.

O bloqueio `FIRESTORE_ONLY_NOT_READY` permanece. Nenhuma gravação em produção.
