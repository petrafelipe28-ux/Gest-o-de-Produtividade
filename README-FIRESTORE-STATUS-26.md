# Pacote 26 — planejamento de particionamento

## Implementado
- `server/firestoreOperationalPartition.ts`: planejamento determinístico de páginas até 450 KB (UTF-8), com validação de ordem, contagem e tamanho; limite defensivo de 350 páginas.
- `tests/firestore-operational-partition.test.mjs`: seis testes locais aprovados.

## Limites e segurança
- O adaptador `createFirestoreOperationalStorage` ainda usa um documento por coleção e mantém limite de 700 KB. O planejador **não está conectado** ao armazenamento; não há migração automática de layout nem alteração em produção.
- Para habilitar particionamento real, falta manifesto com revisão e lista de páginas imutáveis, commit atômico de manifesto/páginas, leitura consistente, limpeza de páginas órfãs, limites transacionais, testes no Firestore Emulator e tratamento de falhas entre instâncias.
- `FIRESTORE_ONLY_NOT_READY` permanece necessário.

## Execução
`node --experimental-strip-types --test tests/firestore-operational-partition.test.mjs`
Resultado: 6 aprovados, 0 falhas.
