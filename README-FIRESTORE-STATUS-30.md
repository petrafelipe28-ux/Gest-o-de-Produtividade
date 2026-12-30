# Pacote 30 — integração de confirmações ao manifesto v2

## Implementado
- `FIRESTORE_MANIFEST_V2_CONFIRMATIONS=true` habilita, exclusivamente no emulador estrito e junto de `FIRESTORE_MANIFEST_V2_SEPARADORES=true`, os manifestos de `lancamentos`, `tempos_operacao` e `confirmacoes_lancamentos`.
- `createManifestAwareStorage.compareAndSwapBatch` prepara páginas imutáveis para as três coleções e publica seus manifestos em uma transação CAS conjunta, usando `stageManifestBatch`.
- Bloqueio de lotes mistos (v1/v2), documentos legados presentes e revisões concorrentes.
- `createOperationalRepository` deixa de aplicar o limite do documento v1 aos snapshots das coleções particionadas; o limite por página e o máximo de 20 páginas continuam aplicados pelo protocolo v2.
- Confirmações continuam usando recibos de idempotência na mesma publicação transacional.

## Validação
- 39/39 testes locais direcionados passaram em cinco arquivos de testes, incluindo novos cenários de confirmação particionada, conflito de revisão e recusa de dados legados.
- Não foi executado Firestore Emulator real, nem a suíte completa/build.

## Limitações e próximos passos
- Ativação somente no emulador, não habilitada por padrão; `FIRESTORE_ONLY_NOT_READY` continua bloqueando produção.
- Limpeza de páginas órfãs e retenção segura de gerações antigas pendentes.
- Testar concorrência e falhas reais no Firestore Emulator, com reinício de instâncias.
- Expandir protocolo atômico para reinícios de produtividade, estados e outras coleções; revisar dependências Redis restantes.
- Verificar limites de documentos e de transações reais e a suíte completa.

Estimativa de progresso técnico: cerca de 78%, subjetiva e não equivalente a prontidão para produção.
