# Firestore-only — etapa 33: auditoria e limpeza conservadora de páginas antigas

## Implementado
- `server/firestoreManifestGarbageCollector.ts`: inventário de páginas, filtro de páginas referenciadas no manifesto atual, retenção mínima de 24h, auditoria padrão sem exclusão e releitura do manifesto antes de qualquer exclusão.
- Exclusão é **manual**, exige `dryRun:false` e declaração `globallyQuiescent:true`. O código **não comprova** que não há leitores/escritores; cabe ao operador impor bloqueio externo global durante toda a operação. Não ativar em produção sem esse protocolo.
- Páginas sem `createdAtMs` (formato antigo) são preservadas, não presumidas órfãs.
- Novas páginas recebem `createdAtMs` na preparação, permitindo auditoria futura.
- Adaptador de manutenção separado; não é executado no startup ou por requisições HTTP.
- 5 novos testes; 18/18 testes direcionados aprovados.

## Limitações críticas
- Retenção não substitui bloqueio global de leitores/escritores: um leitor lento pode precisar de páginas antigas.
- Páginas que nunca foram publicadas podem estar aguardando publicação; por isso a exclusão só é permitida com quiescência global efetiva.
- `globallyQuiescent:true` é uma declaração do chamador, não um lease distribuído verificável.
- Relógios de instâncias precisam ser confiáveis; dados sem timestamp são retidos.
- Não foram executados testes reais com Firestore Emulator nem limpeza real.
- `FIRESTORE_ONLY_NOT_READY` permanece ativo; nenhuma mudança em produção.

## Próximos passos
- Implementar um protocolo de lease/barreira distribuída verificável antes de autorizar exclusão automatizada.
- Auditar caminhos Redis restantes, build e testes completos.
- Validar com Firestore Emulator e cenários de leitores/escritores concorrentes.

## Estimativa
Progresso técnico aproximado: 82%. Não representa prontidão para produção.
