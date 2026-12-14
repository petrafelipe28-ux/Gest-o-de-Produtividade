# Relatório CI de migração — 14/12/2026

## Evidências

- [Testes offline](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49340810880): concluídos com sucesso. Sintaxe dos três scripts, identidade sintética, auditoria sintética, plano offline e bloqueio de captura sem pausa.
- [Teste isolado Firebase](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49341146394): self-test aprovado; etapa de conexão bloqueada pelo controle de credenciais ausentes. Log confirma zero solicitações ao banco nessa execução. Não houve autenticação real, leitura ou gravação Firestore, consulta de dados Redis ou deploy Render pelo workflow.

## Desbloqueio

Com autorização para uso do runner GitHub, cadastrar os três secrets exclusivos de migração CD_MIGRATION_FIREBASE_API_KEY, CD_MIGRATION_FIREBASE_EMAIL e CD_MIGRATION_FIREBASE_PASSWORD no repositório privado. Nunca enviar valores no chat, código ou logs. Não reutilizar credenciais do banco antigo. Após cadastrar, reexecutar a etapa falha; se os secrets não forem disponibilizados à reexecução, iniciar uma nova execução com commit restrito ao workflow. O probe tenta um login, um GET autenticado e um GET anônimo, sem gravações e sem Redis. Remover secrets após o teste, quando não forem necessários.

## Limites

Os testes sintéticos não certificam conexão real, integridade dos dados ou prontidão de produção. Importador, conciliação, recuperação de lacunas e handoff ainda não implementados integralmente. Não mesclar ou implantar a PR como migração concluída. Manter as credenciais de produção e os diários intactos.