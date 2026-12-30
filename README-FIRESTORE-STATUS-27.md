# Relatório 27 — manifesto de coleções particionadas

## Entrega
- `server/firestoreOperationalManifest.ts`: adaptador opt-in de páginas imutáveis e manifesto v2 em `_operational_manifest_v2`.
- Publicação de páginas antes de CAS transacional do manifesto; leitura verifica SHA-256, bytes, ordem, total de linhas e relê manifesto para detectar concorrência.
- Máximo atual de 20 páginas por gravação, cada uma com até 450.000 bytes de JSON, como proteção provisória.
- `tests/firestore-operational-manifest.test.mjs`: seis cenários de sucesso, concorrência, corrupção, troca de manifesto, falha de publicação e coleção vazia.

## Execução
`node --experimental-strip-types --test tests/firestore-operational-manifest.test.mjs tests/firestore-operational-partition.test.mjs`
Resultado: 12 aprovados, 0 falhas.

## Limitações críticas
1. O adaptador v2 não está ativado em `server/db.ts` ou no repositório operacional v1; não há migração histórica implícita.
2. Transações de múltiplas coleções (confirmação e reinício) continuam no formato v1, não são atômicas com manifestos v2.
3. Páginas órfãs de gerações antigas precisam de limpeza segura, com período de retenção e proteção a leitores concorrentes.
4. A gravação de páginas não é uma transação única; uma falha antes da publicação deixa órfãs, sem comprometer o manifesto anterior.
5. Não houve testes no Firestore Emulator real, build completo ou produção.
6. Limite de 20 páginas por gravação é temporário; revisar custos, limites de transações e lotes antes da ativação.
7. O uso de SHA-256 detecta corrupção acidental, mas não substitui regras de segurança, autenticação ou autorização.

## Estimativa de progresso
Aproximadamente 70% de implementação técnica global; estimativa subjetiva, não cobertura medida nem prontidão para produção. O bloqueio `FIRESTORE_ONLY_NOT_READY` deve permanecer.
