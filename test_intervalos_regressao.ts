import {
  calcularIntervaloComPausas,
  calcularStatusOperadorAoVivo,
  unirIntervalosPausas,
  parseHoraToMs,
  formatDurationStandard,
  getSaoPauloDayBoundaries
} from './src/utils/dateUtils';
import { db } from './server/db';

async function runRegressionTests() {
  console.log('====================================================');
  console.log('🧪 INICIANDO TESTES DE REGRESSÃO DE INTERVALOS E PAUSAS');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(desc: string, condition: boolean, detail?: string) {
    if (condition) {
      console.log(`✅ [PASS] ${desc}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${desc}${detail ? ` -> ${detail}` : ''}`);
      failed++;
    }
  }

  const testDay = '2026-10-21';
  const makeTs = (timeStr: string) => parseHoraToMs(testDay, timeStr);

  // ----------------------------------------------------
  // TESTE 1: Exemplo obrigatório do usuário
  // Bipes às 10h e 10h30, com pausa das 10h10 às 10h20
  // Esperado:
  // - Tempo entre bipes: 30 minutos
  // - Pausas descontadas: 10 minutos
  // - Intervalo descontando pausas: 20 minutos
  // ----------------------------------------------------
  console.log('--- Teste 1: Exemplo Obrigatório do Usuário (10h a 10h30 com pausa 10h10 a 10h20) ---');
  const t10h00 = makeTs('10:00:00');
  const t10h10 = makeTs('10:10:00');
  const t10h20 = makeTs('10:20:00');
  const t10h30 = makeTs('10:30:00');

  const res1 = calcularIntervaloComPausas({
    startMs: t10h00,
    endMs: t10h30,
    pausasSupervisao: [{ inicioMs: t10h10, fimMs: t10h20 }]
  });

  assert(
    'Tempo entre bipes deve ser exatamente 30 minutos (1800000 ms)',
    res1.tempoEntreBipesMs === 30 * 60 * 1000 && res1.tempoEntreBipesMinutos === 30,
    `Obtido: ${res1.tempoEntreBipesMinutos} min`
  );
  assert(
    'Pausas descontadas deve ser exatamente 10 minutos (600000 ms)',
    res1.pausasDescontadasMs === 10 * 60 * 1000 && res1.pausasDescontadasMinutos === 10,
    `Obtido: ${res1.pausasDescontadasMinutos} min`
  );
  assert(
    'Intervalo descontando pausas deve ser exatamente 20 minutos (1200000 ms)',
    res1.intervaloDescontadoMs === 20 * 60 * 1000 && res1.intervaloDescontadoMinutos === 20,
    `Obtido: ${res1.intervaloDescontadoMinutos} min`
  );

  // ----------------------------------------------------
  // TESTE 2: Regressão do bug da coluna de 16 segundos
  // Intervalo de ~22 minutos (21m 45s) com média do separador de 21m 30s.
  // Antes o sistema exibia 15s (excedente). Agora deve exibir o tempo líquido real!
  // ----------------------------------------------------
  console.log('\n--- Teste 2: Regressão do Bug da Coluna (Não exibir excedente de 16s em vez de 22 min) ---');
  const tStart22 = makeTs('09:00:00');
  const tEnd22 = tStart22 + (21 * 60 + 45) * 1000; // 21m 45s

  const resBug = calcularIntervaloComPausas({
    startMs: tStart22,
    endMs: tEnd22
  });

  assert(
    'Tempo entre bipes de 21m 45s não deve ser transformado em segundos de excedente',
    resBug.tempoEntreBipesMinutos === 21.75 && resBug.intervaloDescontadoMinutos === 21.75,
    `Obtido: ${resBug.intervaloDescontadoMinutos} min (${resBug.intervaloDescontadoFormatado})`
  );
  assert(
    'Formatação deve apresentar os 21 min 45 s e nunca apenas o excedente',
    resBug.intervaloDescontadoFormatado.includes('21 min') || resBug.intervaloDescontadoFormatado.includes('21m'),
    `Obtido: ${resBug.intervaloDescontadoFormatado}`
  );

  // ----------------------------------------------------
  // TESTE 3: Pausas sobrepostas (União de Intervalos)
  // Duas pausas manuais sobrepostas: 10:10-10:20 e 10:15-10:25
  // Total da união: 10:10 a 10:25 = 15 minutos (NÃO 20 minutos)
  // ----------------------------------------------------
  console.log('\n--- Teste 3: Pausas Sobrepostas (União de Intervalos) ---');
  const t10h15 = makeTs('10:15:00');
  const t10h25 = makeTs('10:25:00');

  const resSobreposta = calcularIntervaloComPausas({
    startMs: t10h00,
    endMs: t10h30,
    pausasSupervisao: [
      { inicioMs: t10h10, fimMs: t10h20 },
      { inicioMs: t10h15, fimMs: t10h25 }
    ]
  });

  assert(
    'Pausas sobrepostas de 10 min e 10 min com 5 min de overlap devem descontar apenas 15 min',
    resSobreposta.pausasDescontadasMinutos === 15,
    `Obtido: ${resSobreposta.pausasDescontadasMinutos} min`
  );
  assert(
    'Intervalo líquido deve ser 30 - 15 = 15 min',
    resSobreposta.intervaloDescontadoMinutos === 15,
    `Obtido: ${resSobreposta.intervaloDescontadoMinutos} min`
  );

  // Pausa sobreposta com almoço: 12:50 às 13:20 com almoço 13:00 às 14:07
  // Intervalo de bipe: 12:40 às 14:20 (100 min)
  // União: 12:50 às 14:07 = 77 minutos (NÃO 30 + 67 = 97 min)
  const t12h40 = makeTs('12:40:00');
  const t12h50 = makeTs('12:50:00');
  const t13h20 = makeTs('13:20:00');
  const t14h20 = makeTs('14:20:00');

  const resAlmocoSobreposto = calcularIntervaloComPausas({
    startMs: t12h40,
    endMs: t14h20,
    pausasSupervisao: [{ inicioMs: t12h50, fimMs: t13h20 }]
  });

  assert(
    'Pausa manual sobreposta ao almoço deve ser unificada (77 min)',
    resAlmocoSobreposto.pausasDescontadasMinutos === 77,
    `Obtido: ${resAlmocoSobreposto.pausasDescontadasMinutos} min`
  );
  assert(
    'Intervalo líquido entre 12:40 e 14:20 descontando 77 min deve ser 23 min',
    resAlmocoSobreposto.intervaloDescontadoMinutos === 23,
    `Obtido: ${resAlmocoSobreposto.intervaloDescontadoMinutos} min`
  );

  // ----------------------------------------------------
  // TESTE 4: Retorno antecipado do almoço às 13h42
  // Às 14h12 devem aparecer exatamente 30 minutos!
  // ----------------------------------------------------
  console.log('\n--- Teste 4: Retorno Antecipado do Almoço às 13h42 ---');
  const t13h42 = makeTs('13:42:00');
  const t14h12 = makeTs('14:12:00');

  // Intervalo concluído entre 13h42 e 14h12
  const resRetornoAntecipado = calcularIntervaloComPausas({
    startMs: t13h42,
    endMs: t14h12,
    primeiroBipeAlmocoMs: t13h42
  });

  assert(
    'Intervalo de 13h42 a 14h12 com retorno antecipado às 13h42 deve ter 0 min de desconto de almoço',
    resRetornoAntecipado.pausasDescontadasMinutos === 0,
    `Obtido: ${resRetornoAntecipado.pausasDescontadasMinutos} min`
  );
  assert(
    'No retorno antecipado às 13h42, às 14h12 o intervalo ativo deve ser exatamente 30 minutos',
    resRetornoAntecipado.intervaloDescontadoMinutos === 30,
    `Obtido: ${resRetornoAntecipado.intervaloDescontadoMinutos} min`
  );

  // Contador ao vivo às 14h12 com último bipe às 13h42
  const liveStatusRetornoAntecipado = calcularStatusOperadorAoVivo({
    nowMs: t14h12,
    lastBipMs: t13h42,
    bipesTodayTimestamps: [t13h42]
  });

  assert(
    'Contador ao vivo às 14h12 após bipe às 13h42 deve exibir 30 minutos',
    liveStatusRetornoAntecipado.elapsedActiveMin === 30,
    `Obtido: ${liveStatusRetornoAntecipado.elapsedActiveMin} min`
  );
  assert(
    'Contador ao vivo deve estar rodando (isLiveRunning = true)',
    liveStatusRetornoAntecipado.isLiveRunning === true,
    `Obtido: ${liveStatusRetornoAntecipado.isLiveRunning}`
  );

  // ----------------------------------------------------
  // TESTE 5: Pausa da Supervisão Aberta e Congelamento do Contador
  // Bipe às 10:00. Pausa inicia às 10:10.
  // Às 10:18 (durante a pausa): contador deve estar congelado em 10 minutos!
  // Às 10:20 a pausa finaliza.
  // Às 10:25: contador deve continuar e exibir 15 minutos (excluindo os 10 min de pausa).
  // ----------------------------------------------------
  console.log('\n--- Teste 5: Pausa da Supervisão Aberta e Congelamento do Contador ---');
  const t10h18 = makeTs('10:18:00');

  // Durante a pausa às 10:18
  const livePauseAberta = calcularStatusOperadorAoVivo({
    nowMs: t10h18,
    lastBipMs: t10h00,
    isPaused: true,
    activePause: { inicioMs: t10h10, tipo: 'Café / Lanche' },
    pausasSupervisaoHoje: [{ inicioMs: t10h10, fimMs: null, tipo: 'Café / Lanche' }]
  });

  assert(
    'Durante a pausa às 10:18, o contador deve ficar congelado em 10 minutos',
    livePauseAberta.elapsedActiveMin === 10,
    `Obtido: ${livePauseAberta.elapsedActiveMin} min`
  );
  assert(
    'Status durante a pausa deve ser em_pausa e isLiveRunning = false',
    livePauseAberta.status === 'em_pausa' && livePauseAberta.isLiveRunning === false,
    `Status: ${livePauseAberta.status}, running: ${livePauseAberta.isLiveRunning}`
  );

  // Após o retorno às 10:25 (pausa finalizada às 10:20)
  const liveAposRetorno = calcularStatusOperadorAoVivo({
    nowMs: t10h25,
    lastBipMs: t10h00,
    isPaused: false,
    pausasSupervisaoHoje: [{ inicioMs: t10h10, fimMs: t10h20, tipo: 'Café / Lanche' }]
  });

  assert(
    'Após o retorno às 10:25, o contador deve excluir a pausa de 10 min e exibir 15 min',
    liveAposRetorno.elapsedActiveMin === 15,
    `Obtido: ${liveAposRetorno.elapsedActiveMin} min`
  );
  assert(
    'Após o retorno, o contador deve voltar a rodar (isLiveRunning = true)',
    liveAposRetorno.isLiveRunning === true,
    `Obtido: ${liveAposRetorno.isLiveRunning}`
  );

  // ----------------------------------------------------
  // TESTE 6: Encerramento de Atividade e Congelamento
  // Último bipe às 15:00. Atividade encerrada às 15:20.
  // Agora são 16:00. O contador deve ficar congelado em 20 minutos!
  // ----------------------------------------------------
  console.log('\n--- Teste 6: Encerramento de Atividade Manual ---');
  const t15h00 = makeTs('15:00:00');
  const t15h20 = makeTs('15:20:00');
  const t16h00 = makeTs('16:00:00');

  const liveEncerrado = calcularStatusOperadorAoVivo({
    nowMs: t16h00,
    lastBipMs: t15h00,
    isEncerrado: true,
    encerradoEm: new Date(t15h20).toISOString()
  });

  assert(
    'Contador com atividade encerrada às 15:20 deve congelar em 20 min mesmo às 16:00',
    liveEncerrado.elapsedActiveMin === 20,
    `Obtido: ${liveEncerrado.elapsedActiveMin} min`
  );
  assert(
    'Status de encerramento deve ser "encerrado" e isLiveRunning = false',
    liveEncerrado.status === 'encerrado' && liveEncerrado.isLiveRunning === false,
    `Status: ${liveEncerrado.status}, running: ${liveEncerrado.isLiveRunning}`
  );

  // ----------------------------------------------------
  // TESTE 7: Não conectar jornadas de dias diferentes (Virada de dia)
  // Bipe ontem às 17h00. Hoje às 08h00.
  // Não deve criar intervalo ativo nem contar horas da noite!
  // ----------------------------------------------------
  console.log('\n--- Teste 7: Virada do Dia (Não conectar jornadas diferentes) ---');
  const tsOntem17h = new Date('2026-10-20T17:00:00-03:00').getTime();
  const tsHoje08h = new Date('2026-10-21T08:00:00-03:00').getTime();

  const liveViradaDia = calcularStatusOperadorAoVivo({
    nowMs: tsHoje08h,
    lastBipMs: tsOntem17h
  });

  assert(
    'Bipe de ontem consultado hoje deve resultar em status "sem_bipes" (sem contagem)',
    liveViradaDia.status === 'sem_bipes' && liveViradaDia.elapsedActiveMin === 0,
    `Status: ${liveViradaDia.status}, elapsed: ${liveViradaDia.elapsedActiveMin}`
  );

  // ----------------------------------------------------
  // TESTE 8: Parada das 16:40 e Retomada Individual
  // Bipe às 16:00. Às 17:00 (sem novo bipe), contagem congela em 40 minutos (16h00 às 16h40).
  // Bipe pós-16:40 às 17:00: às 17:15, contagem ativa é 15 minutos!
  // ----------------------------------------------------
  console.log('\n--- Teste 8: Parada das 16:40 e Retomada Individual ---');
  const t16h00_b = makeTs('16:00:00');
  const t17h00 = makeTs('17:00:00');
  const t17h15 = makeTs('17:15:00');

  // Sem novo bipe às 17:00:
  const liveParada1640 = calcularStatusOperadorAoVivo({
    nowMs: t17h00,
    lastBipMs: t16h00_b
  });

  assert(
    'Às 17:00 sem novo bipe, operador que bippou às 16:00 fica congelado em 40 min',
    liveParada1640.elapsedActiveMin === 40 && liveParada1640.status === 'expediente_parado',
    `Elapsed: ${liveParada1640.elapsedActiveMin}, Status: ${liveParada1640.status}`
  );

  // Com novo bipe às 17:00, às 17:15:
  const livePos1640 = calcularStatusOperadorAoVivo({
    nowMs: t17h15,
    lastBipMs: t17h00
  });

  assert(
    'Operador com bipe às 17:00 retoma trabalho ativo e às 17:15 exibe 15 min',
    livePos1640.elapsedActiveMin === 15 && livePos1640.status === 'ativo_pos_1640',
    `Elapsed: ${livePos1640.elapsedActiveMin}, Status: ${livePos1640.status}`
  );

  // ----------------------------------------------------
  // TESTE 9: Formatação e Arredondamento apenas na Apresentação
  // ----------------------------------------------------
  console.log('\n--- Teste 9: Formatação Padrão Operacional ---');
  assert('0 min deve formatar como "0 min"', formatDurationStandard(0) === '0 min');
  assert('0.5 min (30s) deve formatar como "30 s"', formatDurationStandard(0.5) === '30 s');
  assert('20 min deve formatar como "20 min"', formatDurationStandard(20) === '20 min');
  assert('90 min deve formatar como "1 h 30 min"', formatDurationStandard(90) === '1 h 30 min');
  assert('1.25 min (1m 15s) deve formatar como "1 min 15 s"', formatDurationStandard(1.25) === '1 min 15 s');

  console.log('\n====================================================');
  console.log(`📊 RESULTADO DOS TESTES: ${passed} PASSOU | ${failed} FALHOU`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runRegressionTests().catch(err => {
  console.error('Erro fatal nos testes:', err);
  process.exit(1);
});
