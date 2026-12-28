# Continuação 05 — segurança de banco novo

Este pacote é cumulativo dos patches 01–04 e **não é a migração completa**.

Mudanças:
- `resetToSeeds()` rejeita redefinições de dados locais no modo Firestore-only, preservando a conta administrativa provisionada.
- Inicialização nova remove exclusões herdadas de sementes históricas.
- Endpoint `/api/firebase/status` não informa Redis ativo quando o modo Firestore-only foi solicitado.
- Testes de regressão de código em `tests/firestore-only-seed-reset.test.mjs`.

**Bloqueios mantidos:** `FIRESTORE_ONLY_NOT_READY`; consumidores Redis, persistência operacional, login/CRUD e reinício de ponta a ponta não validados. Não houve deploy nem escrita em produção.
