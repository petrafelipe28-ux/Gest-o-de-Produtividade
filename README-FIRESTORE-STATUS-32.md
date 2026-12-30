# Firestore-only — etapa 32: limpeza segura de páginas

## Implementado
- Novo `server/firestoreManifestCleanup.ts` para limpeza compensatória apenas quando a preparação de páginas falha antes de tentar publicar qualquer manifesto.
- `Promise.allSettled` aguarda todas as gravações de páginas, evitando excluir páginas enquanto há operações pendentes.
- Exclui somente páginas com gravação confirmada; falhas de exclusão não ocultam o erro original.
- Integração em `replace` e `stageManifestBatch` do adaptador v2.
- Adaptador Firebase implementa `deletePage` usando `deleteDoc`.
- Quatro novos testes; 24/24 testes direcionados aprovados.

## Limites de segurança
- NÃO há coleta geral de páginas órfãs antigas ou de gerações publicadas anteriormente.
- NÃO há exclusão após tentativa de publicação do manifesto: resultado ambíguo pode significar publicação bem-sucedida, e leitores concorrentes podem estar usando a geração antiga.
- Páginas de gravações cujo resultado é desconhecido podem permanecer órfãs; limpeza posterior requer protocolo de retenção e prova de não referência.
- Testes com Firestore Emulator real e validação de produção ainda pendentes.
- FIRESTORE_ONLY_NOT_READY permanece ativo; nenhuma alteração de produção.

## Próximas etapas
- Projetar coletor de gerações com inventário durável, período de retenção e proteção de leitores concorrentes.
- Testar falhas reais de rede, CAS e leituras em concorrência no Firestore Emulator.
- Auditar caminhos Redis restantes, build e testes completos.

## Estimativa
Progresso técnico aproximado: 81%. Não representa prontidão para produção.
