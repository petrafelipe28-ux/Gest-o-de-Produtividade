# Relatório CI de migração — 14/12/2026

## Evidências

- [Testes offline](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49340810880): concluídos com sucesso. Sintaxe dos três scripts, identidade sintética, auditoria sintética, plano offline e bloqueio de captura sem pausa.
- [Teste isolado Firebase](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49341146394): self-test aprovado; etapa de conexão bloqueada pelo controle de credenciais ausentes. Log confirma zero solicitações ao banco nessa execução. Não houve autenticação real, leitura ou gravação Firestore, consulta de dados Redis ou deploy Render pelo workflow.

## Desbloqueio

Com autorização para uso do runner GitHub, cadastrar os três secrets exclusivos de migração CD_MIGRATION_FIREBASE_API_KEY, CD_MIGRATION_FIREBASE_EMAIL e CD_MIGRATION_FIREBASE_PASSWORD no repositório privado. Nunca enviar valores no chat, código ou logs. Não reutilizar credenciais do banco antigo. Após cadastrar, reexecutar a etapa falha; se os secrets não forem disponibilizados à reexecução, iniciar uma nova execução com commit restrito ao workflow. O probe tenta um login, um GET autenticado e um GET anônimo, sem gravações e sem Redis. Remover secrets após o teste, quando não forem necessários.

## Limites

Os testes sintéticos não certificam conexão real, integridade dos dados ou prontidão de produção. Importador, conciliação, recuperação de lacunas e handoff ainda não implementados integralmente. Não mesclar ou implantar a PR como migração concluída. Manter as credenciais de produção e os diários intactos.

## Atualização — segunda tentativa, 14/12/2026

[Execução real, tentativa 2](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49341146394/attempts/2), job 151839637844: concluída com sucesso. Logs às 17:00:11 UTC confirmam project=cd-produtividade, database=(default), uidVerified=true, authorizedReadStatus=404, anonymousDenied=true, writes=0, authorizedGetAttempts=1.

Login técnico aceito; UID e claims corresponderam ao projeto. GET autenticado ao documento config/caixas_base_revision retornou 404: documento não encontrado, sem provar que todo o banco está vazio. Tentativa anônima negada (401 ou 403 conforme probe; código específico não registrado). Uma tentativa de GET autenticado e uma anônima, zero gravações e zero comandos Redis pelo script. Cobrança efetiva de leituras não consultada. Nenhuma senha/token exibida.

Bloqueio anterior por ausência de secrets superado. Não houve teste real de gravação, renovação de token, outra identidade autenticada ou integridade dos dados. Configuração e deploy de produção não alterados. Captura real, conciliação, importador e handoff pendentes. Não ativar banco principal nem mesclar PR como solução concluída.
