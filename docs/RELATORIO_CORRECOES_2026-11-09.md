# Relatório de correções — 09/11/2026

## Escopo e situação

Correções preparadas sobre `f8c763ac3dc90affcf72ce18012b0dbd707e8058`. Os testes usam serviços simulados; não são confirmação de funcionamento em produção. Nenhuma caixa, lançamento ou configuração de produção foi alterada durante esta implementação. A aplicação das mudanças depende do deploy deste código.

## Correções implementadas

| Área | Mudança | Efeito no uso |
|---|---|---|
| Ranking | Cache de 15 segundos por consulta/conta; compartilha requisições iguais, invalida ao mudar lançamentos/cadastros, mantém tabela na atualização e ignora respostas de filtros antigos. Timeout de 15 segundos com opção de tentar novamente. | Reduz consultas repetidas e evita carregamento indefinido. Não garante resposta instantânea na primeira consulta nem remove latência do servidor. |
| Contador “hoje” | Endpoint de resumo conta a coleção de lançamentos carregada no servidor, em São Paulo; cabeçalho não usa a página de 50 registros. | Total completo, sem baixar toda a lista e sem uma consulta ao Firebase por atualização do contador. Se a contagem falhar, mostra “—”, não um total parcial. |
| Acesso | Cookie HttpOnly/SameSite, token opaco e sessão validada no servidor, cargos aplicados às rotas e identidade de autoria obtida da sessão. | Informar um e-mail administrativo na requisição não concede acesso. Login novamente após reinício/deploy. |
| Credenciais | Removidas chaves/senhas administrativas literais e atalhos de login. Novas senhas exigem oito caracteres. | Senhas já cadastradas continuam sendo verificadas pelo hash. Contas sem senha precisam de redefinição administrativa. |
| Confirmação administrativa | Administrador autenticado pode confirmar com a própria senha; chave opcional fica no ambiente do servidor. | Não precisa de chave embutida no navegador. Autorização temporária dura cinco minutos. |
| Edição/exclusão | Operação atômica no Firestore antes de publicar a alteração em memória; até 500 alterações por chamada. | Falha de gravação não altera silenciosamente a lista local. Resultado ambíguo bloqueia novas operações até recuperar o histórico. |
| Proteção do cache | Marca o cache antes de editar/excluir; remove a marca só após publicar a cópia confirmada. Recuperação com marca ignora snapshot antigo e substitui pela coleção canônica, inclusive vazia. | Reduz risco de exclusões reaparecerem após falha do cache e reinício. Recuperação excepcional lê os lançamentos, não a base de caixas. |
| Caixas | Consulta pontual usa o mesmo módulo SDK do Firestore; procura IDs, código e pedido, texto e número seguro. Falha de índice Redis não invalida caixa encontrada. | Só ausência confirmada retorna 404; erros continuam sem virar avulso. Diagnóstico distingue permissão, cota e indisponibilidade. |
| Separador | Remove escolha automática da primeira pessoa e exige operador ativo antes de confirmar. | Menos risco de atribuir produção à pessoa errada. |
| Histórico | Restaura proteção contra recuperação incompleta e reaproveita cache pronto no boot. Resumo diário usa o mesmo relatório de confirmações. | Evita leituras redundantes quando o histórico já foi recuperado; bloqueia publicação de histórico incompleto. |
| Exclusões de métricas | Rejeita novas datas de corte futuras e mantém proteção das exclusões anteriores. | Não restaura indiscriminadamente intervalos excluídos. |

## Como funcionará

1. Entrar com e-mail e senha cadastrada. Selecionar explicitamente o separador.
2. Bipar as caixas; o sistema consulta memória/cache e, quando necessário, faz buscas pontuais no Firebase.
3. Confirmar o lote: a transação existente e a identificação da confirmação continuam protegendo contra reenvio duplicado.
4. O cabeçalho mostra o total do dia independentemente da paginação. Revalida após alterações, ao voltar à página e a cada minuto enquanto visível.
5. Edições e exclusões só mudam a memória após confirmação do Firestore. Se a gravação tiver resultado ambíguo, um administrador deve recuperar o histórico antes de novas operações.
6. O Upstash continua como cache; expiração não apaga o Firestore. Meses de lançamentos expirados podem precisar ser relidos. Não há promessa de zero leituras.

## Acesso e implantação

- Usar HTTPS, como no domínio atual do Render.
- As sessões são locais ao processo: esta versão pressupõe uma instância do servidor. Escala horizontal exige armazenamento compartilhado de sessões e coordenação adicional das escritas.
- Sessão máxima: oito horas; expiração após vinte minutos sem chamadas à API. Consultas automáticas contam como atividade da API; o bloqueio de inatividade humana da interface continua separado.
- `ADMIN_MASTER_KEY`: opcional, configurada somente no Render, para recuperação administrativa sem sessão. Usar valor novo e forte; não inserir no GitHub nem na planilha.
- `BOOTSTRAP_ADMIN_PASSWORD`: usada somente para uma instalação sem conta administrativa persistida. Não redefine senhas existentes.
- Administradores já cadastrados usam suas senhas reais. A autorização por senha própria só funciona com sessão de nível administrativo.
- As credenciais antigas podem continuar no histórico do Git. É necessário trocar senhas/chaves anteriormente expostas; removê-las do código atual não faz rotação automaticamente.
- Antes de ampliar a equipe, validar login, consulta de caixa conhecida, lote real autorizado, edição/exclusão controlada e total do dia após o deploy. Nenhum lançamento fictício foi criado em produção para testar.

## Pendências externas e limites

- As caixas `1644857260` e `1644864614` não foram encontradas nas buscas pontuais anteriores. É necessário pedido ou arquivo de importação para localizar o cadastro original; o código não inventa os dados dessas caixas.
- O corte `30/11/2026` foi observado no Firebase em 06/11. Não foi regravado automaticamente: deve ser reconciliado com a auditoria das exclusões para não restaurar registros apagados. Sem auditoria correspondente, intervalos antigos seguem bloqueados, mesmo com produção visível.
- O 503 observado precisa ser retestado após deploy. A alteração cobre falhas concretas no caminho de consulta e melhora o diagnóstico; não comprova a causa histórica do erro de produção.
- Backup externo automático e teste de recuperação em ambiente separado dependem de destino, acesso e retenção configurados. Não foram configurados nem simulados como concluídos.
- Consumo e picos reais de Firebase/Upstash precisam dos painéis de uso. A revisão de código não mede utilização mensal ou garante capacidade para determinado número de pessoas.
- Cache preservado e marca de recuperação não substituem backup. Edições/exclusões ficam indisponíveis quando o Redis não permite registrar a proteção; lançamentos já salvos no Firestore não são apagados por isso.
- Não foi feita varredura completa das caixas, nem usado endpoint de restauração da base.

## Validação local

Verificação TypeScript, compilação de frontend/backend e suíte de regressão executadas. Testes cobrem contagem acima de 50, fuso horário, sessão, cargo, autoria forjada, logout, troca de senha, limite de tentativas, confirmação idempotente, falhas de Firestore/Redis, buscas pontuais, recuperação de exclusão com resposta perdida, cache mensal e relatórios. Consulte a descrição da PR para o resultado final e número de testes.
