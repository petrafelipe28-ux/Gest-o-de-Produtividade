# Auditoria de produção — CD Logística

Data: 12/11/2026 (São Paulo). Base: `2d4c479b09706df5c4e6b6b3894e3eac7764644f`.

## Conclusão executiva

**Não aprovado, nesta etapa, para liberação de 100% da operação.** A aplicação tem proteções úteis de persistência, recuperação, idempotência e cálculos, mas compilação e testes locais não compensam as lacunas de autenticação, autorização e regras públicas identificadas no repositório. Não houve teste invasivo, varredura completa no Firestore, migração, rotação de segredo ou alteração de registros reais.

Esta é a primeira etapa da missão, não uma certificação de segurança nem auditoria concluída de todos os ambientes. O plano crítico abaixo exige autorização e preparação das dependências antes de publicação. As regras efetivamente implantadas no Firebase e a infraestrutura Render não foram inspecionadas por acesso administrativo nesta execução.

## Diagnóstico e evidências

| Prioridade | Evidência no código | Consequência | Situação |
|---|---|---|---|
| Crítica | `server.ts`: middleware aceita GET e usa cabeçalho de última atividade fornecido pelo cliente; login não emite uma sessão assinada | Identidade e expiração não são garantidas no servidor | Plano coordenado pendente |
| Crítica | Várias decisões administrativas usam `user_email`, e-mail no corpo ou `x-user-email` | Identidade declarada não equivale a identidade autenticada | Não testar falsificação contra produção |
| Crítica | `firestore.rules`: leituras, exclusões ou gravações públicas em coleções operacionais, usuários, configuração e snapshots | Exposição e alteração indevida se essas regras estiverem publicadas | Regras no repositório verificadas; publicação atual não verificada |
| Crítica | `server/firebase.ts` e confirmação usam SDK cliente; não usam identidade Admin confiável | Negar acesso público antes de migrar quebra a operação | Migração deve preceder restrição |
| Crítica | `server/authSecurity.ts`: segredo administrativo compartilhado e senha inicial privilegiada literais | Repositório privado não resolve exposição | Valores omitidos; rotação depende de autorização |
| Crítica | Downloads de backup, restore, reset-seeds e outras rotas não têm proteção central de sessão | Risco de exposição/destruição; JSON pode conter credenciais armazenadas | Publicação da proteção depende da migração de sessão |
| Alta | Login aceita provisionamento de senha em conta sem hash; conta privilegiada tem alternativa de senha inicial | Formatos de credenciais e bootstrap precisam de migração explícita | Não alterados silenciosamente |
| Alta | Recibo transacional protege repetição do mesmo ID de confirmação; verificação de duplicidade também depende da memória/serialização local | IDs distintos em instâncias distintas podem não ter exclusão mútua por caixa/pedido | Necessária trava transacional por identidade canônica e teste multi-instância |
| Alta | `/api/bipar` e `/api/produtos/lote` permitem fallback local após falha de persistência | Podem informar sucesso sem persistência canônica confirmada | Necessário revisar sem remover a funcionalidade |
| Alta | `/api/network-storage/download-excel` gerava XLSX sincronicamente | CPU pesada bloqueava atendimento | Corrigido nesta etapa |
| Média | Filtros completos usam `all=true` para preservar duplicados/exportação | Períodos extensos podem transferir e renderizar muitas linhas | Paginação server-side com totais/duplicados globais ainda pendente |
| Média | Endpoint de saúde expõe contagens; informação de latência Redis é texto fixo | Não é medição real nem prontidão suficiente | Nova rota mínima `/api/ready`; endpoint anterior preservado por compatibilidade |
| Média | Sem lockfile npm; há `bun.lock` | `npm audit` não pôde produzir diagnóstico | ENOLOCK; não equivale a ausência de vulnerabilidades |

Inventário separado de 83 rotas Express inclui a nova rota de prontidão. A existência de uma rota no inventário não representa autorização validada.

## Mudanças compatíveis implementadas

1. Exportação manual usa worker com o mesmo `buildWorkbook`, preservando seis abas e colunas. Arquivo é entregue integralmente após conclusão, sem resposta parcial.
2. Downloads manuais simultâneos compartilham uma geração em andamento. Resultado concluído não fica em cache; nova solicitação posterior gera um novo snapshot.
3. Exportação manual recusa base/lançamentos/reinícios ainda não prontos. Não realiza leitura de recuperação para exportar.
4. Worker tem limite de duração de 120 segundos e limite de geração antiga de heap de 128 MB. Isso não é limite da memória total da aplicação; dimensionamento real ainda deve ser medido.
5. `/api/ready` responde 200 `ready` ou 503 `recovering`, usando apenas estado local de recuperação. Não retorna contagens, nomes, credenciais nem consulta a nuvem. Não atesta sozinho disponibilidade de futuras gravações no Firebase.

