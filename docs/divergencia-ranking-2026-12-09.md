# Divergência entre controle de picking e ranking — 09/12/2026

## Resultado

As três imagens mostram 518 pedidos em ambos os sistemas. O Excel informa 4.356 itens e o CD Logística informa 2.888: faltam 1.468 itens na comparação dos indicadores. O diagnóstico começou na `main` `ea34c655cbb5e0f6b37a064807998753d81a2b7a`. Durante o trabalho foi integrada a PR #23 de SharePoint; a correção foi reaplicada e testada sobre `3ff229a21d8a6a0cda1e18ca00f6c88803a614e6`, preservando essas alterações.

| Colaborador | Pedidos nas imagens | Itens Excel | Itens sistema | Diferença |
| --- | ---: | ---: | ---: | ---: |
| Claudia Valeria | 120 | 1.080 | 818 | 262 |
| Gustavo | 90 | 859 | 682 | 177 |
| Lucas Conde / Conde | 79 | 543 | 543 | 0 |
| Bruno Henrique | 80 | 480 | 480 | 0 |
| Gabriel Borges | 50 | 435 | 0 | 435 |
| Eduardo | 50 | 398 | 221 | 177 |
| Daiane Tereza | 39 | 382 | 144 | 238 |
| Gabriel Souza | 10 | 179 | 0 | 179 |
| **Total** | **518** | **4.356** | **2.888** | **1.468** |

## Causa comprovada no código e limites da evidência

`src/utils/declaredPicking0912.ts`, constante `declaredPickingRows`, contém um controle anterior de 440 pedidos e 2.888 itens. Os itens por colaborador desse controle correspondem exatamente aos valores exibidos nas imagens do sistema. Gabriel Borges tem zero itens no controle e Gabriel Souza não aparece nele.

`server/pickingProductionAdjustments.ts`, função `pickingProductionAdjustments`, usa esse controle como saldo administrativo. Ela compara os totais informados com os lançamentos elegíveis e acrescenta o saldo. Pedidos de novos lançamentos podem aumentar enquanto a quantidade informada de materiais permanece no controle antigo. Não existe uma leitura automática desta planilha Excel nessa função.

`server/ranking.ts`, função `calculateRanking`, e `server/launchSummary.ts`, função `summarizeLaunches`, consomem o mesmo saldo. `RankingRace.tsx` recebe os itens do ranking: a corrida repete a divergência de origem, não calcula uma quantidade independente.

`src/utils/parsePickingImport.ts` e `server/db.ts#importarPickingAdministrativo` recebem caixa, pedido, colaborador e eventualmente data de captação. Os itens vêm da Base Geral; quando não são confirmados, a importação autorizada grava um provisório com zero itens. Informar o total agregado de um colaborador não confirma os materiais de cada caixa nem libera provisórios para o SharePoint.

As imagens e o código comprovam um controle agregado desatualizado. Não foi acessado um export completo dos lançamentos atuais, a planilha com suas fórmulas ou o estado de produção. Portanto, não comprovam perda de registros, defeito do Redis, erro no Firestore nem a distribuição individual dos 1.468 itens. A classificação de cada registro real como parte do controle ou bipagem adicional ainda deve ser conferida em modo somente leitura.

## Correção preparada

1. Registrar os números da imagem mais recente em `currentPickingRows`, preservando o controle original de 440/2.888 como histórico separado. Ranking e resumo passam a usar a mesma revisão atualizada: 518/4.356.
2. Reconhecer também os marcadores administrativos das caixas adicionais de Gabriel Borges. A lista legada de 40 caixas continua reconhecida. A revisão para 50 pedidos não pode somar essas dez importações novamente como se fossem produção externa.
3. Ignorar materiais de um lançamento ainda marcado `pedidoPendente` tanto no saldo quanto no resumo, em conformidade com o ranking. Antes o resumo podia somar uma quantidade residual que o ranking ignorava.
4. Completar a tipagem opcional `BatchItem.pedidoPendente`, já usada na renderização da fila; a `main` original falhava em TypeScript nesse acesso.

