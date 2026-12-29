# Diário de engenharia Firestore-only — 2026-12-29

**Branch:** `validacao-firestore-only`. **Ambiente:** CI e Firestore Emulator. **Estado de produção:** bloqueado; nenhuma leitura ou escrita de produção foi validada neste ciclo.

## Critério objetivo de acompanhamento

Este diário mede **12 entregas de engenharia e validação**, com resultado binário e evidência. Não mede a porcentagem de caixas reais migradas nem a prontidão para ativar produção. **6/12 entregas concluídas = 50% do plano diário de engenharia.** Os seis bloqueios restantes impedem o cutover.

| # | Entrega / critério de aceite | Estado em 29/12 | Evidência |
|---|---|---|---|
| 1 | Restringir scripts de promoção ao Firestore Emulator e projeto de demonstração | Concluído | `scripts/firestore-box-promotion-emulator.ts`; testes de alvo não isolado |
| 2 | Recuperar origem compacta com verificação de partes, contagens, IDs e checksum integral | Concluído | `server/compactCaixasRecovery.ts`; `tests/firestore-box-promotion.test.ts` |
| 3 | Exercitar volume sintético de 42.143 caixas / 57 partes com transações limitadas e repetição idempotente | Concluído | `tests/firestore-box-promotion-volume.test.ts`; CI 52563559669 |
| 4 | Testar preservação de dez coleções operacionais no Firestore Emulator | Concluído | `tests/firestore-operational-emulator.test.ts`; CI 52561877076 |
| 5 | Fazer leitura operacional obrigatória em duas passagens e recusar alterações detectadas | Concluído | `server/firestoreOperationalBootstrapRead.ts`; CI 52561487465 |
| 6 | Impedir que a promoção escalável publique manifesto canônico sem prova atômica da origem | Concluído | `server/firestoreBoxesPromotion.ts`; testes de corrida; CI 52563559669 |
| 7 | Validar bootstrap com caixas operacionais persistidas e candidata canônica, sem RAM-only | Pendente homologação | Proteção enviada; aguarda CI específico e teste end-to-end do bootstrap |
| 8 | Conciliar supervisores, credenciais e todas as contas existentes sem substituições | Pendente homologação real | O caminho fresh agora lê o cadastro completo e compara duas passagens; testes sintéticos e emulador adicionados. Falta conciliação com fonte de identidade/contas reais e prova de estabilidade atômica. |
| 9 | Recuperar e conciliar `_migration_operational_archive`, métricas e histórico integral | Pendente | Não existe prova canônica completa dos dados reais |
| 10 | Definir garantia efetiva de imutabilidade/congelamento da origem para finalização escalável | Pendente | Etapa escalável permanece somente em staging; não há certificado |
| 11 | Auditar somente leitura em fonte real, com autorização própria e reconciliar todas as contagens | Pendente | Nenhuma leitura real foi executada |
| 12 | Homologar reversão, certificados e cutover mediante autorização explícita | Pendente | `FIRESTORE_ONLY_NOT_READY` e `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY` preservados |

## Evidências de CI

- 52560053169 — comparação canônica de caixas: sucesso.
- 52560482982 — consistência do bootstrap: sucesso.
- 52561104977 — wiring de recuperação: sucesso.
- 52561487465 — preservação de coleções no emulador: sucesso.
- 52561877076 — candidata canônica e dados operacionais: sucesso.
- 52562448511 — teste de 42.143 caixas: sucesso após correção de sintaxe.
- 52563559669 — staging escalável sem publicação insegura: sucesso.

**Interpretação:** os 50% são do plano diário de engenharia definido nesta tabela. A migração produtiva está **não pronta**. A candidata staged não é autoridade. Contagens do manifesto observado (42.143, 57) ainda não foram conferidas contra documentos reais. Nenhum gate pode ser removido com base apenas nesses testes sintéticos.

## Ordem de execução das pendências

1. Terminar teste de inicialização real no emulador com caixas persistidas e candidata verificada.
2. Construir reconciliação read-only do arquivo operacional e do cadastro completo de supervisores.
3. Provar integridade e imutabilidade da origem antes de criar qualquer manifesto canônico final.
4. Solicitar autorização específica antes de auditoria real e, separadamente, antes de qualquer escrita ou cutover.

**Proibido sem autorização separada:** merge em `main`, deploy, Firebase/Firestore real (gravação e exclusão), Redis/Upstash, SharePoint ou retirada dos bloqueios de migração.

## Seguimento: reconciliação de supervisores

- `server/firestoreSupervisorRoster.ts`: falha fechada em perda, duplicidade, credenciais incompletas, alteração entre leituras ou divergência do bootstrap.
- `server/db.ts`: inicialização emulada lê a coleção completa `supervisores`, sem reduzir a memória ao administrador bootstrap.
- `tests/firestore-supervisor-roster.test.ts` e teste persistido em `tests/firestore-operational-emulator.test.ts`: recuperam contas existentes e simulam mudança concorrente de hash.
- CI anterior `52576485185`: verde antes do teste adicional de emulador; exigir novo CI verde para este acréscimo.
- **Limitação:** duas passagens não equivalem a um snapshot atômico nem garantem a equivalência com identidades externas. Não classificar a entrega 8 como concluída antes de auditoria de todas as contas reais autorizada separadamente.

Os seis itens concluídos continuam sendo **6/12 (50%)**. Sem deploy, leitura real, remoção de gates ou promoção canônica.