Arquivos: `server/workbookWorker.ts`, `server/db.ts`, `server.ts`, `tests/audit-compatible.test.mjs`, este relatório e inventário. UI não foi alterada. Exportação automática, regras de almoço, pausas, filtros, ranking, credenciais e cadastros permanecem intactos.

## Compatibilidade de contas

Formatos encontrados: scrypt de 64 bytes com salt armazenado, conta privilegiada com tratamento de senha inicial e conta sem hash com provisionamento na entrada. A função de comparação usa tempo constante e normalização trim existente. Não foram lidas senhas reais do banco, redefinidas contas ou modificados hashes/salts.

Teste local usa hash legado sintético com salt conhecido: senha original aceita; senha diferente e hash inválido rejeitados. **Isso não é teste de login ponta a ponta com todas as contas antigas**, cadastro, desbloqueio ou recuperação em produção. Esses testes dependem do ambiente isolado e da migração de sessão ainda pendente.

## Testes e desempenho

- Versão sincronizada antes das alterações: 160 testes aprovados; TypeScript e build aprovados.
- Após alterações: 163 testes aprovados; TypeScript e build aprovados.
- 50.000 caixas fictícias na exportação manual: seis abas, 50.000 linhas preservadas; execução e leitura de verificação local em aproximadamente 3.445 ms; 211 pulsos de timer de 10 ms durante geração.
- Exportação automática existente de 25.000 caixas passou; aproximadamente 1.473 ms no teste incluindo verificação, 81 pulsos.
- 15 solicitações simultâneas de download no teste compartilham uma geração; a solicitação seguinte gera outra; base incompleta é rejeitada.
- Antes: inspeção confirma XLSX manual no event loop HTTP. Depois: geração em worker. Não foi medido um benchmark comparativo de latência HTTP real antes/depois nesta execução.
- 15 downloads simulados **não equivalem** a 15 operadores bipando simultaneamente. Carga multiusuário, emulador Firestore, CSRF, autorização ponta a ponta, recuperação e restauração isolada continuam pendentes.
- Sem alteração visual; não foi executada comparação visual automatizada de todas as telas.

## Plano crítico de publicação — executar apenas após autorização

### Preparação e condições de entrada

1. Criar ambiente isolado com mesma versão Node e configuração equivalente; dados sintéticos, nunca restore sobre produção.
2. Inventariar formatos e quantidades de contas sem expor hashes/salts em relatório. Preservar IDs e senhas válidas.
3. Preparar backup canônico consistente com manifesto, coleções, IDs únicos, versões e checksums, criptografia e acesso restrito. Preferir exportação gerenciada ou cópia já validada; não iniciar outra varredura de milhares de caixas sem orçamento de leituras aprovado. Testar restore apenas em ambiente separado.
4. Disponibilizar identidade de serviço com menor privilégio no Render para Firebase Admin; não colocar JSON de chave no repositório. Confirmar projeto/database e acesso por coleção.
5. Preparar segredo de assinatura de sessão e variáveis de credenciais administrativas no Render, sem imprimir valores. Não remover os valores antigos antes de validar substituição e rollback.

### Sessões e autorização

6. Criar sessão validada no servidor, cookies HttpOnly/Secure/SameSite, identidade por ID estável; cargo obtido do cadastro confiável. Login atual valida a mesma senha e o mesmo hash antes de emitir sessão. Uma nova entrada poderá ser necessária; nenhuma troca obrigatória de senha.
7. Tratar provisionamento sem hash e bootstrap privilegiado separadamente, com plano explícito; não continuar aceitando senha administrativa inicial como bypass de hash individual.
8. Migrar frontend, SSE, downloads, exportação, modais, troca de conta e desbloqueio na mesma entrega. Não confiar no e-mail enviado como identidade.
9. Matriz de autorização central por rota e hierarquia existente, com default deny para operações sensíveis. Proteger reset-seeds e restore; não excluir funcionalidades.
10. Revogação, inatividade controlada pelo servidor, CSRF nos métodos mutáveis, rate limit específico para autenticação, auditoria sem segredos. Não limitar artificialmente o ritmo de bipagem.

### Firebase e integridade

