# Diagnóstico do diário legado de caixas

Execute no checkout desta revisão, com Node 24 e dependências instaladas. Use um ambiente autorizado em que `REDIS_URL` já esteja carregada de forma segura. Não a passe na linha de comando nem a compartilhe.

```bash
node scripts/diagnosticar-diario-caixas-redis.mjs
```

O script usa TYPE, HLEN e HSCAN para ler uma única chave. Mostra apenas contagens por tipo e não imprime códigos, documentos, URL ou credenciais. `missingItem` significa que não existe o campo `item`; não é tratado como exclusão. Exclusões válidas exigem `item: null`, código e data válidos. Diferenças de caixa e espaços só são normalizadas se a identidade do código continua a mesma. Campos conflitantes ou inválidos permanecem intactos.

Se for preciso investigar uma alteração ou exclusão que possa não estar refletida na base operacional, rode durante uma pausa:

```bash
node scripts/diagnosticar-diario-caixas-redis.mjs --compare-durable
```

A comparação lê também o cache Redis durável por páginas, não consulta o Firestore. Diferenças pedem conferência da revisão completa em `config/caixas_base_revision` e `base:caixas:v2` → `__revision`, e pontualmente do diário oficial `caixas_base_changes`, sem varredura. Um registro de inclusão ausente pode ter sido excluído posteriormente; a comparação não demonstra perda. Se a revisão mudou durante a leitura, ou se o diário estava recebendo gravações, repita com a operação pausada. Não use o relatório para apagar, restaurar ou reimportar registros.

Quando o diário legado tem entradas inválidas, o backend descarta apenas a cópia legada da Base Geral e exige uma recuperação por revisão. Cadastros, lançamentos e reinícios carregados independentemente no Redis são preservados. Se a recuperação da base não for validada, a inicialização não libera operações.
