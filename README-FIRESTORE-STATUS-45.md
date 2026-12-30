# Pacote 45 — build remota sem instalação no computador da empresa

Foi adicionado `.github/workflows/firestore-build-browser.yml` com disparo exclusivamente manual (`workflow_dispatch`).

O GitHub Actions executa Node 22 e `npm ci` no runner remoto, depois `npm run lint`, `npm run build`, valida `dist/server.cjs` e `dist/index.html`, publica `dist/` como artefato temporário e executa testes Node. Não configura segredos, não faz deploy e não inicia a aplicação.

## Como utilizar pelo navegador

1. Envie o conteúdo deste projeto para um repositório GitHub autorizado pela política da empresa (não use repositório público se o código for confidencial).
2. Abra a aba **Actions**, escolha **Firestore - build remota (sem instalacao local)** e clique em **Run workflow**.
3. Consulte os logs; após sucesso, baixe o artefato `cd-produtividade-build-*` na execução.

## Limitações

- O workflow foi criado e revisado localmente, mas **não foi executado no GitHub**. Portanto não há aprovação de build ou suíte integral.
- O runner requer acesso ao npm e ao CDN SheetJS (`cdn.sheetjs.com`), pois `xlsx` é dependência por URL.
- `npm run lint` pode falhar por problemas TypeScript restantes; isso será um erro real a investigar após dependências disponíveis.
- O arquivo `dist/` é um artefato de compilação, não prova de prontidão para produção.
- `FIRESTORE_ONLY_NOT_READY` deve permanecer ativo.
- Respeite as regras corporativas antes de enviar código a serviços externos.
