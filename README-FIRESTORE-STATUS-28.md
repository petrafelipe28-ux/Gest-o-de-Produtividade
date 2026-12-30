# Pacote 28 — ativação controlada do manifesto v2

## Implementado
- `createFirestoreOperationalStorage` seleciona o manifesto v2 apenas para `separadores`, quando `FIRESTORE_MANIFEST_V2_SEPARADORES=true` e `FIRESTORE_ONLY=true`, com `FIREBASE_PROJECT_ID=demo-cd-validation` e `FIRESTORE_EMULATOR_HOST=127.0.0.1:18082`.
- Leitura e CAS passam pelo repositório de páginas imutáveis e manifesto transacional, mantendo as demais coleções no formato v1.
- Fail-closed quando `_operational_v1/separadores` já existe; não migra dados automaticamente.
- Bloqueia operações batch que incluam `separadores` no modo v2, evitando falsa atomicidade entre formatos.
- Testes locais: 33/33 aprovados (manifesto, partições, repositório e integração do adaptador). Sem Firestore Emulator real.

## Atenção
Esta ativação é restrita ao emulador e a instalações novas sem documento v1 de separadores. Não habilitar em produção. O limite atual de 20 páginas por publicação ainda existe. A leitura concorrente pode devolver conflito e exigir nova leitura pelo chamador. Não existe limpeza de páginas órfãs.

## Pendências críticas
- Transações multi-coleção usando manifestos v2, especialmente lançamentos, tempos, recibos e reinícios.
- Estratégia de migração/reconciliação v1→v2 sem perda de dados.
- Testes reais no Firestore Emulator com duas instâncias e falhas de rede.
- Limpeza segura de páginas órfãs, escala além de 20 páginas, validação da suíte completa, lint e build.
- Revisão das operações Redis restantes e validação de ponta a ponta.

`FIRESTORE_ONLY_NOT_READY` permanece ativo. Nenhum dado de produção foi alterado.
