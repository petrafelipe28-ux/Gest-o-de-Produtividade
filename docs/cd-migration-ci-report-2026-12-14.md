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


## Validação adicional — gravação isolada e planejamento em lotes

- [Canário real](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49342453026), job 151841181036: aprovado. Log às 17:02:11 UTC confirma UID, criação única com precondition exists:false, leitura com conteúdo e updateTime conferidos, exclusão condicional pelo mesmo updateTime. Um documento sintético em _migration_checks; 1 tentativa de criação, 1 de leitura, 1 de exclusão, 0 comandos Redis. Nenhum dado operacional e nenhuma alteração Render. Cobrança efetiva não consultada.
- [Planejamento offline](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49342556208), job 151841547491: aprovado. 10.002 documentos fictícios, 41 lotes, 10.043 gravações planejadas incluindo recibos, 2 janelas de orçamento, zero rede. IDs estáveis, duplicidades rejeitadas, ordem determinística, limite 250 gravações por lote incluindo recibo, limite planejado 10.000 por janela. O plano usa precondition exists:false e não envia requisições. Ainda requer executor, checkpoints duráveis e controle de orçamento real por dia do provedor, validação de tipos/esquema/índices e resolução de commit incerto por recibo. Não é um importador homologado.
- Próximo bloqueio: janela controlada com todos escritores pausados, autorização explícita de tratamento de dados operacionais no ambiente de execução e token Redis somente leitura. Não armazenar dados reais em Git ou logs; captura criptografada requer senha exclusiva e política de retenção aprovada. Não executar em produção ou fazer cutover sem conciliação e validação. Não assumir que o acervo do Redis é todo o histórico.


## Primeiro bloco preliminar — caixas recentes

[Execução 49346036054](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49346036054), job 151853993448: teste sintético da ordenação e duplicidade aprovado. Execução real bloqueada por authorization_required antes de qualquer chamada Firebase ou Redis: CD_MIGRATION_CAPTURE_AUTHORIZED não chegou com valor exato yes. Nenhum documento migrado nessa tentativa. Não alterar o secret de pausa durante a operação.

Novo script lê base durável e complemento aditivo com limites, confere contagens e revisões antes/depois, ordena pela data updatedAt (fallback data_captacao; não há campo de criação garantido) e planeja até 5.000 registros recentes em _migration_caixas_stage, com recibos create-only. Trata-se de cópia preliminar, sem conciliação de tombstones, histórico ou outras fontes. Não publica revisão canônica, não altera Render, não ativa Firestore principal. Não executa automaticamente blocos posteriores; precisa de continuidade e validação antes de promoção. Reexecução somente após confirmação de autorização e correção do secret.

### Segunda tentativa — primeiro bloco real aprovado

[Execução 49346036054, tentativa 2](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49346036054/attempts/2), job 151854884304: concluída com sucesso às 17:20:36 UTC. Log confirma 42.143 registros candidatos, 5.000 documentos de caixas na coleção preliminar _migration_caixas_stage, 0 registros sem data, intervalo de ordenação de 2026-12-03T16:21:33.467Z a 2026-12-14T16:09:04.983Z. 51 comandos Redis, 23 tentativas GET Firestore, 5.023 gravações confirmadas (5.000 caixas e 23 documentos de controle). Nenhum deploy ou ativação de produção. A cópia é preliminar; não comprova a completude histórica e não substitui conciliação, validação independente de conteúdo, importação definitiva e handoff. Não executar o mesmo lote novamente nem publicar revisão canônica parcial. O aviso sobre runtime Node 20 de actions v4 não impediu o sucesso; atualizar dependências de CI em alteração separada.

## Preparação da transição de autoridade

- [Verificação independente do primeiro bloco](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49347096398): 5.000 documentos por agregação, 23 recibos conferidos, 1 requisição de agregação, 0 gravações, 0 comandos Redis. Auditoria do conteúdo e conciliação continuam pendentes.
- Novo seletor de backend opt-in FIRESTORE_BACKEND_TARGET=cd-produtividade, restrito ao projeto, banco e UID esperados, sem reutilizar configuração de app antigo ou alterar emulador. [CI](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49347023579): testes unitários, lint e build aprovados. Não aplicado a produção.
- A arquitetura atual é de autoridade global: REDIS_PRIMARY_TEMPORARY=true suspende Firestore, e assertPrimaryModeCompatible recusa desativação quando há revisão do overlay. Não remover essa trava ou fabricar marcador de revisão. A coleção preliminar não pode ser promovida como base completa. Para antecipar Firebase como autoridade de novas gravações sem transferir todas as caixas, exige modo híbrido explícito por domínio: leitura de caixas com cache operacional completo e fallback legado, journal de alterações e exclusões reconciliado, lançamentos históricos/recibos reconciliados e novas gravações idempotentes no Firebase, sessões e outbox preservadas. A autoridade da Base Geral deve permanecer separada até que as caixas e deltas estejam completos. Implementação e testes de recuperação, concorrência, reversão e cotas ainda necessários. Nenhum deploy, merge ou mudança de ambiente nesta etapa.

