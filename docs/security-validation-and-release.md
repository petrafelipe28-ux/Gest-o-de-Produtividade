# Validação da etapa crítica e condições de publicação

A versão protegida está na cópia isolada. Nenhuma mudança desta etapa foi enviada à main, ao Render ou ao Firebase de produção. Nenhuma conta, credencial ou dado real foi modificado. A verificação do Render foi somente GET da rota pública.

| Evidência | Resultado |
| --- | --- |
| Suíte local, TypeScript e build | 194 testes Node.js, 5 testes Lua, compilação e tipos aprovados. |
| Firestore Admin e regras candidatas | Emulador local: cliente direto recebeu 403 em leitura e escrita; o servidor Admin gravou e leu corretamente. |
| Autenticação | Servidor compilado com Firestore emulado e Redis real local: login com senha sintética no formato scrypt já utilizado, cookie HttpOnly/SameSite, sessão, bloqueio do download para operador e revogação no logout. |
| Navegador | Chromium headless: login pela tela, recarga com sessão, autorização negada para download administrativo, troca de conta, logout pela interface, novo login e navegação até o ranking. |
| Concorrência | Transações concorrentes com IDs distintos não duplicaram código equivalente; cinco reenvios de produtos registraram apenas um lote. A edição com código ocupado foi recusada e a troca de código liberou o anterior. |
| Recuperação | Backup sintético restaurado em outra instância vazia do emulador, com comparação de IDs, conteúdo e contagens das coleções testadas, incluindo 25.000 caixas, contas, lançamentos, recibos e auditoria. O snapshot Redis foi recomposto, o servidor reiniciou e respondeu pronto. |
| Fluxo operacional | Cinco usuários, 50 caixas e cinco reenvios sem duplicidade. Ranking, histórico, almoço de 67 minutos e exportação das seis abas passaram. Medição local validada: 401–706 ms para confirmações concorrentes em um servidor. |
| Render atual | /api/ready devolveu HTTP 200 e JSON com status ready. A PR #15 está integrada; a resposta comprova o contrato da rota, não expõe o SHA publicado. |

O SDK Firebase cliente sem consumidores foi removido. SheetJS foi atualizado para 0.20.3 via distribuição oficial e a instalação foi registrada em package-lock.json. A auditoria npm do lock final retornou zero alertas conhecidos na data do teste. Para instalar as mesmas versões testadas, use `npm ci`.

## Como reproduzir

1. Instale dependências e execute `npm run build`.
2. Disponibilize o emulador Firestore e o Redis locais. Passe seus caminhos pelas variáveis `FIRESTORE_EMULATOR_JAR` e `REDIS_SERVER_BIN` (e `REDIS_LIB_PATH`, se necessário).
3. Execute `HTTP_ONLY=1 bash scripts/validate-isolated.sh`. O script exige portas locais desocupadas e gera uma configuração sintética nova sob .validation, sem copiar o arquivo de configuração real.
4. Em ambiente com Chromium funcional, execute sem HTTP_ONLY. Use CHROMIUM_PATH e PLAYWRIGHT_MODULE caso necessário.

Para promover com a infraestrutura existente, consulte o [roteiro de validação local e publicação no Render atual](homologacao-render.md).

## Condições restantes para publicação

- O navegador headless passou para login, recarga, logout e ranking. Repetir com o leitor físico em estação local e conferir desbloqueio e reconexão durante a janela assistida.
- Confirmar com contas representativas durante a validação assistida autorizada (hashes e senhas existentes) e verificar papéis/recuperação autorizada. Não solicitar nem copiar senhas reais para este ambiente.
- Preparar as variáveis de sessão, origem, Redis atual e credenciais Admin para a janela autorizada no Render atual. Validar proxy Render e TLS do Upstash, bem como permissão do Firebase Admin no banco correto. Conferir o SHA da versão ativa no painel Render.
- A reserva transacional protege novos lançamentos e edições que passam pela API protegida. Antes de operação com múltiplas instâncias, verificar cobertura do histórico anterior e coerência de publicação dos caches. Esta rodada validou concorrência no Firestore e cinco operadores em um servidor, não dois servidores Render em produção. Manter implantação inicial com uma instância.
- Verificar integrações externas legadas antes de exigir a chave na rota de lotes de produtos. Inventariar registros que só existam em backups locais sem migrar automaticamente.
- A restauração local parte de um arquivo cifrado e rejeita adulteração, senha incorreta e sobrescrita. O ensaio de recuperação é sintético e verifica as coleções listadas no teste. O JSON legado da interface não é backup completo do Firestore. Para produção, validar backup protegido e restaurar primeiro em outro banco, conforme https://firebase.google.com/docs/firestore/backups?hl=pt-br. Não disparar varredura, importação, alteração de regras ou custo em produção nesta etapa.
- Revisar alertas do Render/Upstash/Firebase e inventário de dependências; acompanhar novos avisos de dependências e medir a latência durante a janela assistida.

## Publicação e rollback

Somente após as condições acima e autorização explícita: preparar branch revisável e promover o mesmo commit validado localmente. Validar primeiro a aplicação com Admin e sessão, confirmar prontidão, login, primeira bipagem, lote e exportação. Aplicar regras restritivas somente após confirmar que todas as integrações deixaram de depender de acesso direto. Durante a implantação, comparar contagens e acompanhar erros e latência sem gerar leituras em massa.

Se houver regressão, interromper a promoção e reverter aplicação/configuração para a versão previamente validada. Depois de restringir regras, a versão anterior baseada no SDK cliente pode não funcionar: manter uma versão de contingência compatível com Admin ou reavaliar regras separadamente. Nunca restaurar backup antigo por cima dos registros novos como mecanismo de rollback.
