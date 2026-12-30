# Firestore-only — pacote 09: repositório operacional

Implementado `server/firestoreOperationalRepository.ts`: persistência Firestore transacional com controle otimista de revisão para seis coleções, leitura após recriar o repositório, rejeição de estado corrompido e de escrita concorrente obsoleta. Testes em `tests/firestore-operational-repository.test.mjs`.

## Limitações importantes

Este é o primeiro componente da substituição dos fluxos operacionais, **não está ligado às mutações de `server/db.ts`**. Os documentos `_operational_v1/{coleção}` guardam um array por documento: **não apropriado para bases grandes**, por causa do limite de tamanho por documento do Firestore. Antes da integração, é necessário particionar lançamentos/caixas, estabelecer transações e regras de segurança, adaptar todos os writers, ler o estado na inicialização, testar no emulador, login/CRUD/restart e executar lint/build. Não usar como persistência final em produção.

`FIRESTORE_ONLY_NOT_READY` foi mantido. Nenhum acesso a produção foi feito.
