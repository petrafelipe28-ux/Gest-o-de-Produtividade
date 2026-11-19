# Liberação operacional do CD Logística

Esta revisão pertence exclusivamente ao Gest-o-Gb. O Rota Livre Entregas não faz parte dela. Testes locais usam dados fictícios e o projeto `demo-cd-validation`. Passar em testes não confirma que as mesmas configurações estão publicadas no Render/Firebase.

## Proteções implementadas nesta revisão

- Atualização das dependências vulneráveis com lockfile e override do gRPC utilizado pelo Firebase. Não usar `npm audit fix --force`, que sugere uma mudança incompatível de versão do Firebase.
- A fila de bipagem múltipla é salva sincronamente no armazenamento do Chrome, separada pelo ID da conta. Guarda caixas, observações, separador, consultas interrompidas e o conteúdo exato de uma confirmação cuja resposta se perdeu.
- Um bloqueio do navegador impede duas abas da mesma conta de alterarem a fila simultaneamente. Uma consulta concluída depois da troca de conta não entra na fila da nova conta.
- Confirmações conservam seu identificador após fechar a aba. O servidor continua responsável por recusar duplicidades e recuperar recibos já emitidos.
- Falhas de armazenamento local bloqueiam novas bipagens e confirmações. A fila existente fica visível; liberar espaço e tentar salvar novamente não descarta os itens.
- Backup administrativo criptografado com inventário de 14 coleções, IDs e hashes. Preserva timestamps com nanossegundos, mapas, listas, referências, coordenadas, bytes e números especiais. Nunca exporta JSON sem criptografia para disco.
- Restauração de ensaio recusa produção e destino não vazio, valida todos os documentos antes da primeira escrita e compara os hashes depois da recuperação. A retomada após falha parcial exige outro emulador vazio; não repetir sobre o destino parcial.
- Envio do arquivo criptografado para um fluxo exclusivo no Power Automate, com nome determinístico, sem seguir redirecionamentos e exigindo recibo de gravação. HTTP 202 não conta como backup recebido.

A fila local não é backup remoto: apagar dados do navegador, trocar de computador ou perder o disco pode perder caixas ainda não confirmadas. Observe o resultado de cada consulta e confirme os lotes. O formulário de bipagem única conserva o identificador da tentativa, mas seu preenchimento não é restaurado como a fila múltipla.

## Validação isolada reproduzível

`npm ci`, `npm test`, `npm run lint`, `npm run build` e `npm audit` cobrem as verificações locais. Não executar os testes com variáveis de produção. O validador `scripts/validate-starter-identity.sh` exige Java, o JAR oficial do Firestore, Firebase Tools, Redis e Playwright/Chromium instalados em ambiente de desenvolvimento; aceita os caminhos por variáveis. Não instala programas no Windows do operador.

O validador prepara somente serviços locais nas portas 18082, 19099, 16382 e 18382 e recusa reaproveitar processos existentes. Confere autenticação, negação a usuários não autorizados, inicialização segura, backup/restauração de 30 mil caixas, telas no Chrome, cinco operadores simultâneos e repetição de confirmações. Também testa fechar/reabrir a aba, isolamento das contas e resposta perdida após a gravação do lote.

## Resultados desta revisão em 18/11/2026

- 216 testes passaram; TypeScript e build passaram; auditoria de dependências sem vulnerabilidades conhecidas.
- Backup criptografado e restauração em destino vazio: 14 coleções e 30.000 caixas fictícias, com inventário e hashes conferidos. Algumas coleções do cenário estavam vazias; isso não substitui o ensaio de uma cópia completa de produção.
- Cinco operadores simultâneos confirmaram 50 caixas; cinco reenvios conservaram os mesmos registros. O teste ocorreu junto de uma exportação Excel de 30.000 caixas. As primeiras confirmações locais ficaram entre 757 e 1.138 ms e a exportação em 2.618 ms; não são garantias para os recursos, dados ou rede do Render.
- No Chrome, passaram login/logout, troca de conta, ranking, acesso ao painel SharePoint somente pelo gestor e recuperação da fila após fechar a aba. Também passaram o bloqueio entre abas da mesma conta, consultas interrompidas e a repetição do mesmo recibo após o servidor gravar e a resposta se perder.
- Pausas, encerramento/reabertura de atividade, alterações de produtos, importação e exclusão sem reaparecimento da caixa no índice Redis passaram no ambiente isolado.

