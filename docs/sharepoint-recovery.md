# Recuperação da sincronização SharePoint

## Motivo
O envio de pedidos da fila Redis exige SHAREPOINT_UPSERT_READY=true. Não confundir teste HTTP com gravação confirmada. Em 04/12/2026 foi introduzida a fila durável e a trava para evitar duplicação do histórico. Pedidos provisórios são excluídos da sincronização até conferência.

## Contrato obrigatório antes de liberar
1. Conferir lista real no SharePoint, campo Pedido (texto, único), duplicatas preexistentes e permissões da conexão do Power Automate.
2. Gatilho HTTP: aceitar pedido, caixa, colaborador, itens, data, hora, timestamp, supervisor, observacao, tipo_evento, operacao e chave_evento. TESTE não grava na lista. Não expor URL assinada do gatilho.
3. UPSERT: localizar pelo Pedido; criar somente se não existir; atualizar se já existir. Garantir unicidade também com concorrência e retentativas. Divergências exigem reconciliação, não criação de outra linha. DELETE: aplicar somente conforme a política de exclusão já autorizada, tratando ausência como operação idempotente.
4. Somente depois da gravação confirmada responder HTTP 200 com JSON contendo ok:true, pedido, operacao e chave_evento idênticos ao evento recebido. HTTP 202, resposta sem corpo ou chaves divergentes não removem o evento da fila.
5. Validar em lista de teste ou com caso controlado autorizado: novo pedido, atualização do mesmo pedido, repetição da mesma chave, falha de gravação, exclusão conforme política. Conferir a lista após cada teste. Não liberar histórico com fluxo create-only.
6. Após validação, definir SHAREPOINT_UPSERT_READY=true no Render preservando as demais variáveis. Não limpar os hashes Redis de pendências e confirmações. Monitorar redução da fila, erros de resposta e duplicatas.
7. Se houver falhas, desabilitar a liberação e investigar, sem descartar pendências.

## Ritmo
O worker atual tenta até quatro eventos a cada 30 segundos; a fila histórica pode exigir várias horas mesmo com o destino saudável. O cursor avança entre ciclos, com leitura atualizada do registro antes de enviar. Uma rejeição explicitamente identificada como exclusiva de um pedido (HTTP 400/409/422, ok:false, escopo:pedido e identidade exata) preserva esse evento e permite continuar os demais, com retentativa de 1 a 60 minutos. Respostas incertas, falhas de rede, autenticação ou limitação pausam os envios por cinco minutos. Nenhuma falha apaga eventos. O estado de espera é em memória; reinícios não perdem a fila Redis.

## Limites
Não há acesso ao fluxo Microsoft nem à lista real neste repositório. Este procedimento não comprova que o destino já implementa UPSERT. Não alterar data, materiais ou registros de produção para contornar a fila.

A auditoria do histórico informa separadamente registros provisórios, inválidos e pedidos ambíguos excluídos na conferência, sem somá-los à fila. Os contadores representam a última reconciliação e não uma consulta à lista Microsoft.
