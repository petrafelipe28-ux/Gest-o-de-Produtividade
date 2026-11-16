# Segurança no Firebase Starter atual

Base e rollback: PR #15, commit 6c77324e872eb2523c5837095cb071782df34cf9. A PR #16 continua em rascunho como revisão separada. Esta proposta usa o Render, o Upstash e o SDK cliente do projeto Firestore existentes. Nenhuma alteração nas regras do Firebase faz parte da proposta.

| Incluído nesta revisão | Limite |
| --- | --- |
| Sessão assinada, cookie HttpOnly/SameSite, revogação e expiração no Redis atual | A aplicação exige Redis para autenticar. Há consultas de sessão no Redis, sem acrescentar consultas Firebase de autenticação. Medir latência e comandos no ambiente real antes de liberar. |
| Identidade da sessão, autorização de rotas, verificação de origem e limite de tentativas | Permissões se aplicam ao Express, não às APIs diretas do Firestore. Cadastro e recuperação administrativa exigem gestor autenticado. Contas válidas mantêm o hash e a senha; contas sem hash não aceitam senha arbitrária. Integrações HTTP externas precisam ser inventariadas. |
| Chave administrativa fora do bundle, autorização no backend | Preparar SESSION_SECRET, PUBLIC_APP_ORIGIN e ADMIN_MASTER_KEY no Render. Não usar segredos históricos do código como nova chave. REDIS_URL e Firebase atuais permanecem. |
| Pausas só publicam alteração em memória após gravação; produtos legados não reportam sucesso local se Firebase falhar | O lote legado de produtos continua dividido em commits; falha pode deixar parte gravada. Não reenviar às cegas. Não muda a API de confirmação de caixas da PR #15. |
| Contagens agregadas não apresentam zero quando a consulta falha; ferramentas offline de inventário e backup autenticado | O JSON da aplicação não é backup autoritativo. Comparar somente cópias completas e da mesma janela para inferir diferenças. |

A base principal, os índices Redis de bipagem, os TTLs operacionais, as fórmulas, o layout e as rotas existentes de relatório/exportação foram mantidos. A sessão usa chaves próprias, expira e não chama o Firestore para cada requisição. O reset de senha é ato administrativo explícito, não migração de credenciais.

## Permanece na PR #16

- Adaptador Admin e regras candidatas que negam o acesso direto do SDK cliente. No Starter gerenciado não é possível criar conta de serviço nem mudar IAM.
- As novas coleções para recibos/auditoria de produtos e reservas transacionais de aliases de lançamentos exigem acesso a caminhos não permitidos pelas regras atuais. A transação em si não é exclusiva do Admin; esta implementação não é compatível com as regras atuais e não serão abertas permissões para fazê-la passar.
- O recibo da PR #15 mantém proteção para reenvio da mesma confirmação. A reserva entre instâncias para confirmações distintas não está incluída. Manter uma instância até existir solução validada.
- Não transportar o código de backup ou recuperação via Admin para o serviço atual.

## Opções oficiais e riscos residuais

A documentação do Starter distingue Firebase Authentication de IAM e credenciais de serviço: https://docs.cloud.google.com/docs/starter-tier e https://firebase.google.com/docs/ai-assistance/ai-studio-integration.

Firebase Authentication com Security Rules permite autorização baseada em request.auth e papéis. É uma opção de arquitetura para estudar no emulador, mas os logins scrypt atuais e o SDK cliente do servidor não ganham identidade Firebase automaticamente. Migrar ou trocar as senhas não está autorizado; não ativar regras que exijam autenticação até validar identidade, papéis, todas as rotas e integrações. Tokens personalizados exigem assinatura de conta de serviço; não contornam a limitação Starter. Referências: https://firebase.google.com/docs/firestore/security/get-started e https://firebase.google.com/docs/auth/admin/create-custom-tokens.

App Check complementa a autenticação; não substitui regras e não resolve a autorização de operadores, gestores ou do backend. Avaliar compatibilidade do SDK, emissor e projeto, e impactos de enforcement apenas em testes. Não usar token de depuração em produção. Referência: https://firebase.google.com/docs/app-check.

O arquivo de regras atual no repositório permite acesso sem identidade em diversas coleções. Não foi verificado se essas mesmas regras estão em produção. Se estiverem, podem permitir acesso direto a dados operacionais e credenciais derivadas e contornar a autenticação do Render. Não tratar esta PR como isolamento do Firestore. Não configurar autenticação anônima como substituto de papéis, não relaxar regras e não tentar contornar IAM.

## Preparação e retorno

- Validar JSON e recuperação cifrada localmente, inventário de registros locais, leitor físico, contas representativas e integrações HTTP. Os scripts de diagnóstico do backup não fazem rede.
- Em estação autorizada, verificar formato das oito contas com `node scripts/check-production-backup.mjs backup.json`. Só o dono da conta pode confirmar login com sua senha; não enviar hashes nem senhas.
- Com o backup real preservado, preparar o Render atual para `npm ci --include=dev && npm run build` e `npm start`, NODE_ENV=production, PUBLIC_APP_ORIGIN=https://gestao-produtividade-cd.onrender.com, SESSION_SECRET aleatório de pelo menos 32 caracteres e ADMIN_MASTER_KEY apenas no servidor. Preservar REDIS_URL, o banco Firebase e os caminhos locais. Não configurar GOOGLE_APPLICATION_CREDENTIALS nem variáveis de emulador no Render. Só configurar FELIPE_DEFAULT_PASSWORD se houver um caso legítimo de bootstrap sem hash e autorização; não substituir senha válida.
- Não salvar configuração nem promover antes de autorização. Na janela assistida, comparar prontidão, latência e erros, login, busca, lote, ranking e exportação. Se falhar, reverter o deploy/configuração para 6c77324, sem limpar Redis nem sobrescrever dados novos com backup.

## Evidência local

177 testes Node.js, TypeScript e build passaram. Chromium com Redis local e o SDK cliente conectado ao emulador: login, restauração de sessão, troca de conta, logout e bloqueio administrativo. Cinco operadores confirmaram 50 caixas; cinco reenvios não duplicaram lançamentos. Ranking, histórico, almoço de 67 minutos e Excel com seis abas passaram. O backup cifrado foi restaurado no emulador com 25.000 caixas e oito contas sintéticas, conferindo conteúdo e contagens das coleções testadas.

A auditoria npm ainda sinaliza avisos na cadeia Firebase cliente / @grpc/grpc-js. Não aplicar downgrade automático nem forçar uma versão fora da faixa do SDK sem validar. A planilha usa SheetJS 0.20.3. A aprovação local não valida backup real, permissões reais, integrações externas nem latência no Render.