## OneDrive/SharePoint: configuração ainda necessária

A integração já existente envia eventos/bipagens para uma lista. Ela **não é um backup completo**; sua fila em arquivo local também pode se perder em uma substituição de instância do Render. Não tratar essa lista como proteção de todas as coleções.

Usar um **fluxo de backup separado** e uma pasta privada de acesso restrito aos responsáveis pela recuperação. Usar somente a licença que a empresa já possui; gatilhos HTTP do Power Automate podem exigir licença específica. Esta revisão não contrata nem ativa serviços pagos.

No Power Automate:

1. Abrir o ambiente da empresa e criar um fluxo com o gatilho **Quando uma solicitação HTTP for recebida**, caso a licença já permita.
2. Definir os campos `type`, `filename`, `bytes`, `sha256`, `contentBase64`. Aceitar somente `type = CD_LOGISTICA_ENCRYPTED_BACKUP_V1` e nome no formato `cd-logistica-<sha256>.enc`.
3. Converter `contentBase64` com `base64ToBinary(...)` e usar **Criar arquivo** no OneDrive for Business ou SharePoint, dentro da pasta exclusiva de backup. Tratar reenvio do mesmo nome sem criar outra versão ou sobrescrever conteúdo diferente. Em reenvios, verificar o arquivo que já existe antes de emitir novo recibo.
4. Ler os metadados do arquivo criado e conferir seu tamanho. **Somente depois da gravação**, responder HTTP 201 com `{ "stored": true, "filename": "...", "bytes": 123, "sha256": "..." }`. Os valores devem corresponder à solicitação; `bytes` deve corresponder ao tamanho armazenado. Não emitir recibo no tratamento de erro.
5. Desabilitar a exposição do conteúdo de entrada/saída no histórico do fluxo usando as opções de segurança disponíveis. A URL do gatilho é segredo: configurar apenas no ambiente administrativo, nunca no código, em planilhas ou no chat.
6. Baixar uma cópia do `.enc` armazenado e comparar seu SHA-256 com o recibo; em ambiente isolado, descriptografar e ensaiar a restauração. O recibo é a declaração do fluxo; sozinho não comprova uma verificação independente dos bytes guardados.

No ambiente administrativo confiável, configurar:

- `CD_BACKUP_PASSPHRASE`: frase exclusiva de pelo menos 24 caracteres, guardada também em cofre separado do Render e da pasta de backup. Perdê-la torna a recuperação impossível.
- `CD_BACKUP_WEBHOOK_URL`: URL secreta do novo fluxo de backup.
- Identidade Firebase técnica já utilizada pelo servidor. Nunca reutilizar credenciais pessoais dos operadores.

Procedimento do responsável técnico, fora do computador dos operadores:

1. Suspender **todas** as gravações operacionais durante a captura, incluindo importações, alterações e outros clientes Firebase. O exportador não ativa manutenção nem cria um snapshot transacional global. Apenas marcar uma variável não suspende usuários ou outros clientes.
2. Definir `CD_BACKUP_MAINTENANCE_CONFIRMED=true`; para ler a nuvem também é obrigatório `CD_BACKUP_ALLOW_PRODUCTION_READ=true`.
3. Usar `npm run backup:firestore -- /diretorio-privado-fora-do-projeto/copia-inédita.enc`. O diretório deve existir, ter permissões privadas (0700) e permitir links físicos no mesmo sistema de arquivos. O exportador publica o arquivo completo com permissão 0600 e recusa um destino existente. Usar um diretório fora da pasta da aplicação, do Git e de qualquer pasta pública.
4. Usar `npm run backup:upload -- /diretorio-privado-fora-do-projeto/copia-inédita.enc` com `CD_BACKUP_PASSPHRASE` e `CD_BACKUP_WEBHOOK_URL` no ambiente administrativo. O uploader verifica a autenticação criptográfica antes do envio e aceita até 50 MiB antes da codificação base64. Em falha ou ausência de recibo, preserve a cópia e reenvie o mesmo arquivo. Se o tamanho ultrapassar o limite, dimensione um destino autorizado antes da captura seguinte.
5. Registrar data e recibo, conferir o arquivo no destino e liberar a operação. Depois da janela, remover as variáveis de confirmação/produção do ambiente usado pelo procedimento.

