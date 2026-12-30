# Pacote 41 — revisão de build e suíte

## Execução

- `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline`: interrompido por timeout de 110 segundos. A instalação ficou incompleta; não usar o diretório node_modules como evidência de dependências disponíveis.
- `node --experimental-strip-types --test tests/firestore-*.test.mjs`: 148 verificações, 135 aprovadas, 13 falhas de inicialização de arquivos de teste devido a dependências ausentes/incompletas (ioredis, esbuild e demais módulos). Não representa aprovação da suíte completa.
- `node --experimental-strip-types --test tests/firestore-build-suite-preflight.test.mjs tests/firestore-operational-repository.test.mjs`: 20/20 aprovados.
- `node scripts/firestore-build-suite-preflight.mjs`: código 2, dependências insuficientes. Resultado detalhado em `cd-preflight41.json`.

## Alterações

- `scripts/firestore-build-suite-preflight.mjs`: verifica a existência dos pontos de entrada dos módulos necessários para build, lint e testes, inclusive quando há diretórios incompletos em `node_modules`; retorna código não zero em caso de bloqueio.
- `tests/firestore-build-suite-preflight.test.mjs`: quatro testes de classificação de ambiente.

## Pendências

- Repetir instalação de dependências em ambiente com acesso e tempo suficientes; depois executar `npm run lint`, `npm run build` e a suíte integral.
- Corrigir regressões funcionais que aparecerem com ambiente completo; executar Firestore Emulator e testes de múltiplas instâncias.
- Revisar caminhos auxiliares Redis e fluxo de inicialização. `FIRESTORE_ONLY_NOT_READY` permanece ativo.

Não houve alteração em produção. Estimativa histórica de implementação: 84%, sem incremento por trabalho de diagnóstico.
