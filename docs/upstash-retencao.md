# Retenção do cache de lançamentos

- `upstash:lancamentos:month:<AAAA-MM>:<hash>`: 48 horas. A partição usa o mês textual da data armazenada, sem mudar os filtros ou horários apresentados.
- `upstash:lancamentos:months:v1`: manifesto pequeno e permanente; informa quais meses precisam ser recuperados. Não deve ser apagado para liberar espaço.
- `upstash:lancamentos`: cópia legada preservada por 48 horas após a primeira publicação bem-sucedida do manifesto. Depois deixa de ser gravada pela aplicação.
- Versões substituídas de uma partição recebem 60 segundos para permitir leituras em andamento, evitando acumular uma cópia mensal a cada confirmação.
- Partições inalteradas não renovam o TTL a cada salvamento. Registros legados sem data ficam em uma partição permanente, pois não é seguro recuperá-los por mês.
- `metricas:reinicios`: cópia derivada com 48 horas, incluindo a chave antiga sem prazo. Pode ser reconstruída de `upstash:reinicios_produtividade`; se ambas expirarem, recupera todas as zeragens do Firebase em páginas de 500.
- `upstash:reinicios_produtividade`: 48 horas, incluindo a chave legada sem prazo. Os registros canônicos de zeragem continuam no Firestore. Controles de exclusão/zeragem (`upstash:metricas_controle`), base principal e cadastros permanecem sem expiração. Os índices individuais de caixas mantêm os dois dias existentes.

## Recuperação e consumo

O servidor ainda mantém o histórico carregado na memória para os cálculos existentes. A expiração no Redis não remove registros da memória nem do Firestore. No carregamento, somente meses ausentes são recuperados da coleção `lancamentos`, em páginas de 500 documentos, e republicados no cache após a sincronização bem-sucedida. Não há leitura de `caixas_base` nesse recuperador.

Isso reduz a retenção no Redis, mas pode aumentar leituras de lançamentos no Firebase após 48 horas ou um reinício. Se não houver manifesto nem cópia legada, a recuperação inicial precisa paginar todo o histórico de lançamentos; não aplica o antigo limite de 2.000. A sincronização rotineira dos registros recentes continua existente.

Falhas de recuperação mensal não disparam outra varredura completa na mesma inicialização. Cadastros continuam sendo carregados; confirmação, listagem de lançamentos e relatórios dependentes ficam bloqueados em vez de publicar dados parciais. O status expõe `lancamentosCache.ready` e `recoveryFailed`. Após resolver cota/conexão, uma nova inicialização ou recarga explícita pode tentar novamente.

As partes são gravadas antes do manifesto. A publicação compara a versão carregada para recusar sobrescrita por uma instância desatualizada. Nessas recusas, a gravação canônica no Firebase permanece preservada e o cache precisa ser recarregado. Não se trata de uma transação distribuída entre Firebase e Redis.

## Validação

Testes locais com serviços simulados cobrem migração, prazos, mês ausente, paginação, erro de cota, concorrência, registros sem data e bloqueio de publicação parcial. Nenhuma varredura nem migração em produção é executada pelos testes. Os novos prazos passam a ser aplicados após o deploy e o carregamento bem-sucedido.

A expiração da chave de reinícios não remove as zeragens do Firestore. Se a recuperação falhar, as confirmações e relatórios dependentes ficam bloqueados para não ignorar os cortes existentes. O status expõe também `reiniciosCache.ready`.
