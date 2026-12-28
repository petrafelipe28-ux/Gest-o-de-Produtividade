# Pacote 34 — bloqueio distribuído de manutenção

## Implementado
- `server/firestoreManifestMaintenanceLock.ts`: aquisição exclusiva por coleção, verificação de posse e liberação com token. Não há expiração automática para evitar perda silenciosa da exclusividade durante uma limpeza demorada.
- `server/firestoreOperationalManifest.ts`: publicação unitária e publicação em lote leem o bloqueio de manutenção na mesma transação que lê e publica os manifestos. Uma manutenção ativa bloqueia novas publicações.
- `server/firestoreManifestGarbageCollector.ts`: exclusão exige quiescência global dos leitores/escritores, token válido e verificação da posse antes de cada exclusão. Auditoria `dryRun` permanece disponível sem bloqueio.
- Testes novos para exclusividade, token incorreto, validação de coleção, bloqueio obrigatório e perda de bloqueio durante a coleta.

## Testes
`node --experimental-strip-types --test tests/firestore-manifest-maintenance-lock.test.mjs tests/firestore-manifest-garbage-collector.test.mjs tests/firestore-operational-manifest.test.mjs tests/firestore-manifest-batch.test.mjs`
Resultado: 18 aprovados, 0 falhas (testes simulados, sem Firestore Emulator real).

## Limitações e riscos
- Bloqueio de **publicação de manifestos**, não de leitura de páginas nem de preparação de novas páginas. A exclusão continua condicionada a parada global de leitores e escritores.
- Não existe orquestração operacional de manutenção ou recuperação de bloqueio abandonado; uma falha pode exigir intervenção supervisionada para liberar o token.
- Não há validação real com múltiplas instâncias no Firestore Emulator.
- Firestore-only continua bloqueado por `FIRESTORE_ONLY_NOT_READY`. Nenhum dado de produção alterado.
- Progresso técnico aproximado: 83%, não representa prontidão para produção.
