# Ensaio offline da reconciliação

`scripts/cd-migration-dry-run.mjs` combina o reconciliador existente, o mapeamento REST Firestore de `cd-migration-batch-plan.mjs` e o executor por recibos, usando um destino exclusivamente em memória. Não abre conexões, não altera Redis ou Firestore, não grava checkpoints duráveis e não concede autoridade de migração. O relatório contém somente agregados, nomes de coleções e estados. Não substitui a auditoria da origem ou a comprovação de backup restaurável.

No PowerShell, a partir da raiz do projeto:

```powershell
$env:DRY_RUN = 'true'
$env:READ_ONLY = 'true'
node scripts/cd-migration-dry-run.mjs --synthetic
node --test tests/cd-migration-dry-run.test.mjs tests/cd-migration-reconciliation.test.mjs
```

Também estão disponíveis `npm run migration:dry-run` e `npm run migration:test`.

O comando é sempre offline e somente leitura independentemente dessas variáveis. Os pontos de entrada legados de importação/finalização agora também recusam gravações enquanto `DRY_RUN` e `READ_ONLY` não forem ambos explicitamente `false`. Essas variáveis, por si só, não comprovam backup restaurável nem autorizam produção; os demais pré-requisitos continuam obrigatórios.

Para examinar um arquivo cifrado local `cd-raw-v1` já existente, configure `CD_MIGRATION_ARCHIVE_PASSWORD` no ambiente privado, sem incluir a senha em argumentos, histórico ou chat, e execute:

```powershell
node scripts/cd-migration-dry-run.mjs --archive 'C:\CAMINHO_PROTEGIDO\captura.enc'
```

A captura bruta forense é analisada, mas permanece `blocked`: não comprova captura integral nem autoriza importação. Falha na leitura, autenticação ou formato do arquivo não divulga caminho, senha ou conteúdo. Use armazenamento local com ACL restrita para a captura e qualquer relatório redirecionado; a senha e os dados descriptografados existem na memória do processo.

O resultado `simulated_and_verified` cobre somente os registros preparados por `reconcile()`: não comprova a completude do histórico, das caixas ou do destino. Os recibos e a retomada testados existem apenas na memória. Se houver exclusões de intervalos, este ensaio bloqueia o plano reduzido porque a representação `config/intervalos_excluidos` pertence ao `compileHandoff()` e não pode ser omitida silenciosamente. A ausência desse hash no arquivo não prova ausência na origem. Conflitos e capturas forenses também bloqueiam a simulação de escrita.

## Preparação progressiva e reversão

O planejador existente usa IDs existentes, documentos com precondição create-only e lotes com recibo; o executor reserva orçamento, confere todos os recibos e os destinos dos lotes não confirmados antes da primeira gravação de negócio, retoma lotes confirmados e compara o conteúdo retornado. A verificação antecipada adiciona leituras e reservas de orçamento; ela não elimina a necessidade da precondição create-only diante de concorrência. Antes de qualquer operação real, exigir prova de captura consistente de todas as fontes, restauração isolada do backup completo, homologação das regras e permissões, destino e quotas verificados, reconciliação de caixas/intervalos, tratamento de discrepâncias, testes com emulador e autorização humana explícita. O ensaio não valida esses requisitos. Não executar os modos de importação existentes com dados reais como consequência deste ensaio.

Planejar uma janela por lote, acompanhar contagens, recibos, orçamento, erros e filas, e interromper diante de discrepância ou resultado incerto. Para rollback antes de alterar a autoridade, manter Redis e backup intactos e parar a execução. Após qualquer escrita operacional no destino, preservar e reconciliar o delta posterior antes de considerar retorno; não restaurar uma cópia antiga por cima de dados novos. O procedimento específico deve ser aprovado e ensaiado antes de qualquer corte.
