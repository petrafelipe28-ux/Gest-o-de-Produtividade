# Conciliação automática de picking — proposta para revisão

Base: PR #24 (518 pedidos e 4.356 itens declarados de 09/12). Não publicar sem autorização. Não há acesso a export operacional ou ao Power Automate nesta revisão.

## Diagnóstico
- O importador consultava apenas o índice permissivo de memória, exigia pedido informado e não renovava a Base Geral antes da importação.
- Não existia rotina contínua de complemento de provisórios. Uma importação posterior da Base Geral não reavaliava automaticamente os lançamentos.
- Vários caminhos de leitura e importação da Base Geral usavam quantidade 1 como fallback; material inválido podia ser interpretado como real.
- Ranking e resumo usavam regras de quantidade diferentes fora de 09/12. O saldo declarado de datas anteriores não é material individual comprovado.
- SharePoint exclui pedidos provisórios e requer validação externa UPSERT; a fila não pode ser liberada sem validar o destino.

## Implementação
1. Índice exato de caixa/pedido para picking, independente do leitor de bipes. Rejeita colisões, inconsistências e quantidades não inteiras/positivas. Pedido ausente pode ser identificado pela caixa; a origem é a Base Geral operacional, após renovação. Sem busca remota ilimitada; se a cópia não contém o pedido, continua pendente até atualização.
2. Conciliação automática no servidor: início após 90 s, ciclos de 30 s, até quatro registros e 128 verificações locais por ciclo. Se houver gravação operacional em andamento ou aguardando, o ciclo automático cede prioridade. Usa o mesmo diário durável e a mesma serialização das gravações normais. Preserva ID, caixa, colaborador, data, autoria e horários; não cria eventos de bipagem. Grava primeiro no diário, depois atualiza memória, cache, SSE e fila SharePoint. Falhas mantêm registros; próximos ciclos isolam lotes e avançam o cursor. Receipts antigos incompatíveis ou registros fora do diário exigem revisão específica; não forçar.
3. Quantidades inválidas deixam de ser convertidas em 1 na importação e leitura pontual da base. Excel precisa ter coluna de materiais reconhecível. Linhas inválidas são identificadas; requisição direta com materiais inválidos é rejeitada.
4. Resumo e ranking compartilham a regra de materiais confirmados em todas as datas. Fórmula de desempenho, pesos e layout principal preservados. Saldo histórico de 09/12 continua separado e identificado como informado, evitando sumir com a produção declarada; não representa confirmação por caixa. Novas datas usam dados individuais, sem adicionar constantes ao código.
5. Diagnóstico somente leitura na tela de importação: pendentes, conciliáveis, sem base, divergentes e inválidos. Total individual confirmado e saldo histórico aparecem de forma discreta nos indicadores/ranking. O worker de SharePoint não enfileira UPSERT sem materiais válidos, e a trava de liberação segue ativa.
6. Se o diário retorna resultado incerto, a recuperação somente leitura aceita o registro real quando há trilha auditada e todos os campos esperados conferem. Os demais continuam pendentes. Consultas de aliases agrupadas via HMGET reduzem chamadas Redis. A revisão real do Excel é necessária para confirmar os 4.356 itens e detectar quantidades antigas que já foram gravadas como 1.
7. Envio SharePoint: antes de despachar, a fila é comparada com o histórico canônico. UPSERT ausente, provisório, ambíguo ou desatualizado fica retido; não é enviado nem excluído. DELETE explícito fica retido enquanto existe pedido no histórico. A reconciliação normal substitui eventos com dados corrigidos. Contador de retenções representa eventos examinados desde o início do processo, não uma consulta integral da lista externa.
8. Diagnóstico adicional: compara quantidades de registros administrativos já confirmados de hoje com a base atual; diferenças são sinalizadas, não sobrescritas automaticamente, porque a base pode ter mudado após o lançamento.
9. Filtros de datas do ranking passam a usar o calendário de São Paulo, inclusive para navegador em outro fuso e datas personalizadas. Consulta periódica recupera SSE perdido e virada do dia.

## Verificação antes de publicar
- Testar em cópia com export do histórico e Base Geral reais, comparar os oito operadores do dia 09/12, checar duplicidades e divergências.
- Validar testes focados, TypeScript e build. Suíte integral tinha 25 falhas reproduzidas na base; não prometer 100%.
- Validar Power Automate em ambiente controlado (create/update idempotente e ACK após gravação); só então liberar fila.
- Publicar após autorização, monitorar logs [Picking], conferir resumo/ranking/corrida e cache após SSE, acompanhar pendências e confirmações SharePoint. Sem limpeza de Redis nem alteração de credenciais.

## Limites
Não se recupera material que não existe em fonte autorizada. Não se comprova a lista Microsoft a partir de testes simulados. A rotina não transforma totais agregados em números de materiais por caixa. Sem acesso real, não afirmar que todos os itens foram recuperados.

## Auditoria operacional antes da autorização
Execute `node scripts/diagnosticar-picking-base.mjs backup.json 2026-12-09` com backup JSON contendo `lancamentos` e `caixas_base`. Somente leitura, sem DB, rede ou credenciais; mostra itens realmente registrados, materiais recuperáveis da base, faltantes, divergências e possíveis diferenças de registros já confirmados por colaborador. Candidato não significa confirmação no diário. O backup precisa ser atual; não substitui validar o Power Automate. 

Resumo e ranking também compartilham a identidade normalizada do pedido, ignorando campo vazio, mantendo a identificação provisória por caixa. O contador de lançamentos preserva a semântica de quantidade de registros. O trabalho automático cede prioridade a gravações já aguardando e usa microlotes; latência de rede de um lote iniciado ainda pode afetar gravações simultâneas. Validar tempos em produção após aprovação.
