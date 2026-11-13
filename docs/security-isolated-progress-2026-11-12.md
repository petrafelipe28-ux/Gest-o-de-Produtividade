# Etapa crítica isolada — 12/11/2026

Status: implementação em desenvolvimento, NÃO aprovada para produção. Nenhuma publicação, alteração de regras de produção, rotação de credenciais ou escrita em dados reais realizada nesta etapa.

## Implementação na cópia isolada

- Sessões aleatórias assinadas, armazenadas no Redis, cookie HttpOnly/SameSite, Secure em produção, inatividade de 20 minutos e duração máxima de 12 horas.
- Revogação no logout, invalidação por mudança da versão das credenciais e proteção contra reativação concorrente de sessão revogada.
- Middleware anterior às rotas, autenticação de leituras, checagem de origem nas escritas, autorização por hierarquia e substituição de identificadores de autoria enviados pelo cliente.
- Correção do cadastro que classificava o cargo omitido diferentemente do cargo efetivamente criado.
- Segredos administrativos obtidos pelo servidor a partir do ambiente. Chave fixa removida da interface; validação administrativa encaminhada ao servidor.
- Atividade real renova a sessão com limitação de frequência; GETs de atualização não renovam a inatividade. Streams SSE revalidados a cada 20 segundos.
- Adaptador experimental Firebase Admin para conservar os pontos de chamada existentes, com projectId explícito.
- Regras restritivas apenas em security/firestore.rules.candidate, sem substituir nem publicar regras de produção.
- Layout e fórmulas operacionais não foram alterados intencionalmente.

## Verificações executadas

- 172 testes automatizados aprovados, zero falhas na última execução.
- TypeScript: aprovado.
- Build de frontend e backend: aprovado; permanece aviso de tamanho de bundle.
- Novos testes: assinatura adulterada, revogação, mudança de senha, expiração, atividade, concorrência com revogação, registros inválidos, falha de armazenamento, cookies, acesso anônimo, identidade falsificada, origem indevida, permissões e cadastro com cargo omitido.
- Testes existentes de exportação incluem massa sintética de 50 mil caixas e seis abas. Isso NÃO equivale a teste de 50 mil caixas em produção nem a teste de bipagem concorrente real.
- Mocks de Firestore atualizados para a nova fronteira do adaptador. Não constituem validação do SDK Admin contra o Firestore real/emulador.

## Verificação pública do Render

GET https://gestao-produtividade-cd.onrender.com/api/ready retornou HTTP 200 com Content-Type text/html e o HTML da aplicação. Não confirmou o contrato JSON de prontidão. Não foi possível confirmar a publicação efetiva da PR #15 no serviço a partir dessa resposta.

## Bloqueios de publicação e trabalho pendente

1. Finalizar e testar integralmente a restauração de sessão na interface, recuperação de contas, fluxos de elevação e compatibilidade das permissões de todas as rotas. O código atual é rascunho integrado, não release candidate.
2. Validar regras e adaptador no emulador/ambiente isolado com credenciais próprias. Preparar PUBLIC_APP_ORIGIN, SESSION_SECRET, ADMIN_MASTER_KEY e identidade Admin do ambiente de testes sem expor valores.
3. Confirmar compatibilidade de contas antigas com hashes existentes. Somente credenciais sintéticas foram testadas; contas reais não foram acessadas nem modificadas.
4. Auditar operações legadas que retornam sucesso local quando o Firestore falha; fechar duplicidades entre instâncias distintas e revisar cobertura de autoria/auditoria durável.
5. Testar restauração de backup, interrupção de confirmação, reconexão, perda de resposta e carga representativa de bipagem com margem de usuários. Não testar destrutivamente na produção.
6. Rever custo de leituras Redis por sessão e limitação de tentativas atrás do proxy Render. Sessões são verificadas por requisição e streams periodicamente.
7. Revisão de dependências, análise de segurança completa e prova de ausência de segredos no bundle ainda necessárias.
8. Confirmar commit publicado e contrato /api/ready no Render antes de usar prontidão como evidência.

## Plano seguro de publicação

Preparar branch/PR revisável; concluir testes acima em ambiente separado; validar login com a mesma senha, bipagem, lotes, ranking, almoço, pausas, históricos e exportações; registrar evidências; solicitar autorização explícita para produção. A branch crítica ainda não foi publicada nesta rodada.

Publicar servidor e configuração compatíveis antes de restringir acesso cliente do Firebase, com sequência ensaiada no ambiente isolado. Não ativar regras candidatas antecipadamente. Rollback reverte versão/configuração compatível, preservando todos os registros novos; não restaura backup antigo sobre produção. A reversão de regras exige avaliação própria para evitar reabrir acesso indevido.
