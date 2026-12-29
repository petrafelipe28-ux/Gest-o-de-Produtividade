# Firestore-only: diagnóstico de promoção de staging para fonte canônica

**Escopo:** branch `validacao-firestore-only`; análise estática e evidências visuais do Firestore `cd-produtividade`. Nenhuma leitura ou escrita real foi executada por este documento.

## Constatações do código

A inicialização Firestore-only em `server/db.ts` chama `carregarEstadoMigradoFirestore()` de `server/firebase.ts`. O carregamento de caixas **não lê** `_migration_caixas_stage` nem `_migration_compact_caixas`: `recoverMigratedCaixas()` exige certificado de migração, revisão de caixas e manifesto/partes em `_canonical_caixas_snapshots`, com contagem igual a `proof.boxCount`. Sem essas condições, lança erro; não promove staging automaticamente.

Os lançamentos dependem de `config/lancamentos_recovery_revision` e de um manifesto/partes em `_launch_snapshots`. Outras dependências incluem `supervisores`, `separadores`, `tempos_ociosos`, `tempos_operacao`, `produtos`, reinícios e documentos `config/estados_atividade_operadores`, `config/metricas_controle`, `config/tempos_operacao`, `config/migration_pending_caixas` e `config/intervalos_excluidos`.

A recuperação também verifica integridade de `migration_pending_caixas.payload` contra `pendingDigest` do certificado. Portanto, criar somente uma coleção operacional de caixas não basta para ativar a aplicação.

## Evidências visuais fornecidas

- `_migration_caixas_stage`: documento com `row.caixa`, `row.pedido`, `row.itens`, `row.id`, `sourceKind`, `block`, `baseRevision` e `overlayRevision`.
- `_migration_compact_caixas`: manifesto com `baseCount=41687`, `overlayCount=456`, `count=42143`, `parts=57`, `status=preliminary_verified` e `source=redis_durable_plus_additive_overlay`. Os números são **declarados pelo manifesto**, não auditoria dos documentos.
- `_migration_operational_archive`: `status=preliminary_not_canonical`, `parts=7`.
- Na raiz do Firestore mostrada em captura não foram visualizadas `_canonical_caixas_snapshots`, `_launch_snapshots` ou `config`. Isso é evidência de ausência na visualização, **não prova definitiva** de inexistência ou de ausência de subcoleções.

## Bloqueios objetivos para promoção

1. **Origem:** determinar se o staging representa o conjunto de caixas que o usuário deseja aproveitar; não tratar `count=42143` como contagem validada.
2. **Integridade:** verificar total real de documentos, IDs únicos, formato de `row`, revisões, integridade das 57 partes e ausência de conflitos.
3. **Compatibilidade:** construir snapshot no formato exigido por `recoverBoxesSnapshot`, com manifesto canônico e certificado consistente; testar no emulador **antes** de qualquer publicação.
4. **Dados obrigatórios:** comprovar que lançamentos, métricas, cadastros e históricos exigidos estão disponíveis em estruturas recuperáveis. Não inventar documentos de configuração nem zerar históricos.
5. **Cutover:** somente após testes completos, plano de reversão e autorização separada para escrita em Firestore real. Não remover os gates de prontidão por conveniência.

## Próximo ciclo de engenharia

Criar um promotor **offline / emulador, sem execução automática** que leia os registros staged, valide IDs, contagens e revisões, construa as partes canônicas usando os utilitários existentes, gere relatório de diferenças e teste a recuperação integral com dados simulados. A promoção real fica separada e bloqueada por padrão.

**Proibido nesta etapa:** deploy, merge em `main`, escrita ou exclusão no Firestore real, Redis/Upstash, e retirada dos gates `FIRESTORE_ONLY_NOT_READY` / `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY`.
