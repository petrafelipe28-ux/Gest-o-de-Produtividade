# Pacote 40 — auditoria de build e suíte

## Execução realizada

- `node --experimental-strip-types --test tests/*.test.mjs`: 286 verificações, 218 aprovadas, 67 falhas, 1 ignorada, antes das correções desta etapa. Log: `cd-suite40.log` (incluído no pacote).
- A maioria das falhas é de carregamento de módulos não instalados (esbuild, dotenv, ioredis, @firebase/rules-unit-testing, etc.). Não equivalem a regressões funcionais comprovadas.
- Três falhas de teste foram investigadas: dois testes de auditoria exigiam bloqueios já removidos e um subprocesso não habilitava strip-types ao carregar .ts. Corrigidos os testes.
- Testes pós-correção: `node --experimental-strip-types --test tests/firestore-operational-repository.test.mjs tests/firestore-redis-audit.test.mjs`: 19/19. `node --experimental-strip-types --test tests/cd-migration-preflight-integrity.test.mjs`: 6/6.
- `tsc --noEmit` foi tentado, mas o ambiente sem dependências/tipos instalados produziu erros de resolução de módulos; não representa lint validado.
- `npm run build` não executável neste ambiente: dependências locais `vite` e `esbuild` não instaladas. Nenhuma instalação foi solicitada ao usuário ou executada no ambiente dele.

## Correções

- `tests/firestore-redis-audit.test.mjs`: passa a validar os achados atuais e saída estrita dinâmica, sem exigir falhas históricas.
- `tests/cd-migration-preflight-integrity.test.mjs`: subprocessos executam com `--experimental-strip-types` para compatibilidade com o runner Node 22.

## Bloqueios remanescentes

- Build real, lint completo e suíte com dependências instaladas.
- Firestore Emulator real e testes multi-instância.
- Auditoria funcional de caminhos Redis, workers e operações auxiliares.
- Startup Firestore-only permanece bloqueado por `FIRESTORE_ONLY_NOT_READY`; não retirar sem gates e validação.

Nenhuma conexão de produção ou migração de dados foi realizada. A estimativa histórica de implementação (84%) não foi aumentada por correções da infraestrutura de testes.
