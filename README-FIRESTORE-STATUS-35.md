# Pacote 35 — recuperação supervisionada do bloqueio de manutenção

## Implementado
- `recoverAbandonedMaintenanceFence`: exige identificação da coleção, token anterior válido, operador, justificativa e declarações explícitas de quiescência global e drenagem de operações pendentes.
- `MaintenanceFenceStore.recover`: compare-and-swap transacional no documento `_operational_manifest_maintenance/<colecao>`, com rotação de token, incremento de geração e auditoria.
- Um proprietário antigo não pode liberar ou verificar seu token após recuperação; uma segunda recuperação com token desatualizado falha.
- Quatro testes novos em `tests/firestore-manifest-lock-recovery.test.mjs`.

## Restrições importantes
- A rotina NÃO é acionada automaticamente, não usa timeout e não interrompe processos. A declaração de quiescência deve ser confirmada externamente pelo operador.
- Uma exclusão já iniciada após a verificação anterior de token não pode ser interrompida pelo simples CAS do bloqueio. É obrigatório garantir que NÃO há exclusões em voo antes de recuperar.
- O coletor permanece de uso exclusivo em janela de manutenção com leitores e escritores parados.
- Firestore Emulator real, build completo, auditoria Redis e testes ponta a ponta continuam pendentes.
- `FIRESTORE_ONLY_NOT_READY` permanece intocado; nenhuma operação em produção foi realizada.

## Estimativa
Progresso técnico aproximado: 84% (estimativa qualitativa, não prontidão para produção).
