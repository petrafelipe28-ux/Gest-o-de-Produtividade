# Escopo aprovado: migração Firestore-only — caixas legadas descartáveis

Estado: **decisão de escopo registrada; não autoriza execução destrutiva**.

## Decisão

Na futura transição para Firestore-only, **não é obrigatório preservar nem reconciliar o histórico de caixas antigas** armazenado nas chaves legadas Redis/Upstash. Uma coleção operacional de caixas vazia pode ser um estado inicial válido, desde que os fluxos de cadastro, importação, consulta e operação funcionem corretamente com esse estado.

**É obrigatório preservar integralmente**, até reconciliação e aceite explícitos:
- lançamentos e confirmações, inclusive controles de idempotência;
- métricas de produtividade, tempos de operação, tempos ociosos, estados e reinícios;
- cadastros de separadores, operadores, supervisores e permissões;
- históricos operacionais, trilhas de auditoria e vínculos necessários para interpretá-los.

A dispensa de reconciliação de caixas **não** permite excluir lançamentos vinculados a caixas antigas, limpar históricos, reescrever referências ou eliminar controles de integridade. Referências históricas a caixas podem continuar existindo sem exigir importação de todo o catálogo antigo; validar o comportamento das consultas e relatórios.

## Evidências observadas, não conclusões de migração

- Redis `base:caixas:redis_primary:v1`: HASH, `__count=877` (declarado).
- Redis `base:caixas:v2`: HASH, `__count=41687` (declarado).
- Redis `upstash:caixas_base`: STRING JSON, ~6,5 MB; contagem não auditada.
- Redis `upstash:caixas_base:backup_latest`: STRING JSON, ~6,5 MB; contagem não auditada.
- Firestore `_migration_receipts/caixas-recentes-20261214-v1`: `count=5000`, `kind=preliminary_staging_not_authoritative`.
- No console Firestore (default), foram visualizadas coleções de migração, `separadores` e `supervisores`; a ausência visual das demais coleções não é prova de inexistência de dados em outras estruturas.

Esses números representam fontes e recortes diferentes e **não devem ser somados nem comparados como perda de registros**.

## Critérios de aceite técnico

1. Inicialização Firestore-only com `caixas_base=[]` deve ser suportada sem sementes automáticas ou leitura obrigatória do Redis.
2. Importação e inclusão de novas caixas devem funcionar no Firestore sem reconstruir automaticamente o catálogo histórico legado.
3. Confirmações, lançamentos, métricas, operadores e históricos não podem ser apagados, reinicializados ou alterados para contornar a ausência de caixas antigas.
4. Fluxos que exigirem referência de caixa devem apresentar erro explícito e seguro, nunca criar dados fictícios nem excluir dados históricos.
5. Testes de integração e concorrência devem cobrir a base de caixas vazia, a inclusão posterior de caixas e a preservação de registros operacionais existentes.
6. Auditoria e reconciliação dos dados **não descartáveis** continuam obrigatórias antes da transição real.

## Restrições operacionais

Executar mudanças somente na branch `validacao-firestore-only`. Não realizar merge para `main`, deploy, ativação de produção, exclusão de chaves Redis, limpeza de documentos Firestore ou operações sobre dados reais. Preservar os gates `FIRESTORE_ONLY_NOT_READY` e `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY`. SharePoint está fora de escopo.

## Próximas verificações

- Inventariar persistência e leitura de lançamentos, tempos, estados, confirmações e históricos, identificando as fontes reais sem expor dados sensíveis.
- Identificar fluxos de caixas que ainda acionam Redis no modo Firestore-only.
- Executar testes automatizados para base vazia e recuperação de falhas.
- Preparar procedimento de reconciliação **somente** para os dados obrigatoriamente preservados.
