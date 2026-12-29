# Relatorio de compatibilidade — retirada administrativa

## Escopo e evidencias
- Branch: `validacao-firestore-only`. Nenhuma ativacao de producao.
- CI de referencia: GitHub Actions 52534406262 — sucesso (testes com dados sinteticos).
- Fonte autoritativa para o preflight: snapshot operacional `confirmacoes_lancamentos` lido por `inspectAdministrativeReceiptLedger`.
- O modulo protegido `createProtectedAdministrativeRemoval` exige autorizacao explicita, preflight compativel e garantia SharePoint antes de qualquer retirada.
- **Dados historicos reais: nao inspecionados.** Nao ha credenciais nem exportacao historica verificavel nesta validacao.

## Formatos e riscos identificados
| Formato | Compatibilidade | Conduta |
| --- | --- | --- |
| `{id,fingerprint,rows,response:{lancamentos}}` com proveniencia consistente | Elegivel ao preflight | Verificar revisoes, aliases e auditoria antes de mutar |
| `{id,fingerprint,response}` sem `rows` (formato anterior de `confirmBatch`) | Bloqueado | Nao inferir `rows` de dados atuais |
| `config/confirmacao_lancamento_<id>` do fluxo de picking | Outra origem / esquema | Nao converter nem misturar automaticamente |
| IDs duplicados, linhas divergentes, historico de remocao inconsistente | Bloqueado | Investigar origem e documentar reconciliacao |

## Procedimento para dados reais (somente leitura)
1. Em ambiente autorizado e isolado, instanciar `createOperationalRepository(createFirestoreOperationalStorage(db))` com o projeto Firestore correto.
2. Executar `inspectAdministrativeReceiptLedger(repository)`; registrar `revision`, `checked`, `unsupportedCount`, `reasons` e `duplicateIds` sem exportar payloads sensiveis.
3. Se houver incompatibilidade, **nao executar retirada**. Reconciliar cada formato com a fonte original de confirmacao, preservar proveniencia e revalidar o ledger completo.
4. Validar indices, auditorias e transacoes concorrentes no emulador antes de qualquer alteracao de ambiente.
5. Mesmo com preflight aprovado, manter o bloqueio de producao ate haver garantia operacional da saida SharePoint e autorizacao formal.

## Estado
**PENDENTE — relatorio historico real indisponivel; retirada em producao NAO conectada.**
