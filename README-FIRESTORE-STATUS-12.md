# Firestore-only — pacote 12

Integração inicial das quatro operações de separadores (criar, atualizar, importar e excluir) com snapshot operacional Firestore via compare-and-swap. As revisões são recuperadas na inicialização. Gravação confirmada antes da atualização de memória; conflitos interrompem a operação. Chamadas de cache Upstash são evitadas nestes quatro fluxos em FIRESTORE_ONLY.

Limitações: outras coleções e consumidores Redis ainda não migrados; limite de 700 KB por snapshot; testes são unitários/estáticos e não substituem integração no emulador. FIRESTORE_ONLY_NOT_READY permanece ativo. Não usar em produção.
