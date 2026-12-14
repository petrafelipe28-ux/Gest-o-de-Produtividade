# Arquitetura híbrida — relatório técnico de implementação

Este documento contém somente decisões de código e resultados sintéticos locais. Dados operacionais reais, contagens de produção, códigos de caixas e identificação de infraestrutura não são publicados aqui. O diagnóstico operacional é entregue privadamente ao solicitante.

## Implementação

- RAM: índices existentes reaproveitados; cache derivado com TTL/LRU, no máximo 256 chaves e 8 MiB estimados. O conjunto canônico não é descartado para reduzir memória.
- ResourceBudgetManager: identificação do limite por cgroup/Node/configuração, RSS/pico/heap/memória externa; redução de caches a 70% e bloqueio de trabalhos pesados a 80%.
- Redis: reservas preventivas persistentes por dia/mês, prioridade crítica, leases amortizados, instrumentação ioredis/pipelines, INFO limitado para memória/evictions. Consumo estimado não é apresentado como fatura do provedor. Referência padrão pública: 500 mil comandos/mês, com reserva crítica configurável.
- Redis principal: inclusões aditivas, metadados e recibo idempotente são confirmados por um único HSET. Comparação de revisões impede sobreposição concorrente. O diário anterior e as revisões oficiais não são modificados para certificar dados pendentes.
- Importações: navegador envia 500 linhas por solicitação; uma falha não desfaz lotes confirmados nem transforma ausência de resposta em sucesso. Divergências com registros existentes são recusadas para conciliação.
- Contingência: confirmação usa seu diário já durável e evita republicar snapshots integrais por lote. Corrigido truncamento histórico em mil intervalos.
- Firestore: fronteira única do SDK, reservas antes de consultas/gravações, limites preventivos, backoff e circuit breaker. Suspenso enquanto REDIS_PRIMARY_TEMPORARY=true; consultas integrais automáticas são recusadas sem devolver históricos parciais.
- O espelhamento de lançamentos existente depende de autorização explícita adicional. Novas caixas Redis conservam recibos pendentes; a reconciliação delas com Firestore é uma etapa futura autorizada, não uma migração já homologada. Uma troca simples para Firestore é bloqueada se houver novo diário aditivo.
- Excel: worker limitado, margem prévia de memória, seis abas preservadas e Base Geral operacional incluída. Histórico incompleto não é exportado como completo.
- Administração existente: Central de Recursos com controle de perfil, métricas em RAM e polling limitado. Não inicia consultas de coleções ou sincronizações.

Layout operacional, credenciais, permissões, cálculos e integrações existentes foram preservados. Nenhuma alteração em produção, regra, faturamento ou plano foi realizada para implementar esta branch.

## Evidências locais

- 301 testes Node aprovados com configuração de produção e dependências externas simuladas quando indicado.
- 12 testes Lua aprovados: scripts reais executados em Lua local com adaptadores Redis determinísticos.
- TypeScript e build com NODE_ENV=production aprovados.
- Comando npm start testado com parâmetros sintéticos e Redis indisponível: encerra antes de abrir a operação, como esperado.
- ioredis real sobre transporte RESP local: handshake e pipeline mantêm ordem e reserva amortizada.
- Integração isolada com 30 mil caixas, cinco operadores, busca indexada, importação, resposta perdida, repetição, reinício, indisponibilidade e Excel em paralelo.
- Exportação isolada com 50 mil caixas, seis abas e heartbeat do processo principal ativo.
- Não foram executados emulador oficial Firebase, carga no Render real ou um novo ciclo real de renovação do token técnico nesta etapa.

Microbenchmark reproduzível: 30 mil caixas fictícias, cinco operadores simulados, cinco mil consultas. Foram executadas as rotas reais, com rede substituída por contadores. As validações normais de sessão não integram este microbenchmark.

| Métrica | Antes | Depois |
|---|---:|---:|
| Leituras Redis de páginas | 600 | 0 |
| Gravações Redis de páginas | 600 | 0 |
| Chamadas Firestore | 0 | 0 |
| Chaves de cache retidas | 600 | 256 |
| Heap final | 28.227.312 bytes | 28.107.864 bytes |
| RSS final | 100.954.112 bytes | 107.470.848 bytes |
| Pico RSS | 100.954.112 bytes | 110.129.152 bytes |
| Tempo local sem rede | 59 ms | 283 ms |

A redução demonstrada é de consultas externas e limite do cache. Não foi comprovada redução de RSS ou CPU; LRU e medição introduzem trabalho local. Nenhum desses números é apresentado como medição de produção ou promessa de latência.

Resultados sintéticos: `docs/evidencias-hibrida-2026-12-14.json`. Repetição: `node scripts/benchmark-hybrid-resources.mjs` em checkout com histórico completo. Opcionalmente, HYBRID_BASELINE_SERVER aponta para o arquivo original da referência usada pelo script.

## Configuração e validação de publicação

1. Manter Redis principal, uma instância, credenciais e integrações existentes. Não ativar sincronização ou faturamento.
2. Antes da primeira implantação desta instrumentação, registrar a referência mensal/diária atual do provedor nas variáveis documentadas em `.env.example`. Sem essa referência, o saldo anterior é desconhecido. Não recalibrar uma referência sobre o mesmo ledger sem conciliação: haveria contagem duplicada.
3. Confirmar o commit final, finalizar lotes, interromper novas bipagens e conferir fila de integração nas ferramentas existentes. A publicação depende de autorização separada.
4. Depois do deploy, validar readiness, login, busca, lote legítimo, reenvio, ranking, Excel, integração externa, consumo e reinício controlado. Não gerar registros fictícios em produção.
5. Guardar um deploy autenticado e compatível com o novo diário como referência de retorno.

## Riscos e rollback

As estimativas do controlador não substituem a fatura nem incluem automaticamente outros consumidores. Quotas do projeto, armazenamento e medições do provedor precisam de validação externa. O padrão público Firestore Standard não certifica a franquia de projetos gerenciados pelo AI Studio. O Redis permanece suspensivo do Firestore até autorização.

Há proteção por revisão e reserva compartilhada, mas a operação homologada continua sendo uma única instância. A margem de memória de exportação não garante ausência absoluta de OOM: SDKs, buffers nativos e histórico canônico também ocupam RAM.

Antes de novas escritas no diário, o deploy anterior é referência de retorno. Depois da primeira inclusão no formato novo, a versão anterior não sabe exibir essas caixas; um rollback deve preservar o novo leitor/diário ou usar uma correção compatível. Não limpar Redis, não restaurar backup antigo sobre registros novos e não reabrir regras públicas.

**Situação: implementado, aguardando validação controlada em produção.** Retorno ao Firestore e recuperação integral não foram apresentados como comprovados. Nenhuma franquia finita permite operação ilimitada; sem persistência confirmada, o sistema deve recusar a confirmação.

Referências oficiais: https://upstash.com/docs/redis/overall/billing e https://firebase.google.com/docs/firestore/quotas.

Revisão final adicional: recuperação e complemento durável têm prioridade crítica, mesmo se o teto diário discricionário já foi consumido. Recusa de orçamento não essencial não abre o circuit breaker de conectividade para gravações essenciais. Duas regressões adicionais cobrem esses cenários.
