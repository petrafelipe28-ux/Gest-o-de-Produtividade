# Gestão GB — recuperação de 11/12/2026

## Entregue nesta intervenção
- Partições ativas de lançamentos, zeragens e controles essenciais sem TTL. Gerações substituídas continuam com retenção curta; o manifesto mantém publicação CAS.
- Recuperação exata de partição perdida usando snapshot legado, diário ou combinação: contagem e SHA-256 do manifesto devem coincidir. Não se publica histórico parcial. Registro dos meses ausentes sem conteúdo pessoal.
- Nova tentativa de recuperação Redis independente da disponibilidade do Firestore.
- Espelhamento do diário pausado até 12/12/2026 06:00 BRT (09:00 UTC); máximo um comprovante por ciclo de dois minutos e orçamento estimado de 5.000 operações/dia, contabilizado atomicamente no Redis no fuso America/Los_Angeles, incluindo margem de repetição de transação. ACK somente após confirmação Firebase; não descartar pendências.

## Especificações obrigatórias para conclusão da migração
1. Redis operacional durável, sem expiração ou eviction para dados essenciais; monitorar capacidade e persistência do provedor. Backup externo criptografado versionado, teste de restauração periódico, retenção 30 dias ou conforme política.
2. Centralizar TODOS os acessos Firestore (incluindo consultas exatas, startup, leituras implícitas de transações, regras e SDK). Reservar atomicamente orçamento antes da chamada, considerar limites reais do projeto e métricas oficiais, separar leitura/gravação/exclusão; negar por padrão quando contador indisponível. Alertas em 50/70/85%; margem para outros consumidores e bloquear varreduras automáticas. O orçamento atual abrange apenas espelhamento; não garante cota de todo o projeto.
3. Recuperação remota paginada com checkpoint durável e orçamento próprio; nenhuma consulta de coleção completa por rotina. Manter dados e metadados até validação; investigar os seis itens ausentes no diário legado de caixas.
4. Lotes pequenos com IDs originais, idempotência, confirmação por digest, backoff e quarentena auditável; não dividir comprovantes de forma a romper atomicidade. Medir e tratar comprovantes maiores que orçamento; manter fila durável.
5. Testes: reinício sem Firebase, perda de partição, digest divergente, duplicidade, cota esgotada, falha no ACK, concorrência, recuperação completa e equivalência de ranking, bipagens, SharePoint. Proibir publicação com testes falhando.
6. Critério de liberação: /api/ready HTTP 200 e logs de recuperação integral; verificar autenticação e lançamento controlado sem fabricar dados. HTTP /api/health 200 isoladamente não comprova operação.

## Limitações
A restauração exata depende de uma fonte íntegra; PERSIST não ressuscita chaves expiradas. Não presumir que os seis itens foram recuperados ou que o histórico está completo. Não modificar regras de segurança ou limpar Redis. Se não houver cópia validada, recuperar a partir de backup externo ou Firestore após renovação de cota. O deploy manual deve ser verificado no Render.
