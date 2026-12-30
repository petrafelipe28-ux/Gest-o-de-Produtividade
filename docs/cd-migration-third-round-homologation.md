# Terceira rodada - homologacao de resiliencia

## Estado nesta execucao

- Producao: bloqueada.
- Redis de producao: nao consultado.
- Firestore de producao: nao consultado.
- SharePoint real: nao consultado.
- Regras e indices remotos: nao publicados.
- Cutover: nao executado.
- Dados: nao excluidos.

## Mudancas preparadas

- O teste de processos independentes passou de uma unica tarefa para oito tarefas concorrentes, quatro processos A terminados por SIGKILL e processos B recuperando as leases expiradas.
- O fixture ganhou uma tentativa de ACK obsoleto para provar que um processo que nao possui mais a lease nao pode concluir a tarefa.
- O relatorio RDB isolado ganhou inventario por ID e CSV por estrutura/ID, sem imprimir payloads.
- O teste contratual SharePoint ganhou uma matriz para autenticacao, credencial expirada, timeout, 429, 5xx, resposta ambigua e rejeicao explicita.

## Gate atual

| Gate | Status |
|---|---|
| Suíte Node completa | NÃO EXECUTADO - Node não está no PATH desta sessão |
| Workers | NÃO EXECUTADO - Node não está no PATH desta sessão |
| Outbox | NÃO EXECUTADO - Node não está no PATH desta sessão |
| Backup | NÃO EXECUTADO - Node não está no PATH desta sessão |
| Regras | NÃO EXECUTADO - Node não está no PATH desta sessão |
| Processos independentes persistentes | NÃO EXECUTADO - emulador não iniciado nesta sessão |
| SharePoint homologado | PENDENTE - falta ambiente autorizado e credenciais |
| Reconciliacao historica | PENDENTE - nenhuma copia RDB isolada montada nesta sessao |
| Integridade da migracao | PENDENTE - captura origem/destino nao disponivel |
| Lint | NÃO EXECUTADO - Node não está no PATH desta sessão |
| Build | NÃO EXECUTADO - Node não está no PATH desta sessão |

## Limites conhecidos

- O controle de ACK existente protege conclusoes por owner e fencing token; ele nao declara exactly-once para APIs externas sem idempotencia nativa.
- SharePoint exige validar 429/5xx/timeout/ACK ambíguo com resposta persistida e reinicio. A implementacao atual mantem a outbox, mas autenticacao e renovacao reais continuam pendentes.
- Os testes sintéticos não substituem um emulador persistente com processos OS independentes.
- Nenhum relatório historico por ID pode ser declarado sem a copia RDB isolada.