A captura pagina as coleções e compara contagens antes/depois; alterações que mantêm a mesma contagem não são detectadas. Por isso a suspensão de gravações é obrigatória. O exportador consulta todas as coleções utilizadas pelo aplicativo, incluindo configurações, auditoria e snapshots; não é um exportador genérico de qualquer subcoleção que terceiros venham a criar no Firebase.

### Restaurar a cópia baixada em um ensaio

Preparar um diretório de execução separado com o projeto `demo-cd-validation`, Auth em `127.0.0.1:19099`, Firestore em `127.0.0.1:18082` e as regras candidatas com um UID fictício. Provisionar no Auth emulado apenas a conta técnica fictícia, manter o Firestore vazio e configurar `FIRESTORE_BACKEND_*` para o emulador. O validador `scripts/validate-starter-identity.sh` exemplifica esse ambiente. Na execução isolada, usar o comando `backup:restore:emulator` com o caminho absoluto do arquivo `.enc` baixado e `CD_BACKUP_PASSPHRASE` no ambiente. O script deve executar com `firebase-applet-config.json` do projeto de ensaio como configuração no diretório corrente. Se o diretório de execução estiver fora do checkout, invocar `node --import /checkout/node_modules/tsx/dist/loader.mjs /checkout/scripts/restore-firestore-backup.ts /diretorio-privado/copia.enc` a partir dele.

O recibo `emulator_restore_verified` informa a contagem por coleção depois da validação dos hashes. Se o ensaio falhar após uma gravação parcial, conservar o arquivo e criar um novo destino vazio para repetir.

Ainda é necessário definir janela de manutenção, frequência, retenção, responsável, espaço e alertas de falha e configurar um agendador adequado. **Nenhum agendamento ou backup de produção foi ativado por esta revisão.** O processo pode usar memória, leituras e armazenamento; conferir as cotas antes da primeira captura real.

## Critérios obrigatórios antes de chamar de liberado

| Item | Evidência exigida em produção |
| --- | --- |
| Versão publicada | Commit do deploy do Render corresponde ao commit aprovado; `/api/health` e `/api/ready` respondem 200. |
| Instâncias | Uma única instância da aplicação. A proteção de duplicidades canônicas entre recibos diferentes ainda depende do processo único; não ativar escalonamento horizontal. Cinco operadores podem usar essa mesma instância. |
| Firebase | Identidade técnica conferida, token renovado, regras efetivamente publicadas restritas ao UID correto; anônimos/contas comuns recusados. Não publicar o UID fictício do emulador. |
| Redis | Conexão, disponibilidade, cotas e retenção verificadas; sessões e cópias recuperáveis. |
| Backup externo | Primeiro arquivo confirmado na pasta da empresa, hash conferido após download e restauração ensaiada. Agendamento e alerta de falha configurados. |
| Segredos | Variáveis apenas nos serviços apropriados; chaves antigas que passaram pelo histórico devem ser rotacionadas. Não imprimir segredos em logs. |
| Cinco operadores | Ensaiar o fluxo autorizado no ambiente de homologação, com os dispositivos e leitores que serão usados, incluindo conexão ruim e retomada. |
| Acesso e relatórios | Conferir permissões de gestor/operador, importação, pausas, ranking, fechamento de atividade e relatórios no ambiente hospedado. |
| Recuperação e suporte | Definir responsável, tempo tolerado de indisponibilidade, perda máxima aceitável, retenção e procedimento de rollback. |

As regras permissivas legadas em `firestore.rules` não comprovam as regras publicadas. A migração é separada: primeiro conferir a identidade já configurada no Render, testar renovação/reinício e recuperar dados; depois gerar e revisar as regras com `scripts/render-backend-rules.mjs` e o UID técnico real. Não substituir regras publicadas antes dessa validação. Consultar `docs/render-identidade-tecnica.md`.

## Próxima ação do proprietário

Conectar as contas corretas do Render e Firebase para conferir o serviço `gestao-produtividade-cd` e seu banco. No Render: painel → serviço → **Environment**, **Events**, **Settings** e **Scaling**. No Firebase: projeto correto → **Authentication** e **Firestore Database → Rules**. Não enviar valores secretos no chat. A pasta/fluxo do OneDrive/SharePoint da empresa precisa ser provisionada pelo responsável Microsoft. Essas verificações não podem ser substituídas pelo endereço público da página de login.
