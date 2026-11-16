# Conta técnica no Firebase atual: preparação e publicação em duas etapas

A PR #17 não foi alterada. O candidato neste diretório usa o SDK cliente do Firebase e não precisa de conta de serviço Google. Não criar outro projeto, serviço ou instância. Não fazer deploy ou publicar regras a partir do script local.

## Etapa A — identidade com as regras atuais

Somente após definir a janela e ter autorização para cada mudança:

1. Firebase Console → projeto giga-wharf-3xfhk → Authentication → Sign-in method → Email/Password. Ative apenas o login por senha; não habilite o link por e-mail. Preserve o provedor Google. A habilitação permite contas Firebase comuns, não concede acesso ao Firestore por UID. Enquanto as regras antigas estiverem ativas, o risco de acesso direto continua.
2. Authentication → Users → Add user. Use e-mail técnico exclusivo controlado pela empresa e senha aleatória longa, guardada em gerenciador de segredos. Não use uma das oito contas de colaboradores e não cadastre essa identidade na coleção supervisores. Anote o UID gerado; não compartilhe senha, token ou URL Redis.
3. Render → serviço atual → Environment. Prepare:
   - FIRESTORE_BACKEND_EMAIL, FIRESTORE_BACKEND_PASSWORD e FIRESTORE_BACKEND_UID;
   - FIRESTORE_BACKEND_API_KEY: chave do servidor para o mesmo projeto. Não use prefixo VITE_ nem altere a chave do navegador. A falta desta variável interrompe a inicialização da versão autenticada.
   - FIRESTORE_BACKEND_PROJECT_ID=giga-wharf-3xfhk;
   - FIRESTORE_BACKEND_DATABASE_ID: ID exato do banco configurado em firebase-applet-config.json; use (default) apenas se o banco for o padrão;
   - FIRESTORE_BACKEND_ALLOW_CLOUD=true na publicação autorizada, NODE_ENV=production, PUBLIC_APP_ORIGIN com a origem HTTPS atual, SESSION_SECRET e ADMIN_MASTER_KEY no servidor;
   - manter REDIS_URL e os caminhos atuais. Não configurar emuladores nem GOOGLE_APPLICATION_CREDENTIALS.
   Use Save only para preparar sem disparar o deploy, somente na janela autorizada; outros saves podem publicar imediatamente. Confirmar auto-deploy antes de salvar ou integrar branch.
4. Publicar somente o candidato aprovado e manter as regras atuais. Inicialização exige UID correto e leitura pontual autorizada; não segue para boot anônimo se falhar. Verificar SHA, a mensagem de inicialização “Identidade técnica Firebase validada; acesso de leitura confirmado”, /api/ready e login operacional/gestor com as mesmas senhas. Conferir leitores, busca, lote/reenvio, contagens, ranking, histórico, almoço e arquivos. Verificar também importação, correções, exclusões autorizadas, fechamento/reabertura de atividade, SharePoint e rotinas de recuperação em testes adequados. Não escrever registros fictícios na produção.
5. Acompanhar por mais de uma validade de token (na prática, reservar pelo menos 90 minutos), testar um restart autorizado e confirmar que as operações continuam. O SDK renova a sessão; a verificação em segundo plano não exige novo login de operador nem consulta por bipagem. Em falha transitória, mantém o token até vencer; depois, novas mutações recebem 503 enquanto tenta recuperar. Confirmar logs, latência e cotas sem disparar contagens repetidas.

## Etapa B — regras por UID, com autorização separada

1. Só avançar após revisar o backup real recuperável, inventário, integrações diretas e resultados da etapa A. Guardar o artefato/SHA da etapa A que passou, a configuração técnica e os logs de validação. Esse é o **rollback autenticado** depois das regras. Enquanto as regras antigas vigem, 6c77324 continua sendo o retorno conhecido.
2. Gerar arquivo de revisão sem editar as regras vigentes: `node scripts/render-backend-rules.mjs UID-REAL candidato-revisado.rules`. Conferir diff, caminhos e UID; executar regras equivalentes no emulador. Este comando só escreve o arquivo indicado e se recusa a sobrescrevê-lo.
3. Após autorização explícita, aplicar somente no banco correto e confirmar backend saudável; repetir os fluxos operacionais e validar negação de acesso direto de clientes sem o UID. Se algo falhar, parar novas confirmações e retornar ao artefato autenticado da etapa A. Não voltar automaticamente a regras públicas nem importar backup antigo. Se o problema for revogação ou perda da credencial técnica, rollback de código não basta: recuperar a identidade autorizada antes de retomar operações.

## Limites conhecidos

O UID técnico dá acesso amplo aos caminhos operacionais necessários e deve ser protegido. As regras não distinguem o papel de cada colaborador, que continua autorizado no Express. A conta deve ficar fora do navegador, de integrações externas e dos logs. Monitorar Auth/Redis, não publicar com segredos em texto no repositório e planejar rotação autorizada. Não há como aprovar o rollback após restrição antes de existir um artefato autenticado comprovado no Render atual. O código existente de estados_atividade já usa caminho ausente da regra de referência: validar esse fluxo, dependentes externos e a recuperação real antes de aplicar o candidato. Backup gerenciado não foi executado.

## Evidência disponível

A versão com renovação passou em 179 testes Node.js, TypeScript, compilação e integração com Auth e Firestore emulados, Redis local e Chromium. A integração forçou renovação do token pelo SDK, recuperou o backup de 25 mil caixas fictícias em emulador vazio, reiniciou o servidor e confirmou 50 caixas de cinco operadores (447–610 ms localmente), sem duplicar nos reenvios. Passaram também ranking, histórico, almoço e as seis abas do Excel. Falhas transitórias e expiração foram exercitadas com relógio simulado. Não há evidência de renovação prolongada ou acesso no projeto real.
