# Pacote 44 — build de produção

- Tentativa `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline --fetch-retries=0`: erro interno do npm (`Exit handler never called!`), instalação incompleta. Não considerar build executada.
- Corrigido `scripts/firestore-validate-build.mjs`: dependências de teste não bloqueiam a build de produção; verifica também os executáveis locais de tsc, vite e esbuild antes de executar.
- `scripts/firestore-build-suite-preflight.mjs`: requisitos de build e requisitos da suíte separados.
- Testes direcionados: 11/11 aprovados.
- Validação real: `BLOCKED_BY_DEPENDENCIES` (exit 2); compilação TypeScript, Vite e esbuild não executadas neste ambiente.
- Logs: `build-44-validation.log`, `build-44-tests.log`, `build-44-npm.log`.
- `FIRESTORE_ONLY_NOT_READY` permanece. Sem validação de produção e sem alterações em dados de produção.
