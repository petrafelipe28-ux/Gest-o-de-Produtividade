# Relatório Firestore-only — pacote 19 (28/12/2026)

## Estimativa de progresso: 55% (avaliação técnica, não cobertura automatizada)

O progresso é estimado por implementação dos fluxos e testes disponíveis. **Prontidão para produção: não validada.** `FIRESTORE_ONLY_NOT_READY` permanece.

| Área | Estimativa | Evidência / pendência |
| --- | ---: | --- |
| Inicialização, autenticação e sessão | 65% | Bootstrap e sessão existem; fluxo completo no emulador pendente |
| Separadores e tempos ociosos | 75% | Escritas integradas, sem validação E2E |
| Confirmações de lançamentos | 65% | Transação + recibos + integração inicial; concorrência multi-instância pendente |
| Demais alterações de lançamentos | 15% | Bloqueios de segurança, CRUD incompleto |
| Caixas e reinícios | 20% | Recuperação inicial; gravações incompletas |
| Tempos de operação | 55% | Fluxos individuais; cobertura integral pendente |
| Particionamento/escala | 5% | Documento único por coleção, limite 700 KB |
| Retirada de Redis e validação de produção | 15% | Dependências legadas e testes E2E pendentes |

## Alteração desta rodada

`server/firestoreOperationalRepository.ts`: recibos de confirmação corrompidos, duplicados, sem resposta ou com fingerprint inválido agora falham de forma explícita (`FIRESTORE_OPERATIONAL_CORRUPT_RECEIPTS`) antes de autorizar replay ou escrita. Novo teste de regressão.

## Testes executados

- Cinco arquivos direcionados: **24 aprovados, 0 falhas**, com `node --experimental-strip-types --test`.
- Suíte ampla (`tests/*.test.mjs`): **212 testes, 146 aprovados, 65 falhas, 1 ignorado**. Muitas falhas têm `ERR_MODULE_NOT_FOUND` porque `node_modules` não está instalado. Esses resultados NÃO demonstram aprovação da suíte nem que todas as 65 falhas sejam somente dependências.
- Firestore Emulator: não executado nesta rodada.
- `npm run lint` / `npm run build`: não executados por falta de dependências.

## Prioridades antes de remover o bloqueio

1. Instalar dependências e executar lint/build e suíte completa, investigar cada falha.
2. Rodar Firestore Emulator com cenários de replay, conflito e falha de conexão, incluindo duas instâncias.
3. Concluir gravações de caixas, reinícios e demais mutações de lançamentos.
4. Particionar coleções e recibos preservando transações e índices.
5. Auditar e retirar caminhos Redis restantes, validar autorização e regras de segurança.
6. Exercitar bootstrap, login, CRUD, reinício, recuperação e limites com dados sintéticos.

Nenhuma operação em produção foi executada.