## Cópia compacta da base completa identificada — 14/12/2026

[Execução 49347760686](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49347760686), job 151860241171: aprovada. 42.143 caixas (41.687 base durável + 456 complemento), 57 partes e manifesto, 58 gravações, 115 tentativas de GET para conferência e criação segura, 51 comandos Redis. Manifesto b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06 na coleção _migration_compact_caixas. Revisões e contagens antes/depois da extração coincidiram; todos os payloads relidos com checksum. Backup preliminar, não inclui reconciliação de demais fontes e não representa coleção canônica. Não alterar flags nem publicar revisão falsa. As primeiras 5.000 caixas individuais continuam na coleção de staging.

Análise adicional: resourceBudgetManager reserva orçamento Firestore com EVAL Redis a cada operação, causando amplificação do consumo. PR #41 recebeu créditos diários limitados de 128 leituras / 32 gravações, com reserva durável, sem reembolso após restart e sem reaproveitar créditos do dia anterior. Aguardar CI e validar em conjunto com a arquitetura antes de publicar. Não houve alteração de produção.

## Arquivo operacional e mitigação — 14/12/2026

- [Arquivo operacional](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49349004410), job 151864747860: concluído. Manifesto aa8d392efb613825dd6b8135bd8c60cd76607768ead5aa95b6218fc33bb74ab7 em _migration_operational_archive. Sete partes cifradas, oito gravações, sete GET de verificação e 110 comandos Redis. Conteúdo relido e decifrado igual ao original. 8 supervisores, 19 separadores, 172 tempos de operação, 17 reinícios, 1628 caixas pendentes, partições de novembro 1741 e dezembro 3717 verificadas; 176 recibos com 3924 linhas, 74 tempos, 40 removidas, 28 recibos com correções; 5330 campos na fila SharePoint, 15 exclusões de intervalos e 14774 campos de alterações confirmadas. Não houve mudança detectada nas comparações, mas a captura ao vivo não é uma transação global. Quatro chaves ausentes (dirty, legado, scans não confirmados, ACK SharePoint); ausência não certifica estado vazio nem história completa.
- [CI da mitigação](https://github.com/petrafelipe28-ux/Gest-o-Gb/actions/runs/49348338722): testes unitários, orçamento, lint e build aprovados. PR #41 mesclada em main, SHA 8b8d7dd75da97d48707aa13ba28f87397e779739. Render com autoDeploy desativado; não houve deploy iniciado nesta etapa.
- Script preliminar de reconciliação/importação limitada registrado em f5f768a1c589a560366155dd5e35799fd33be5db. A criação do workflow correspondente foi bloqueada pelo mecanismo de segurança da integração; não executado nem homologado. Não contornar o bloqueio. Nenhuma coleção canônica foi confirmada por esse importador. Autoridade global permanece Redis; conciliação das fontes antigas, pendências/recibos, transição de escrita e verificação em produção são bloqueios restantes.

## Verificação de ativação solicitada — 14/12/2026

Render ainda live no deploy dep-dcg19fa9lscs73ag34o0, commit bdbbea5b3499451760742d02a3967a454e8c8500. Logs recentes mostram atividade autenticada, interface, Picking e SharePoint. HMGET de metadados do complemento Redis confirmou revisão não vazia, 456 caixas e 5 recibos. O guard assertPrimaryModeCompatible em main rejeita a saída de REDIS_PRIMARY_TEMPORARY com REDIS_PRIMARY_PENDING_CHANGES enquanto essa revisão existir. Adicionalmente, db.contingenciaAtiva mantém Redis para lançamentos enquanto há registros pendentes no diário. Importador não homologado após bloqueio da integração. Não foi executado cutover, deploy, alteração de variáveis ou exclusão de chaves. Ativação depende de importação canônica, conciliação dos deltas, adaptação de autoridade e validação de recuperação. Não remover a trava nem apagar a revisão para forçar o boot. Última estatística Upstash: 429853 comandos mensais, 70147 restantes; 49478 comandos diários informados. Um comando HMGET adicional nesta verificação.
