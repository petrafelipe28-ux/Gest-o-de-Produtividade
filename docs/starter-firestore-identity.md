# Identidade do backend no Firebase Starter — protótipo local

Produção permanece intocada. PRs #16 e #17 continuam em rascunho. O protótipo é separado e exige os emuladores locais com projeto demo-cd-validation. O arquivo firestore.rules original não foi alterado. O candidato está em security/firestore.identity.candidate.rules e contém apenas um UID fictício.

## Arquitetura

- O Express continua verificando as senhas scrypt e usando as sessões Redis da PR #17. Nenhuma das oito contas da aplicação precisa virar conta Firebase ou mudar senha.
- O processo do Render usaria uma conta técnica **de Firebase Authentication com e-mail e senha**, distinta de conta de serviço IAM, sem token personalizado e sem Admin SDK. O SDK oficial autentica no servidor, na mesma instância Firebase usada pelo Firestore. Nenhuma senha ou token dessa conta é repassado ao navegador.
- As regras reconhecem apenas o UID autorizado e o provedor password. Estar autenticado no Firebase não é suficiente. As regras preservam validação de campos, negação padrão e as proibições existentes de exclusão de certos registros. O UID não é segredo; a credencial técnica é.
- O protótipo autentica antes da recuperação da base e verifica acesso com uma leitura pontual, sem chamadas adicionais ao Firebase por bipagem. O cache Redis e a matemática da operação não foram modificados.

## Viabilidade no projeto real

A documentação oficial da integração do AI Studio orienta configurar provedores na área Authentication do console. Isso não concede IAM nem confirma que o projeto atual permite usar Email/Password pelo Render. Conferir em modo somente leitura se Authentication → Sign-in method mostra Email/Password e se Users oferece o gerenciamento necessário. Não ativar o provedor, não criar usuários e não compartilhar chaves nesta etapa. Se o provedor ou a emissão de tokens pelo SDK não estiver disponível no projeto, o protótipo não é uma solução comprovada para produção. Não usar conta pessoal, acesso anônimo, credencial de outro projeto ou token de emulador.

Referências: https://firebase.google.com/docs/ai-assistance/ai-studio-integration , https://firebase.google.com/docs/auth/web/password-auth , https://firebase.google.com/docs/firestore/security/rules-conditions , https://firebase.google.com/docs/emulator-suite/connect_auth e https://docs.cloud.google.com/docs/starter-tier .

## Limites e etapas de validação

- O candidato replica os caminhos de dados autorizados nas regras de referência, sem abrir coleções novas. O código legado tenta gravar estados_atividade, que já cai na negação padrão da regra versionada; esse fluxo e sua persistência precisam de revisão separada.
- Recibos ou auditoria que só existem na PR #16 não são introduzidos. Revalidar cada importação, exclusão autorizada, restauração, fechamento de atividade e integração externa antes de aprovar regras.
- O usuário técnico concentra acesso aos caminhos permitidos. Comprometimento do segredo permite operações diretas dentro dessas regras. A identidade não deve ser usada por pessoas ou integrações. Planejar revogação/rotação, falhas de renovação, bloqueio de provedor, indisponibilidade de Auth, restrições de chave e impacto operacional. O sinal de prontidão do protótipo registra o sucesso inicial, não comprova renovação ao longo de horas.
- Antes de qualquer mudança real: conferir cópia recuperável, dependências de acesso direto, regras exatas e autenticação da versão candidata com credencial técnica em janela expressamente autorizada. Publicar primeiro backend autenticado com regras antigas somente se autorizado e verificar sua identidade por um procedimento controlado. As regras por UID vêm em decisão posterior.
- O rollback 6c77324 continua válido enquanto as regras antigas estiverem ativas. Depois de restringir as regras, ele não autentica no Firebase; preparar uma versão de retorno que também autentique. Não reabrir permissões públicas automaticamente e não restaurar um backup sobre dados novos.

## Reprodução local

Use Node, Java, Firestore Emulator, Redis local e Chromium/Playwright. Instale firebase-tools 15.36.0 em um diretório separado da aplicação e indique o caminho absoluto da pasta node_modules/firebase-tools em FIREBASE_TOOLS_DIR. A ferramenta de emulação não é dependência do deploy. Execute npm run lint, npm run build e scripts/validate-starter-identity.sh. O script usa as portas locais 19099 (Auth), 18082 (Firestore), 16382 (Redis) e 18382 (Express), projeto demo-cd-validation, credenciais fictícias e diretório temporário. Configure os caminhos FIRESTORE_EMULATOR_JAR, REDIS_SERVER_BIN, REDIS_LIB_PATH, CHROMIUM_PATH e PLAYWRIGHT_MODULE conforme a estação.

## Resultado local — 13/11/2026

- TypeScript, compilação e 177 testes Node.js passaram. Inicialização sem emuladores foi bloqueada.
- O mesmo candidato foi aplicado somente no emulador. Nas oito coleções solicitadas, o backend autenticado leu, gravou e excluiu fixtures; anônimos e um usuário Firebase comum não puderam ler, contar, gravar ou excluir. A regra rejeitou uma caixa com formato inválido e escrita fora das coleções permitidas.
- Chromium confirmou login com o hash existente da fixture, restauração, troca de conta, logout e permissão administrativa. O backup cifrado recuperou 25 mil caixas e oito contas fictícias, entre os conjuntos testados.
- Cinco operadores, 50 caixas e cinco reenvios passaram; confirmações locais entre 445 e 615 ms. Ranking, histórico, almoço de 67 minutos e XLSX de seis abas foram conferidos.
- O emulador não confirma o provedor do projeto real, token assinado em produção, renovação longa, cotas/latência reais nem a integridade do backup real. Não houve merge, deploy, cadastro real ou alteração de regras de produção.

## Integração preparada — configuração explícita

A versão subsequente exige projeto, ID de banco, UID e credenciais explícitos, além de autorização por variável FIRESTORE_BACKEND_ALLOW_CLOUD. A conexão real não foi executada. A verificação periódica renova a identidade perto da expiração usando o SDK, faz backoff em falhas e bloqueia novas mutações após expiração. A sondagem de documento ocorre no início ou na recuperação da identidade, não em cada bipagem. O [roteiro em duas etapas](render-identidade-tecnica.md) substitui a restrição de emulador da versão anterior para a futura implantação aprovada.
