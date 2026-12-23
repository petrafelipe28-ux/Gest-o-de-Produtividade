# Plano de migração híbrida de lançamentos (23/12/2026)

## Decisão
Novas confirmações devem ser persistidas no Firestore pela rotina transacional `commitLancamentoConfirmation`. Histórico legado deve ser conciliado separadamente e importado em lotes idempotentes, preservando identificadores e correções. SharePoint fica fora deste bloco. Não apagar nem regravar `caixas_base`.

## Evidência somente leitura
- Redis `upstash:lancamentos:contingencia:v1`: HLEN 33.938 (inclui possíveis metadados; não equivale a número validado de lançamentos).
- Redis `upstash:lancamentos:firebase_mirror_ack:v1`: HLEN 127 (não prova conclusão da migração).
- Redis `upstash:tempos_ociosos`: `[]`.
- Render em 22/12/2026 registrou `Modo Redis principal; Firebase suspenso.`.
- O conector Render expõe nomes, não valores, das variáveis de ambiente.
- Não há confirmação de leitura autenticada do Firestore ou teste transacional de produção neste relatório.

## Dependências bloqueantes para a virada
1. Confirmar autenticação Firebase e leitura dos documentos `supervisores`, `reinicios_produtividade` e `lancamentos` no projeto correto, sem expor credenciais.
2. Resolver `pendingLancamentosCount`: `contingenciaAtiva()` mantém novas confirmações no Redis se o diário estiver pendente. Nunca zerar artificialmente o contador nem apagar recibos.
3. Validar recuperação integral ou política explícita de corte de histórico: `initFirestoreSync()` recupera todos os lançamentos; `requireLancamentosReady()` bloqueia operação quando recuperação falha.
4. Garantir que `REDIS_PRIMARY_TEMPORARY` e `LANCAMENTOS_CONTINGENCIA` não forcem escrita Redis após a virada, e que o Firestore tenha cota suficiente.
5. Testar gravação, leitura, repetição idempotente e erro de gravação em ambiente de teste; verificar que nenhum lançamento é perdido.

## Estratégia segura
- Fase A: snapshot/inventário somente leitura do diário, ACK, documentos Firestore e lançamentos travados no SharePoint (sem alterar SharePoint).
- Fase B: reconciliação por ID + digest; preservar remoções, correções e comprovantes, não importar entradas provisórias como definitivas.
- Fase C: migrar em lotes pequenos com limite de cota, checkpoint durável, bloqueio de concorrência, verificação de readback e pausa automática por erro.
- Fase D: somente quando não houver pendências de contingência e o Firestore estiver comprovadamente operacional, mudar a gravação nova para Firestore com observação e rollback.
- Fase E: continuar o histórico em lotes, independentemente da gravação de novos registros, sem reescrever IDs existentes divergentes.

## Controle da PR #42
`LANCAMENTOS_FUTUROS_SOMENTE_FIRESTORE=true` desliga o espelhamento histórico. **Não ativar essa flag na modalidade híbrida enquanto a importação legada for desejada.** A proteção permanece útil para pausa de emergência do histórico. O espelhamento existente `espelharDiarioNoFirebase()` não é importador irrestrito: ele possui verificações de cota, ACK e pré-condições, e não deve ser habilitado antes da conciliação.

## Critério de conclusão
Relatar separadamente: quantidade validada de recibos, importados, já existentes, divergentes, excluídos, provisórios, pendentes; gravação nova testada e readback confirmado; configuração efetiva do Render e deploy saudável. Sem essas provas, status = NÃO CONCLUÍDO.
