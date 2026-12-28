# Pacote 36 — auditoria sênior de dependências Redis / Firestore-only

## Escopo e método
Auditoria estática reproduzível de `server.ts` e `server/db.ts`, concentrada em bootstrap, persistência de lançamentos, contingência e cache. Não foi executada contra produção, nem substitui testes reais no Firestore Emulator. Executar `node scripts/firestore-redis-audit.mjs --json` para relatório JSON; `--strict` retorna status 2 enquanto existirem bloqueios críticos.

## Achados confirmados
- **FS-001 — Crítico:** `startServer` rejeita `FIRESTORE_ONLY=true` com `FIRESTORE_ONLY_NOT_READY`. Não remover até concluir operações e testes.
- **FS-002 — Crítico:** `commitLancamentoEdits` rejeita edições no modo novo; necessita transação de revisão e validação de conflitos, inclusive atualização do histórico e efeitos externos.
- **FS-003 — Crítico:** `bulkDeleteLancamentos` rejeita exclusões no modo novo; requer transação atômica de lançamentos, tempos, lotes e eventuais recibos, com semântica de idempotência explícita.
- **FS-004/005 — Alto:** fluxo de contingência Redis continua em `server.ts`, com ramificações Firestore existentes; revisar cada rota e seus guardas antes de retirar Redis.
- **FS-006 — Alto:** bootstrap legado Upstash permanece em `server/db.ts`; confirmar que o caminho de instalação nova não o executa e que não existem fallbacks silenciosos.
- **FS-007/008 — Médio:** cache Redis de listagem permanece em `server.ts`; a condição de backend deve ser verificada em testes de integração.

## Priorização
1. Implementar edições e exclusões Firestore-only com CAS e revalidação de dados, sem efeitos externos antes do commit.
2. Verificar todas as rotas de recuperação/contingência e seu comportamento em Firestore-only, incluindo autenticação e filas.
3. Auditar bootstrap, trabalhadores e rotas de exportação/importação para eliminar dependências obrigatórias de Redis.
4. Executar suíte de regressão, build e testes de concorrência com Firestore Emulator real.
5. Só então reavaliar `FIRESTORE_ONLY_NOT_READY`.

## Interpretação dos números
A contagem de referências Redis/Upstash é um **indicador de revisão**, não o número de defeitos ou de dependências ativas. Uma referência pode estar protegida por ramificação legada. O script lista 8 ocorrências auditáveis em 8 regras; três bloqueios críticos são intencionais e devem permanecer até haver implementação segura. A estimativa histórica de 84% não foi recalculada: uma auditoria não deve inflar o progresso sem corrigir fluxos funcionais.

## Testes
`node --test tests/firestore-redis-audit.test.mjs` — 2/2 aprovados. Sem instalações ou alterações de produção.
