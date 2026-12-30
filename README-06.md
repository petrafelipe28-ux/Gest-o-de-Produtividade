# Continuação 06 — integridade de sessões Firestore

Pacote cumulativo das alterações 01–05.

- `server/firestoreSessionStore.ts`: valida os campos da sessão em leituras e escritas, rejeitando registros corrompidos ou inconsistentes; limita TTL a 24 horas e verifica overflow de expiração.
- `tests/firestore-session-validation.test.mjs`: cinco testes funcionais dos validadores sem dependência do emulador.
- Testes cumulativos: 21/21 aprovados com `node --experimental-strip-types --test tests/*.test.mjs`.

**Não é a migração completa.** `FIRESTORE_ONLY_NOT_READY` permanece; persistência operacional, substituição de Redis, login/CRUD de ponta a ponta, reinício, lint e build ainda precisam ser validados. Nenhuma operação em produção.