11. Migrar acessos do backend do SDK cliente para Admin/autenticação confiável, incluindo transações, cursores, snapshots e confirmação. `src/firebase.ts` existe; a busca estática não encontrou consumidores diretos desse módulo nesta versão, mas deve-se validar o fluxo em execução antes de negar acesso público.
12. Preparar e executar testes de regras no Emulator para todas as coleções; só então publicar regras restritivas compatíveis com a arquitetura final.
13. Acrescentar proteção transacional por identidade canônica de caixa/pedido para IDs diferentes de confirmação em instâncias distintas. Definir liberação dessa trava em exclusões mantendo a regra operacional existente. Testar 15+ produtores e retries com respostas perdidas.
14. Trocar fallback de sucesso local por confirmação durável ou fila explicitamente pendente, após validar rotas de produtos e integrações.
15. Rotacionar credenciais expostas somente após configurar e validar substitutas. Não reescrever histórico Git sem aprovação separada.

### Critérios de saída

Contas antigas entram com a mesma senha; cadastro/desbloqueio/troca funcionam; identidade falsa e acesso anônimo a rotas sensíveis falham; SSE e downloads funcionam autenticados; regras passam no Emulator; bipagem concorrente não duplica; backup restaura em teste; falha de Redis/Firebase não gera sucesso falso; contagens antes/depois e recibos conciliados.

## Render, Redis e metas

- Deploy desta etapa compatível não exige novas variáveis. Configurar healthcheck `/api/ready` é decisão de infraestrutura posterior; não foi alterado no Render.
- A rota só estará disponível após inicialização do servidor; não corrige sozinha cold start nem suspensão.
- Confirmar versão publicada e logs de memória/CPU, reinícios e latência. Métricas completas e plano atual não foram acessados administrativamente.
- Manter Redis permanente apenas onde já definido; expiração de caches não pode apagar Firestore. Nenhum TTL mudou.
- Metas propostas, ainda não aprovadas por carga: p95 busca quente ≤500 ms; primeira página ≤1 s; confirmação durável ≤2 s; atualização SSE ≤2 s. Medir no local da operação com 15 usuários, sem incluir comparações enganosas com tempo de TLS de outro ambiente.
- Monitorar p95/p99, erros, rejeições por recuperação, atraso do event loop, memória e leituras Firestore. Não há SLO de disponibilidade comprovado.
- Não foi contratado plano nem alterada infraestrutura. Capacidade final deve resultar de medições.

## Rollback e contingência

Esta etapa: reverter o commit da exportação/prontidão e redeploy da base `2d4c479`; não restaurar backup nem alterar dados. As assinaturas anteriores foram preservadas. Procedimento documentado, não exercitado no Render.

Migração crítica: manter versão compatível com novos cookies/regras para rollback de aplicação. Não voltar cegamente às regras públicas. Testar roll-forward e rollback em staging antes de publicar. Em instabilidade de gravação, suspender confirmações afetadas com mensagem de pendência; preservar filas/recibos e reconciliar por ID, sem reenvio com IDs novos. Nunca sobrepor dados novos com backup antigo automaticamente.

## Notas técnicas provisórias

Escala de 0 a 5 mede evidência disponível, não garantia: 0 sem evidência; 1 risco crítico; 2 proteção parcial; 3 testes locais; 4 staging e integração validados; 5 operação monitorada e recuperação exercitada.

| Categoria | Nota | Justificativa |
|---|---:|---|
| Autenticação/autorização | 1/5 | Sem identidade central confiável |
| Regras e segredos | 1/5 | Regras permissivas e segredos literais |
| Integridade operacional | 2/5 | Recibos e guards úteis; concorrência multi-instância pendente |
| Cálculos | 3/5 | Regressões locais aprovadas; regras preservadas |
| Desempenho | 3/5 | Melhorias testadas; falta p95 em carga real |
| Exportação | 3/5 | 25k/50k e concorrência de download testados |
| Backup/recuperação | 2/5 | Proteções parciais; restore isolado completo não executado |
| Disponibilidade | 2/5 | Prontidão acrescentada; recursos e contingência não exercitados |

## Checklist de liberação integral

- [x] Código sincronizado e baseline executado.
- [x] Preservados layout, senhas e registros nesta etapa.
- [x] Exportação manual fora do event loop; testes locais aprovados.
- [ ] Aprovar e preparar migração coordenada de autenticação/Firebase/segredos.
- [ ] Matriz de acesso e compatibilidade de contas validada ponta a ponta.
- [ ] Regras testadas no Emulator e publicação verificada.
- [ ] Backup consistente e restauração isolada verificados.
- [ ] 15+ usuários bipando simultaneamente, inclusive em múltiplas instâncias.
- [ ] Dependências auditadas com lockfile compatível e fontes de advisories.
- [ ] Inventário de segredos no histórico Git completo e rotação autorizada.
- [ ] Deploy Render e comparação visual/operacional confirmados.

A recomendação permanece **não liberar 100%** até eliminar os bloqueadores críticos e validar as condições acima.
