# Pacote 14 — gravações de tempos ociosos

Cinco métodos de `server/db.ts` agora persistem snapshots revisionados no repositório operacional Firestore quando `FIRESTORE_ONLY=true`: iniciar, finalizar, adicionar manualmente, atualizar e excluir tempo ocioso. A fila local serializa operações concorrentes e o compare-and-swap impede sobrescrita silenciosa entre instâncias. A finalização automática chama a implementação interna para evitar deadlock de fila.

## Validação

12/12 testes direcionados passaram com Node 22 (3 testes novos de ligação estática e 9 do repositório). Não houve teste de integração com Firestore Emulator nem build/lint completo nesta etapa.

## Limitações e pendências

- A finalização automática e a criação da pausa seguinte são duas transações separadas, não uma operação atômica conjunta.
- Os snapshots ainda não são particionados; documentos maiores que 700 KB são recusados.
- Gravações de lançamentos, caixas, reinícios, tempos de operação e demais consumidores Redis precisam ser migradas e validadas.
- A aplicação permanece bloqueada por `FIRESTORE_ONLY_NOT_READY`; não usar em produção.
- Nenhuma operação em banco de produção foi executada.
