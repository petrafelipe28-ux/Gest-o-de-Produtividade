# Migração CD Produtividade — pré-flight, não autorizado para produção

Destino: cd-produtividade, Firestore (default), nam5, Spark. Origem: Redis atual e, para lacunas comprovadas, Firestore anterior. Render permanece com configuração atual. Não alterar REDIS_PRIMARY_TEMPORARY, não remover diários, não fazer deploy, não habilitar espelhamento.

## Captura

`node scripts/cd-migration-capture.mjs` imprime plano sem rede. O modo --capture requer pausa operacional real (inclusive workers e integrações que escrevem), autorização separada, URL REST e token somente leitura fornecidos localmente, senha de arquivo exclusiva >=24 caracteres. Variáveis CD_MIGRATION_PAUSED=yes, CD_MIGRATION_REST_URL, CD_MIGRATION_READ_ONLY_TOKEN, CD_MIGRATION_ARCHIVE_PASSWORD. Não guardar segredos em Git, chat ou logs. Executar fora do Render, em máquina confiável, com espaço e RAM suficientes. Arquivo criptografado em diretório temporário: transferir para armazenamento seguro antes de reinício/limpeza. Não enviar o arquivo ao GitHub. Limite inicial 250 requisições explícitas, sem retry automático; contagem não equivale necessariamente à fatura. Se o limite impedir captura, revisar plano antes de nova tentativa. Captura é bruta, não completa nem reconciliada, não contém inventário universal, não modifica TTL, não lê/grava Firestore.

## Bloqueios obrigatórios

- Validar tipos reais das chaves (inclusive intervalos excluídos/importação pendente); o script inicial aborta se uma chave esperada como string for hash. Adaptar após auditoria, nunca ignorar.
- Comparar base durável, legado, alterações confirmadas (incluindo exclusões), complemento Redis principal (revisão da origem, contagem, recibos), e pendências sem promovê-las automaticamente. Preservar IDs, datas, quantidade, recibos.
- Verificar manifesto de lançamentos e lacunas, diário de contingência (correções, remoções, aliases e recibos), marcador dirty, reinícios e exclusões. Não confundir cache faltante com coleção vazia. Recuperar somente meses/dados faltantes do Firebase antigo ou backup confiável, sob orçamento separado.
- Inventariar produtos, estados de atividade, configurações, contas e outros dados que possam existir somente no Firestore antigo. Não pressupor que Redis contém tudo.
- Inventariar fila SharePoint, idempotência e ACKs; preservar no Redis até estratégia validada. Não reenviar histórico automaticamente. Sessões e credenciais não devem ser exportadas indiscriminadamente.
- Captura com HSCAN e contagem não prova consistência global: pausa de todos escritores e revisão antes/depois são necessárias; implementar verificações adicionais antes de importar.
- Manter a configuração de destino isolada da configuração de produção; credenciais do usuário técnico só no ambiente privado. Validar UID, projeto e banco com SDK. Regras publicadas pelo operador permitem acesso SDK exclusivamente ao UID técnico; testar acesso autorizado e negação anônima e de outro UID. IAM separado.
- Implementar plano normalizado offline com IDs estáveis, conflitos explícitos, hashes por coleção, limite por documento, checkpoints, orçamento global diário, lotes de no máximo 250 gravações e reserva operacional. Não consultar existência de cada ID no destino; usar destino vazio comprovado e plano imutável; reenvios também consomem gravações. Começar com 10.000 gravações/dia como teto de migração, ajustável para baixo conforme consumo. Validar amostra/manifesto e contagens com orçamento; não alegar integridade completa só por amostragem.
- Corrigir inicialização atual: assertPrimaryModeCompatible bloqueia troca se diário adicional Redis existe. Nunca contornar removendo chave. Implementar handoff verificável, preservar diário e impedir fallback antigo de sobrescrever destino. Testar com fixtures e emulador; revisar todos caminhos de leitura/gravação, cliente direto, retomada, sessão, ranking, Excel, SharePoint e falhas de quota.
- Cutover somente após validação e autorização expressa; pausa final, conciliação delta, snapshot/rollback compatível, troca de configuração, readiness e monitoramento. Após novas escritas no destino, rollback requer preservar o delta novo; não restaurar cópia antiga por cima.

Estado: somente preparação de captura e checklist. Não há importador, handoff, teste de integração real ou migração executada. Não mesclar nem implantar como solução concluída.
