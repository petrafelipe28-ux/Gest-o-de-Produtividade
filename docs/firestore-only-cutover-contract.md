# Contrato de finalização segura — Firestore-only

Estado: **proposta técnica não ativável**. Somente emulador/sintético nesta branch. Nenhuma captura real ou mudança de produção foi autorizada.

## Diagnóstico de engenharia

O staging de 42.143 caixas/57 partes foi exercitado, mas as partes da origem `_migration_compact_caixas` podem mudar entre duas transações independentes. Comparar manifestos, checksums e duas passagens identifica somente algumas corridas; **não garante um snapshot atômico** nem detecta ida-e-volta (ABA) entre leituras. Firestore Admin SDK e credenciais privilegiadas podem contornar regras de segurança; regras de clientes não bastam para tornar imutável uma origem escrita por servidores. Por isso `publishBoxCandidateScalable` não escreve o manifesto canônico, certificado de migração nem ponteiro de autoridade.

## Garantias obrigatórias antes de qualquer finalizador

1. **Fronteira de writers enumerada**: inventariar todas as origens de mutação (scripts, serviços, credenciais, jobs, console e importadores). Não presumir que todos respeitam um marcador lógico.
2. **Congelamento efetivo e demonstrável**: impedir escrita no conjunto-fonte durante a janela de auditoria/finalização por controle externo e verificável de permissões/IAM e suspensão de writers, ou usar um snapshot imutável com semântica comprovada de geração. Documentar como são tratadas credenciais administrativas que contornam regras.
3. **Identidade da geração**: vincular manifesto, todas as partes, índices, contagens, revisões e checksum integral a uma geração única e imutável. Não aceitar somente uma dupla leitura, checksum de arquivos mutáveis nem flag fornecida por caller como prova.
4. **Transição transacional de autoridade**: criar um certificado com assinatura/validação de prova e, na mesma transação, alterar um único ponteiro de geração sob CAS. O leitor deve ignorar qualquer parte ou manifesto staged sem ponteiro/certificado válido.
5. **Idempotência e reversão**: reexecução só pode aceitar os mesmos bytes e geração; conflitos devem falhar fechados. Rollback troca o ponteiro para geração anterior comprovada, nunca apaga histórico; rotas de escrita continuam fechadas até revalidação.
6. **Testes adversariais**: mutation-before, mutation-during, mutation-after, ABA, stale pointer, falha depois de criar partes, source deletion, writer sem fence, crashes entre commits, duas finalizações concorrentes, falta de partes e corrupção; confirmar invariantes também com Firestore Emulator.
7. **Reconciliação de todas as fontes**: histórico `_migration_operational_archive`, supervisores, credenciais, Auth externo, métricas, reinícios, intervalos, lançamentos, tombstones, índices, recibos, outbox e caixas em auditoria read-only, incluindo chaves reais e hashes de identidade. Um relatório de contagem não prova equivalência.
8. **Aprovação independente**: solicitar autorização própria para auditoria real e outra para cutover/deploy. Arquivar evidências do CI, snapshots antes/depois, rollback ensaiado e aprovações. Manter `FIRESTORE_ONLY_NOT_READY` e `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY` enquanto faltar qualquer requisito.

## Critérios de saída por prioridade

- **P7 bootstrap**: inicializar a implementação real no Firestore Emulator com todas as coleções persistidas, candidata reconciliada e supervisores completos, forçando falhas com origem parcial e concorrência. Testes isolados de componentes não substituem o boot da aplicação.
- **P8 identidade**: validar todas as contas contra a fonte de identidade autorizada, sem recriar, apagar ou alterar credenciais. As duas leituras implementadas detectam mudanças visíveis, não garantem revisão atômica.
- **P9 arquivo operacional**: o leitor criptografado verifica o manifesto e partes em duas passagens; `auditEncryptedArchive` autentica, recompõe histórico sintético e compara seis categorias. Faltam prova de origem real, revisão congelada, categorias adicionais e conciliação completa.
- **P10 imutabilidade**: nenhum finalizador escalável pode ser promovido antes de demonstrar um congelamento efetivo ou uma fonte imutável externamente garantida. Staging continua não canônico.
- **P11/P12 auditoria real e ativação**: requerem aprovações explícitas separadas; não executadas.

## Retorno seguro

Ao ocorrer qualquer divergência, recusar startup/cutover, preservar a geração anterior e os dados staged para investigação, registrar **apenas contagens e códigos de erro**, não hashes de senha, identificadores privados nem registros. Não executar delete, merge na main ou deploy como resposta automática.

**Significado do percentual do diário:** 6/12 itens concluídos continuam 50% de engenharia, não 50% de dados reais migrados e não prontidão de produção.
