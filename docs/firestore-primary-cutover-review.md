# Revisão de cutover e rollback — CD Produtividade

Estado: **bloqueado**, sem janela ou responsável nominal definidos. Este documento prepara a revisão; não autoriza escrita, publicação, deploy nem cutover. Destino confirmado por leitura: `cd-produtividade` / `(default)`, Firestore Standard, `nam5`. A fonte Redis com eviction, seus diários, recibos e pendências devem permanecer preservados.

Versão de trabalho: HEAD `c77a441d1c1309bb8dc3697f8b6cd0caffc60f6b` com alterações locais e arquivos não rastreados; não é uma versão implantável identificada. Antes da aprovação é obrigatório produzir um commit revisado, digest do build e relação exata de regras/índices e configuração. A publicação aprovada deve incluir a meta visual de 225 pedidos, sem mudar a classificação.

O backup e a restauração sintéticos passaram em emulador; **não existe aqui evidência de backup de produção íntegro e restaurável nem rollback real homologado**. Para liberar, registrar backup independente da origem e do destino, identificadores, revisões e digest; restaurar em ambiente isolado; comparar entidades, pendências, recibos e amostras detalhadas; e simular o delta posterior e rollback sem sobrescrever registros novos. Designar responsáveis nominais e janela máxima só após medir a execução.

## Pré-requisitos e responsáveis

| Responsável a designar | Verificação objetiva antes da pausa |
|---|---|
| Responsável pelos dados | Autenticar e decifrar o arquivo operacional em ambiente isolado; reconciliar usuários, credenciais, permissões, lançamentos, produtividade, pausas, pendências e ACKs. Confirmar fontes e ausência de perdas não autorizadas. |
| Responsável por infraestrutura | Criar backup consistente independente da fonte e do destino, registrar revisões/ponto de corte e provar restauração isolada. Confirmar exclusividade de escritores e proteção contra eviction durante a captura, sem apagar dados. |
| Responsável pela aplicação | Homologar login, picking, bipagem, ranking, pausas, workers, outbox e reinicialização no servidor real sem Redis; revisar e testar regras e índices. |
| Responsável por cotas | Medir leituras, gravações, exclusões, armazenamento e transferência no painel do provedor. Reservar orçamento para aplicação, migração, retries e outros clientes; não assumir consumo zero. |
| Proprietário | Confirmar impacto operacional, nomear responsáveis, aprovar janela de pausa e, após revisão dos resultados, autorizar explicitamente o conjunto exato de alterações. |

O plano automático ainda está incompleto: recibos de releitura entre janelas não demonstram que outro escritor não alterou o destino depois. O finalizador bloqueia publicação de autoridade nessa situação. A fila SharePoint e os ACKs também bloqueiam o finalizador enquanto não houver migração e reconciliação comprovadas. A validade de base vazia ou reduzida não dispensa preservar caixas pendentes, usuários ou dados operacionais.

## Conciliação sem sobrescrita

1. Registrar snapshot consistente e revisões de origem e destino, incluindo journaling, recibos, pendências e ACKs. Não tratar ausência causada por eviction como exclusão comprovada.
2. Planejar dados essenciais com IDs e hashes determinísticos. Aplicar somente create-only ou transações com pré-condição de versão; se um ID existir com conteúdo divergente, parar e reconciliar. Um backup antigo nunca substitui silenciosamente uma gravação nova.
3. Com os escritores pausados e a pausa comprovada, capturar o delta desde o snapshot; reconciliar por ID, sequência e recibo, incluindo tombstones comprovados e eventos/ACKs SharePoint. Validar contagens, conteúdo, identidades e ausência de duplicatas. Se a fonte mudar durante a captura, parar e repetir a verificação.
4. Medir consumo e margem antes de cada janela. Verificar integralmente o destino, com prova de que não mudou entre partes verificadas; somente então apresentar o plano e evidências para autorização final.

## Pausa, sucesso e rollback

Na janela aprovada, o responsável operacional confirma pausa de todos os escritores, workers e integrações; o responsável técnico confirma o projeto, banco, identidade, índices, backup e delta. Após aprovação separada: aplicar o plano, alterar configuração, iniciar uma única autoridade, executar smoke tests de login, permissões, captura, consultas, ranking e persistência após reinício, e monitorar erros, fila e quota. A duração permanece **não estimada** até medir tamanho do delta, consumo real, velocidades de leitura/escrita e tempo de recuperação. Definir o horário e duração máxima com o proprietário antes da execução.

Em caso de falha após novas escritas no Firestore, parar novos escritores, preservar um snapshot e capturar o delta completo posterior ao corte, reconciliá-lo com a fonte antiga sem sobrescrever alterações concorrentes e validar a restauração antes de reativar uma única autoridade. Se o delta ou seu replay não puder ser comprovado, manter a pausa e não reativar o Redis antigo como se fosse atual. Este rollback ainda não foi homologado.

## Comandos de leitura já preparados

Com a sessão Firebase CLI autorizada e Node local no PATH, estes comandos consultam somente `cd-produtividade/(default)` e imprimem resultados agregados, sem payloads:

```powershell
node scripts/cd-migration-cli-readonly.cjs
node scripts/cd-migration-cli-readonly.cjs --essential-counts
node scripts/cd-migration-cli-readonly.cjs --canonical-counts
node scripts/cd-migration-cli-readonly.cjs --verify-compact
node scripts/cd-migration-cli-readonly.cjs --verify-archive
```

`--verify-compact` lê manifesto e partes para memória; confere checksums, registros e contagens, mas não prova a raiz sem a contagem original de recibos do overlay. `--verify-archive` confere checksums das partes cifradas, não seu conteúdo. O operador pode executar `scripts/cd-migration-audit-operador.ps1` para informar a senha oculta localmente; a auditoria decifra em memória e imprime apenas contagens e status. Nenhum desses comandos garante integridade do estado corrente da origem ou consome zero quota.

A franquia documentada é 50.000 leituras e 20.000 gravações por dia, com reinício no horário do Pacífico; há limites de armazenamento e transferência e custos de leitura de índices. Backup/restore gerenciados exigem faturamento, que não está autorizado. Consulte o painel e as [cotas oficiais](https://firebase.google.com/docs/firestore/quotas) antes de qualquer janela.
