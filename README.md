# CD Produtividade — continuação 04 (patch incremental)

Base: ZIP `Gest-o-Gb-codigo.zip` enviado pelo usuário. Este pacote é incremental e **não** inclui automaticamente as alterações dos pacotes 01–03.

## Mudanças
- `server/firestoreSessionStore.ts`: IDs dos documentos de rate limiting de login agora usam SHA-256 completo da chave, evitando colisões por truncamento do base64 e evitando identificadores em claro no caminho Firestore. Rejeita limites e janelas inválidos antes de acessar Firestore.
- `tests/firestore-login-rate-limit-identity.test.mjs`: duas verificações de regressão do código-fonte. **Não** substituem testes do emulador.

## Testes
`node --test tests/firestore-login-rate-limit-identity.test.mjs` — 2 aprovados.
Não executados nesta etapa: lint, build, emulador, servidor completo.

## Atenção
- A alteração do ID de rate limiting muda a chave dos contadores; implantar exige considerar o efeito sobre janelas existentes.
- FIRESTORE_ONLY_NOT_READY permanece ativo. O servidor não está pronto para iniciar em Firestore-only. Redis operacional e recuperação histórica ainda precisam ser removidos/substituídos.
- Não houve deploy ou escrita em produção.

## Aplicação
Compare o arquivo com seu checkout atual antes de copiar, pois alterações locais posteriores podem existir. Execute npm run lint, npm run build e testes do Firestore Emulator no checkout com dependências instaladas.
