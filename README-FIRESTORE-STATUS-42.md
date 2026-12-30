# Pacote 42 — Validação de build

## Entrega
- Novo `scripts/firestore-validate-build.mjs`: gate executável para TypeScript, Vite e esbuild, em ordem, com logs estruturados, falha imediata e códigos de saída distintos (0: aprovado, 1: erro real de compilação, 2: dependências ausentes).
- Novo `tests/firestore-validate-build.test.mjs`: cinco cenários de falha e sucesso do gate.
- Reutiliza o preflight do pacote 41. Não altera o código operacional, as flags do manifesto nem os dados.

## Evidência
- `node --test tests/firestore-validate-build.test.mjs tests/firestore-build-suite-preflight.test.mjs`: 9/9 aprovados.
- `node scripts/firestore-validate-build.mjs`: exit code 2, `BLOCKED_BY_DEPENDENCIES`.
- O build real NÃO foi executado por falta de dependências. Não é possível afirmar que TypeScript, frontend ou backend compilam.

## Pendências
- Disponibilizar dependências completas no ambiente de validação, executar gate real e corrigir erros concretos.
- Rodar suíte integral, Firestore Emulator, fluxos de reinício e concorrência.
- Auditar caminhos Redis residuais; manter `FIRESTORE_ONLY_NOT_READY` até conclusão.

Estimativa técnica mantida em 84% (subjetiva, não prontidão de produção).
