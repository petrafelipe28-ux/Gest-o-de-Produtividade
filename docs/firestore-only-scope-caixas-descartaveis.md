# Escopo aprovado: migração Firestore-only — caixas legadas descartáveis

Estado: **decisão de escopo registrada; não autoriza execução destrutiva**.

## Decisão

Na futura transição para Firestore-only, **a base inicial de caixas deve refletir as caixas já existentes e atualmente utilizadas no sistema**, a partir de um snapshot autoritativo identificado e validado. Não é obrigatório preservar nem reconciliar integralmente todo o histórico antigo de caixas armazenado nas chaves legadas Redis/Upstash. **Não iniciar com uma base vazia por padrão, não gerar caixas fictícias e não presumir que o recibo preliminar de 5.000 registros é o snapshot correto.** A escolha do recorte atual exige evidência de origem, critérios de seleção e verificação de integridade.

**É obrigatório preservar integralmente**, até reconciliação e aceite explícitos:
- lançamentos e confirmações, inclusive controles de idempotência;
- métricas de produtividade, tempos de operação, tempos ociosos, estados e reinícios;
- cadastros de separadores, operadores, supervisores e permissões;
- históricos operacionais, trilhas de auditoria e vínculos necessários para interpretá-los.

A dispensa de reconciliação de caixas **não** permite excluir lançamentos vinculados a caixas antigas, limpar históricos, reescrever referências ou eliminar controles de integridade. Referências históricas a caixas podem continuar existindo sem exigir importação de todo o catálogo antigo; validar o comportamento das consultas e relatórios.

## Diretriz atual: utilizar somente o Firestore existente

A preparação passa a considerar **exclusivamente os documentos que já existem no projeto Firestore `cd-produtividade`** como candidatos à base inicial. Não planejar importação, sincronização, recuperação nem leitura de Redis/Upstash para compor a nova base. Não inferir que dados presentes em coleções de staging ou recibos preliminares já estão publicados como dados operacionais.

**Critério de go/no-go sem acesso às bases antigas:** validar diretamente no Firestore a existência, integridade e leitura pela aplicação de caixas atuais, lançamentos, confirmações, produtividade/tempos, operadores, supervisores e históricos. Registrar para cada conjunto a coleção canônica, contagem, evidência de leitura e resultado de teste; não fabricar contagens nem afirmar preservação histórica que não possa ser demonstrada. Se faltar dado obrigatório, marcar o conjunto como pendente e manter a ativação bloqueada; não contornar a ausência apagando dados ou preenchendo com sementes.

Esta diretriz substitui qualquer etapa anterior de seleção/importação de caixas a partir de Redis/Upstash. A dispensa do legado não equivale a autorização para perda de lançamentos, produtividade, operadores ou históricos.

## Evidências observadas, não conclusões de migração

- Redis `base:caixas:redis_primary:v1`: HASH, `__count=877` (declarado).
- Redis `base:caixas:v2`: HASH, `__count=41687` (declarado).
- Redis `upstash:caixas_base`: STRING JSON, ~6,5 MB; contagem não auditada.
- Redis `upstash:caixas_base:backup_latest`: STRING JSON, ~6,5 MB; contagem não auditada.
- Firestore `_migration_receipts/caixas-recentes-20261214-v1`: `count=5000`, `kind=preliminary_staging_not_authoritative`.
- No console Firestore (default), foram visualizadas coleções de migração, `separadores` e `supervisores`; a ausência visual das demais coleções não é prova de inexistência de dados em outras estruturas.

Esses números representam fontes e recortes diferentes e **não devem ser somados nem comparados como perda de registros**.

## Critérios de aceite técnico

1. Inicialização Firestore-only deve carregar as caixas existentes no snapshot autoritativo aprovado, sem sementes automáticas ou leitura obrigatória do Redis. Um estado vazio somente é aceitável se a fonte autoritativa efetivamente não contiver caixas, não como estratégia padrão de migração.
2. Importação e inclusão de novas caixas devem funcionar no Firestore sem reconstruir automaticamente todo o catálogo histórico legado. O conjunto de caixas atuais deve ser preservado e sua origem documentada.
3. Confirmações, lançamentos, métricas, operadores e históricos não podem ser apagados, reinicializados ou alterados para contornar a ausência de caixas antigas.
4. Fluxos que exigirem referência de caixa devem apresentar erro explícito e seguro, nunca criar dados fictícios nem excluir dados históricos.
5. Testes de integração e concorrência devem cobrir a base atual de caixas recuperada do Firestore, a inclusão posterior de caixas, ausência de overlays Redis e a preservação de registros operacionais existentes.
6. Auditoria e reconciliação dos dados **não descartáveis** continuam obrigatórias antes da transição real.

## Restrições operacionais

Executar mudanças somente na branch `validacao-firestore-only`. Não realizar merge para `main`, deploy, ativação de produção, exclusão de chaves Redis, limpeza de documentos Firestore ou operações sobre dados reais. Preservar os gates `FIRESTORE_ONLY_NOT_READY` e `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY`. SharePoint está fora de escopo.

## Próximas verificações

- Inventariar persistência e leitura de lançamentos, tempos, estados, confirmações e históricos, identificando as fontes reais sem expor dados sensíveis.
- Identificar fluxos de caixas que ainda acionam Redis no modo Firestore-only, removendo dependências apenas na branch de validação.
- Executar testes automatizados para o snapshot de caixas existentes, ausência de overlays legados e recuperação de falhas.
- Verificar diretamente no Firestore a cobertura dos dados obrigatórios; não depender de importação ou reconciliação contra Redis/Upstash.
