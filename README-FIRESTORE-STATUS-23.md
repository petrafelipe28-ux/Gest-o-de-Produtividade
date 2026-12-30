# Pacote 23 — encerramento e reabertura de atividade

## Alterações
- `server/db.ts`: encerramento e reabertura no modo `FIRESTORE_ONLY` agora gravam `estados_atividade` no snapshot operacional com compare-and-swap, antes da publicação em memória.
- Fila local compartilhada para ambas as transições; não aciona o Redis nem a gravação legada de documento de atividade nesse modo.
- A fila legada de lançamentos não é utilizada para encerramento no modo fresh.
- `tests/firestore-activity-transitions-wiring.test.mjs`: quatro verificações de regressão estáticas.

## Verificação executada
- `node --experimental-strip-types --test tests/firestore-activity-transitions-wiring.test.mjs tests/firestore-operational-repository.test.mjs` — ver resultado no relatório do terminal; testes de repositório usam storage simulado, não Firestore Emulator.
- Firestore Emulator real: **não executado**; `firebase` CLI e binários de emulador não estão instalados no ambiente. Não foi alegada validação de rede, concorrência entre processos ou reinício real.

## Riscos pendentes
- O limite de 700 KB por documento permanece. Necessário particionamento.
- Concorrência entre instâncias resulta em conflito explícito; não há recuperação/retry automático.
- O modo Firestore-only continua bloqueado globalmente por `FIRESTORE_ONLY_NOT_READY`.
- Ainda faltam testes de integração com emulador real, lint/build e auditoria completa dos demais caminhos de escrita.
- Nenhum acesso a produção.