Os saldos continuam separados em `saldoInformado`. Não foram alterados lançamentos, quantidades por caixa, IDs, datas, senhas, regras, chaves Redis, filas SharePoint, aparência ou fórmula de pontuação. A conferência posterior dos materiais individuais reduz o saldo correspondente; não soma o controle novamente. Quantidades confirmadas acima do informado são preservadas. Bipagens reais fora do controle continuam adicionais.

Esta é uma reconciliação do controle informado de 09/12, não uma integração automática com qualquer edição futura do Excel. O controle histórico separado da API permanece identificado como o controle original de 440/2.888.

## Efeito sobre desempenho/classificação

A fórmula atual foi mantida: 50% itens normalizados + 30% pedidos normalizados + 20% itens por pedido normalizados. Corrigir os itens altera automaticamente os percentuais, posições e classificações. Por exemplo, 179 itens em 10 pedidos de Gabriel Souza correspondem a 17,9 itens/pedido, que passam a ser a referência dessa parcela. Não se deve congelar os percentuais da captura anterior após corrigir a entrada.

## Verificação executada

Ambiente local Node.js v24.22.3, dados fictícios e dependências do lockfile. Nenhuma conexão ou gravação operacional foi executada.

- `npm ci --include=dev --no-audit --no-fund`: aprovado.
- Grupo focado de seis arquivos (resumo, controle atualizado, diagnóstico, importação, reconciliação retroativa e produção): **44 testes aprovados, zero falhas**.
- **9 testes novos**: soma/diferenças da imagem; 518 importações sem duplicação; 10 caixas adicionais de Borges; substituição do saldo por materiais confirmados; novas bipagens fora do controle; pendências com quantidade residual; outra data de captação; privacidade/imutabilidade do diagnóstico; recusa de JSON inválido.
- `npm run lint` (TypeScript): aprovado após o ajuste de tipagem.
- `NODE_ENV=production npm run build`: aprovado. O Vite mantém um aviso de tamanho do bundle, sem impedir a compilação.
- Suíte completa `node --test tests/*.test.mjs`: **245 testes, 220 aprovados, 25 falhas**. Não foi declarada aprovação integral.
- Comparação independente com os arquivos originais da mesma `main`: **236 testes, 211 aprovados, as mesmas 25 falhas, pelos mesmos nomes**. Não surgiu falha adicional no grupo comum. Entre as limitações estão fixtures que procuram assinaturas antigas de métodos, importação ESM de dependências CommonJS no harness e um teste que exige histórico Git não disponível na cópia local. Essas falhas não foram mascaradas nem corrigidas por alterações operacionais fora do escopo.

## Conferência segura antes de publicar

Foi incluído `scripts/diagnosticar-ranking-0912.mjs`. Executar na cópia do projeto com um JSON operacional existente que contenha os lançamentos de 09/12 e os separadores:

```sh
node scripts/diagnosticar-ranking-0912.mjs caminho/backup.json
```

O script lê o arquivo local e importa somente funções puras de cálculo. Não importa `db.ts`, não consulta Firebase/Redis, não lê credenciais e não altera o JSON. Exibe somente contagens por colaborador, materiais confirmados/provisórios e a simulação dos totais corrigidos. Não imprime contas, hashes, salts, códigos de caixa, pedidos ou IDs.

Se `coincideComControle` for falso, conferir os agregados antes de publicar: pode haver uma importação sem os marcadores esperados, cadastro divergente ou bipagem posterior ao controle. **Não forçar 518/4.356 apagando, editando ou importando registros.** Um export posterior pode legitimamente conter produção adicional.

## Publicação e limites

Alteração preparada em branch separada e PR em rascunho. Não foi feito merge, deploy, limpeza de cache ou mudança em produção. Para uma garantia sobre a execução real, ainda é necessário conferir o resultado somente leitura com os lançamentos atuais e, após autorização de publicação, verificar ranking, resumo e corrida no Render. Os testes locais comprovam o comportamento dos cálculos nos cenários cobertos, não o estado atual do banco.
