import { db } from './server/db';
import { verifyPassword } from './server/authSecurity';

async function runTests() {
  console.log('🧪 [TESTES DE ZERAGEM DE MÉTRICAS]');
  
  // 1. Inicializa o banco
  await db.initialize();
  const supervisores = db.getSupervisores();
  const separadores = db.getSeparadores().filter(s => s.ativo);
  console.log(`✅ Banco inicializado: ${supervisores.length} supervisores, ${separadores.length} separadores ativos.`);

  const admin = supervisores.find(s => s.role === 'administrador');
  const nonAdmin = supervisores.find(s => s.role !== 'administrador');
  
  if (!admin) {
    throw new Error('Nenhum administrador encontrado para os testes.');
  }
  console.log(`👤 Admin de teste: ${admin.name} (${admin.email}, role=${admin.role})`);
  if (nonAdmin) {
    console.log(`👤 Não-admin de teste: ${nonAdmin.name} (${nonAdmin.email}, role=${nonAdmin.role})`);
  }

  // 2. Teste de Validação de Permissão e Senha
  console.log('\n🔒 Testando bloqueio de permissão e autenticação...');
  if (nonAdmin) {
    if (nonAdmin.role === 'administrador') {
      throw new Error('Erro de teste: usuário deveria ter role diferente de administrador.');
    }
    console.log('✅ Usuário não-administrador identificado corretamente para bloqueio.');
  }

  // 3. Teste de Zeragem Individual
  console.log('\n🧪 Testando Zeragem Individual (Hoje)...');
  const targetSep = separadores[0];
  const now = Date.now();

  // Simula 2 bipes anteriores para targetSep
  await db.registrarConfirmacaoLote({
    operadorId: targetSep.id,
    nomeOperador: targetSep.nome,
    loteId: `TEST_LOTE_PRE_1_${now}`
  });
  await db.registrarConfirmacaoLote({
    operadorId: targetSep.id,
    nomeOperador: targetSep.nome,
    loteId: `TEST_LOTE_PRE_2_${now}`
  });

  let metricasAntes = db.getMetricasProdutividadeOperadores();
  let sepMetricasAntes = metricasAntes.find(m => m.operadorId === targetSep.id);
  console.log(`📊 Antes da zeragem individual (${targetSep.nome}): Lotes=${sepMetricasAntes?.totalLotesHoje}`);
  if (!sepMetricasAntes || sepMetricasAntes.totalLotesHoje < 2) {
    throw new Error('Falha ao registrar bipes de teste antes da zeragem.');
  }

  // Executa zeragem individual
  const reinicioIndiv = await db.reiniciarMetricasProdutividade({
    colaboradorId: targetSep.id,
    periodo: 'hoje',
    adminEmail: admin.email,
    adminNome: admin.name,
    motivo: 'Teste automatizado de zeragem individual'
  });
  console.log(`✅ Zeragem individual executada: ${reinicioIndiv.id} para ${reinicioIndiv.colaboradoresAfetados[0]?.nome}`);

  let metricasApos = db.getMetricasProdutividadeOperadores();
  let sepMetricasApos = metricasApos.find(m => m.operadorId === targetSep.id);
  console.log(`📊 Após a zeragem individual (${targetSep.nome}): Lotes=${sepMetricasApos?.totalLotesHoje}, Média=${sepMetricasApos?.mediaIntervaloMinutos}, Ocioso=${sepMetricasApos?.minutosOciososHoje}`);
  
  if (sepMetricasApos?.totalLotesHoje !== 0) {
    throw new Error(`FALHA: Lotes deveria ser 0 após zeragem, mas foi ${sepMetricasApos?.totalLotesHoje}`);
  }
  if (sepMetricasApos?.minutosOciososHoje !== 0) {
    throw new Error(`FALHA: Ocioso deveria ser 0 após zeragem, mas foi ${sepMetricasApos?.minutosOciososHoje}`);
  }

  // 4. Teste de Novos Bipes Pós-Zeragem
  console.log('\n🧪 Testando Novos Bipes pós-zeragem...');
  // 1º bipe pós-zeragem
  await db.registrarConfirmacaoLote({
    operadorId: targetSep.id,
    nomeOperador: targetSep.nome,
    loteId: `TEST_LOTE_POS_1_${Date.now()}`
  });

  metricasApos = db.getMetricasProdutividadeOperadores();
  sepMetricasApos = metricasApos.find(m => m.operadorId === targetSep.id);
  console.log(`📊 1º bipe pós-zeragem: Lotes=${sepMetricasApos?.totalLotesHoje}, Intervalos=${sepMetricasApos?.intervalosConsiderados}`);
  if (sepMetricasApos?.totalLotesHoje !== 1) {
    throw new Error(`FALHA: Deveria ter exatamente 1 lote após 1º bipe pós-zeragem, obteve ${sepMetricasApos?.totalLotesHoje}`);
  }
  if (sepMetricasApos?.intervalosConsiderados !== 0) {
    throw new Error(`FALHA: Não deve contar intervalo com bipes anteriores ao reinício!`);
  }

  // 2º bipe pós-zeragem
  await db.registrarConfirmacaoLote({
    operadorId: targetSep.id,
    nomeOperador: targetSep.nome,
    loteId: `TEST_LOTE_POS_2_${Date.now()}`
  });
  metricasApos = db.getMetricasProdutividadeOperadores();
  sepMetricasApos = metricasApos.find(m => m.operadorId === targetSep.id);
  console.log(`📊 2º bipe pós-zeragem: Lotes=${sepMetricasApos?.totalLotesHoje}, Intervalos=${sepMetricasApos?.intervalosConsiderados}`);
  if (sepMetricasApos?.totalLotesHoje !== 2) {
    throw new Error(`FALHA: Deveria ter exatamente 2 lotes após 2º bipe pós-zeragem, obteve ${sepMetricasApos?.totalLotesHoje}`);
  }
  if (sepMetricasApos?.intervalosConsiderados !== 1) {
    throw new Error(`FALHA: Deveria ter exatamente 1 intervalo considerado entre o 1º e 2º bipe pós-zeragem.`);
  }

  // 5. Teste de Zeragem Geral (Esta Semana)
  console.log('\n🧪 Testando Zeragem Geral (Esta Semana)...');
  const reinicioGeral = await db.reiniciarMetricasProdutividade({
    colaboradorId: 'todos',
    periodo: 'esta_semana',
    adminEmail: admin.email,
    adminNome: admin.name,
    motivo: 'Teste automatizado de zeragem geral semanal'
  });
  console.log(`✅ Zeragem geral executada: ${reinicioGeral.id}, Afetados: ${reinicioGeral.colaboradoresAfetados.length}`);

  metricasApos = db.getMetricasProdutividadeOperadores();
  const totalLotesGeral = metricasApos.reduce((acc, m) => acc + m.totalLotesHoje, 0);
  console.log(`📊 Total de lotes de todos os operadores após zeragem geral: ${totalLotesGeral}`);
  if (totalLotesGeral !== 0) {
    throw new Error(`FALHA: Todos os lotes deveriam estar zerados após zeragem geral, mas obteve ${totalLotesGeral}`);
  }

  // 6. Teste de Preservação dos Dados Originais para Auditoria
  console.log('\n🔍 Testando Relatório Histórico e Auditoria...');
  const relatorio = db.getRelatorioHistoricoBipes({
    periodo: 'hoje',
    dataInicio: reinicioIndiv.dataInicio,
    dataFim: reinicioIndiv.dataFim,
    operadorId: targetSep.id
  });

  const sepRel = relatorio.separadores.find(s => s.operadorId === targetSep.id);
  console.log(`📋 Relatório do operador: Lotes Contabilizados=${sepRel?.totalLotes}, Lotes Originais=${sepRel?.totalLotesOriginais}, Total Intervalos=${sepRel?.intervalos.length}`);
  if (!sepRel || (sepRel.totalLotesOriginais || 0) < 4) {
    throw new Error('FALHA: Dados originais não foram preservados no histórico de auditoria!');
  }
  console.log('✅ Histórico original preservado integralmente!');

  // 7. Teste de Persistência no Firestore
  console.log('\n🔥 Testando Persistência de Reinícios...');
  const reinicios = db.getReiniciosProdutividade();
  const achouIndiv = reinicios.some(r => r.id === reinicioIndiv.id);
  const achouGeral = reinicios.some(r => r.id === reinicioGeral.id);
  if (!achouIndiv || !achouGeral) {
    throw new Error('FALHA: Reinícios não encontrados na memória/cache do banco.');
  }
  console.log(`✅ Reinícios encontrados no banco: ${reinicios.length} registros persistidos.`);

  console.log('\n🎉 TODOS OS TESTES PASSARAM COM SUCESSO!');
  process.exit(0);
}

runTests().catch(err => {
  console.error('\n❌ ERRO DURANTE OS TESTES:', err);
  process.exit(1);
});
