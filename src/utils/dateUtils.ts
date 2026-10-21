import { PeriodoFiltro, PeriodoHistoricoBipes } from '../types';

const SAO_PAULO_TZ = 'America/Sao_Paulo';

export function getSaoPauloNow(): { dateStr: string; timeStr: string; timeShortStr: string; fullDate: Date } {
  const now = new Date();
  const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const timeShortFormatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const dateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: SAO_PAULO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }); // YYYY-MM-DD

  return {
    dateStr: dateFormatter.format(now),
    timeStr: timeFormatter.format(now),
    timeShortStr: timeShortFormatter.format(now),
    fullDate: now
  };
}

export function formatDateTimeSP(dateStrOrObj: string | Date | undefined): string {
  if (!dateStrOrObj) return '-';
  const date = typeof dateStrOrObj === 'string' ? new Date(dateStrOrObj) : dateStrOrObj;
  if (isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(date);
}

export function formatDateSP(dateStrOrObj: string | Date | undefined): string {
  if (!dateStrOrObj) return '-';
  const date = typeof dateStrOrObj === 'string' ? new Date(dateStrOrObj) : dateStrOrObj;
  if (isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date);
}

export function formatTimeSP(dateStrOrObj: string | Date | undefined): string {
  if (!dateStrOrObj) return '-';
  const date = typeof dateStrOrObj === 'string' ? new Date(dateStrOrObj) : dateStrOrObj;
  if (isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(date);
}

/**
 * Converte data e hora de São Paulo (ex: data='2026-10-14', hora='10:15:30') em timestamp milissegundos preciso.
 * America/Sao_Paulo opera em UTC-3 fixo (sem horário de verão desde 2019).
 */
export function parseSaoPauloDateTime(dateStr?: string, timeStr?: string): number {
  if (!timeStr) return 0;
  const cleanTime = timeStr.trim();
  if (cleanTime.includes('T')) {
    const t = new Date(cleanTime).getTime();
    return isNaN(t) ? 0 : t;
  }
  const cleanDate = dateStr && dateStr.trim().length === 10 ? dateStr.trim() : getSaoPauloNow().dateStr;
  const parts = cleanTime.split(':');
  const h = (parts[0] || '0').padStart(2, '0');
  const m = (parts[1] || '0').padStart(2, '0');
  const s = (parts[2] || '0').padStart(2, '0');

  const isoSP = `${cleanDate}T${h}:${m}:${s}-03:00`;
  const parsed = new Date(isoSP).getTime();
  return isNaN(parsed) ? 0 : parsed;
}

/**
 * Formata minutos ociosos em string amigável e precisa (segundos quando < 1min, minutos e segundos quando < 1h, e horas/minutos).
 */
export function formatMinutosOciosos(minutes: number | undefined | null): string {
  if (minutes === undefined || minutes === null || isNaN(minutes) || minutes <= 0) return '0 min';
  const totalSeconds = Math.round(minutes * 60);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return s > 0 ? `${h}h ${m}m ${s}s` : `${h}h ${m}m`;
  }
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function formatRelativeSP(dateStrOrObj: string | Date | undefined): string {
  if (!dateStrOrObj) return '-';
  const date = typeof dateStrOrObj === 'string' ? new Date(dateStrOrObj) : dateStrOrObj;
  if (isNaN(date.getTime())) return '-';

  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffSec < 10) return 'Agora mesmo';
  if (diffSec < 60) return `Há ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Há ${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Ontem';
  if (diffDays < 7) return `Há ${diffDays} dias`;

  return formatDateSP(date);
}

export function getPeriodDates(periodo: PeriodoFiltro, customStart?: string, customEnd?: string): { startDate?: string; endDate?: string; label: string } {
  const now = new Date();

  // Helper to get local date boundaries in SP
  const getDayStart = (d: Date) => {
    const res = new Date(d);
    res.setHours(0, 0, 0, 0);
    return res.toISOString();
  };

  const getDayEnd = (d: Date) => {
    const res = new Date(d);
    res.setHours(23, 59, 59, 999);
    return res.toISOString();
  };

  switch (periodo) {
    case 'hoje':
      return {
        startDate: getDayStart(now),
        endDate: getDayEnd(now),
        label: 'Hoje'
      };

    case 'ontem': {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      return {
        startDate: getDayStart(yesterday),
        endDate: getDayEnd(yesterday),
        label: 'Ontem'
      };
    }

    case 'ultimos_7_dias': {
      const sevenDaysAgo = new Date(now);
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
      return {
        startDate: getDayStart(sevenDaysAgo),
        endDate: getDayEnd(now),
        label: 'Últimos 7 dias'
      };
    }

    case 'esta_semana': {
      const current = new Date(now);
      const day = current.getDay(); // 0 is Sunday
      const diffToMonday = current.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(current.setDate(diffToMonday));
      return {
        startDate: getDayStart(monday),
        endDate: getDayEnd(now),
        label: 'Esta Semana'
      };
    }

    case 'este_mes': {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      return {
        startDate: getDayStart(firstDay),
        endDate: getDayEnd(now),
        label: 'Este Mês'
      };
    }

    case 'personalizado':
      return {
        startDate: customStart ? getDayStart(new Date(customStart)) : undefined,
        endDate: customEnd ? getDayEnd(new Date(customEnd)) : undefined,
        label: 'Personalizado'
      };

    default:
      return { label: 'Todos os registros' };
  }
}

/**
 * Normaliza nomes para formato legível (Capitalizado), evitando textos inteiramente em maiúsculas.
 * Mantém conectores comuns em minúsculas (de, da, do, dos, das, e).
 */
export function formatNormalName(name?: string): string {
  if (!name) return '—';
  const clean = name.trim();
  if (!clean) return '—';
  
  const lowerConnectors = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
  const parts = clean.toLowerCase().split(/\s+/);
  
  return parts
    .map((word, idx) => {
      if (idx > 0 && lowerConnectors.has(word)) {
        return word;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

/**
 * Padroniza a exibição de durações no formato exigido pela operação:
 * Ex: “8 min 12 s”, “25 min” e “2 h 15 min”.
 * Quando zero: "0 min".
 * Quando < 1 min: "45 s", "12 s".
 */
export function formatDurationStandard(minutes: number | undefined | null): string {
  if (minutes === undefined || minutes === null || isNaN(minutes) || minutes < 0) {
    return 'Sem dados para calcular';
  }
  if (minutes === 0) {
    return '0 min';
  }

  const totalSeconds = Math.round(minutes * 60);
  if (totalSeconds < 60) {
    return `${totalSeconds} s`;
  }

  const totalMinutes = Math.floor(totalSeconds / 60);
  const remainingSec = totalSeconds % 60;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  if (hours > 0) {
    if (mins === 0) {
      return remainingSec > 0 ? `${hours} h ${remainingSec} s` : `${hours} h`;
    }
    return remainingSec > 0 ? `${hours} h ${mins} min ${remainingSec} s` : `${hours} h ${mins} min`;
  }

  return remainingSec > 0 ? `${mins} min ${remainingSec} s` : `${mins} min`;
}

/**
 * Retorna os intervalos de data em YYYY-MM-DD para os períodos de consulta do Histórico de Bipes:
 * Hoje, Ontem, Esta Semana, Semana Anterior, Este Mês, Mês Anterior, Data Específica, Período Personalizado.
 */
export function getPeriodoHistoricoBipesDates(
  periodo: PeriodoHistoricoBipes,
  customData?: string,
  customInicio?: string,
  customFim?: string
): { dataInicio: string; dataFim: string; label: string } {
  const spToday = getSaoPauloNow().dateStr; // YYYY-MM-DD
  const now = new Date(`${spToday}T12:00:00-03:00`);

  const formatYMD = (d: Date): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  switch (periodo) {
    case 'hoje':
      return {
        dataInicio: spToday,
        dataFim: spToday,
        label: 'Hoje'
      };

    case 'ontem': {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = formatYMD(yesterday);
      return {
        dataInicio: yStr,
        dataFim: yStr,
        label: 'Ontem'
      };
    }

    case 'esta_semana': {
      // Semana começa na segunda-feira (1)
      const current = new Date(now);
      const day = current.getDay(); // 0 = Domingo, 1 = Segunda, ...
      const diffToMonday = current.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(current.setDate(diffToMonday));
      return {
        dataInicio: formatYMD(monday),
        dataFim: spToday,
        label: 'Esta Semana'
      };
    }

    case 'semana_anterior': {
      // Segunda-feira a Domingo da semana passada
      const current = new Date(now);
      const day = current.getDay();
      const diffToMondayThisWeek = current.getDate() - day + (day === 0 ? -6 : 1);
      const mondayLastWeek = new Date(current.setDate(diffToMondayThisWeek - 7));
      const sundayLastWeek = new Date(mondayLastWeek);
      sundayLastWeek.setDate(sundayLastWeek.getDate() + 6);
      return {
        dataInicio: formatYMD(mondayLastWeek),
        dataFim: formatYMD(sundayLastWeek),
        label: 'Semana Anterior'
      };
    }

    case 'este_mes': {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      return {
        dataInicio: formatYMD(firstDay),
        dataFim: spToday,
        label: 'Este Mês'
      };
    }

    case 'mes_anterior': {
      const firstDayPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDayPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
      return {
        dataInicio: formatYMD(firstDayPrevMonth),
        dataFim: formatYMD(lastDayPrevMonth),
        label: 'Mês Anterior'
      };
    }

    case 'data_especifica': {
      const target = customData && customData.trim() ? customData.trim() : spToday;
      return {
        dataInicio: target,
        dataFim: target,
        label: `Data Específica (${formatDateSP(target)})`
      };
    }

    case 'personalizado': {
      const start = customInicio && customInicio.trim() ? customInicio.trim() : spToday;
      const end = customFim && customFim.trim() ? customFim.trim() : spToday;
      return {
        dataInicio: start <= end ? start : end,
        dataFim: start <= end ? end : start,
        label: `Período (${formatDateSP(start)} a ${formatDateSP(end)})`
      };
    }

    default:
      return {
        dataInicio: spToday,
        dataFim: spToday,
        label: 'Hoje'
      };
  }
}

export interface SaoPauloDayBoundaries {
  dateStr: string;
  lunchStartMs: number;     // 13:00:00.000 (America/Sao_Paulo)
  lunchAutoResumeMs: number; // 14:07:00.000 (America/Sao_Paulo)
  expedienteEndMs: number;   // 16:40:00.000 (America/Sao_Paulo)
}

/**
 * Retorna a data no formato YYYY-MM-DD no fuso America/Sao_Paulo
 */
export function getSaoPauloDateStr(timestampMs: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SAO_PAULO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(timestampMs));
}

/**
 * Retorna os marcos operacionais de São Paulo (13:00, 14:07 e 16:40) para o timestamp dado
 */
export function getSaoPauloDayBoundaries(timestampMs: number = Date.now()): SaoPauloDayBoundaries {
  const dateStr = getSaoPauloDateStr(timestampMs);
  const lunchStartMs = new Date(`${dateStr}T13:00:00-03:00`).getTime();
  const lunchAutoResumeMs = new Date(`${dateStr}T14:07:00-03:00`).getTime();
  const expedienteEndMs = new Date(`${dateStr}T16:40:00-03:00`).getTime();
  return { dateStr, lunchStartMs, lunchAutoResumeMs, expedienteEndMs };
}

export interface PausaSegmento {
  inicioMs: number;
  fimMs: number;
  tipo?: string;
}

export interface CalculoIntervaloResult {
  tempoEntreBipesMs: number;
  tempoEntreBipesMinutos: number;
  tempoEntreBipesFormatado: string;
  pausasDescontadasMs: number;
  pausasDescontadasMinutos: number;
  pausasDescontadasFormatado: string;
  intervaloDescontadoMs: number;
  intervaloDescontadoMinutos: number;
  intervaloDescontadoFormatado: string;
  // Campos de compatibilidade
  intervaloMs: number;
  intervaloMinutos: number;
  intervaloFormatado: string;
}

/**
 * Converte data (YYYY-MM-DD) e horário (HH:mm, HH:mm:ss ou ISO) para timestamp em milissegundos
 * considerando o fuso horário America/Sao_Paulo (-03:00).
 */
export function parseHoraToMs(dateStr: string, horaStr?: string | null): number {
  if (!horaStr) return 0;
  const clean = horaStr.trim();
  if (!clean) return 0;

  // Se já for ISO com data e fuso
  if (clean.includes('T')) {
    const t = new Date(clean).getTime();
    if (!isNaN(t) && t > 0) return t;
  }

  // Se for apenas horário HH:mm ou HH:mm:ss
  const parts = clean.split(':');
  if (parts.length >= 2) {
    const h = parts[0].padStart(2, '0');
    const m = parts[1].padStart(2, '0');
    const s = parts[2] ? parts[2].split('.')[0].padStart(2, '0') : '00';
    const iso = `${dateStr}T${h}:${m}:${s}-03:00`;
    const t = new Date(iso).getTime();
    if (!isNaN(t) && t > 0) return t;
  }

  return 0;
}

/**
 * Une intervalos de pausas sobrepostos ou adjacentes para garantir que
 * nenhum minuto/milissegundo seja descontado mais de uma vez.
 */
export function unirIntervalosPausas(
  segmentos: { inicioMs: number; fimMs: number }[]
): { inicioMs: number; fimMs: number }[] {
  if (!segmentos || segmentos.length === 0) return [];

  // Filtra segmentos válidos (fim > inicio)
  const validos = segmentos
    .filter(s => typeof s.inicioMs === 'number' && typeof s.fimMs === 'number' && s.fimMs > s.inicioMs)
    .sort((a, b) => a.inicioMs - b.inicioMs);

  if (validos.length === 0) return [];

  const unificados: { inicioMs: number; fimMs: number }[] = [];
  for (const seg of validos) {
    if (unificados.length === 0) {
      unificados.push({ inicioMs: seg.inicioMs, fimMs: seg.fimMs });
    } else {
      const anterior = unificados[unificados.length - 1];
      if (seg.inicioMs <= anterior.fimMs) {
        // Sobreposição ou adjacência: expande o fim para o maior valor
        anterior.fimMs = Math.max(anterior.fimMs, seg.fimMs);
      } else {
        unificados.push({ inicioMs: seg.inicioMs, fimMs: seg.fimMs });
      }
    }
  }

  return unificados;
}

/**
 * Calcula os três valores obrigatórios para qualquer intervalo entre confirmações:
 * 1. Tempo entre bipes: diferença completa entre as confirmações.
 * 2. Pausas descontadas: duração dos períodos descontáveis dentro do intervalo (almoço, 16:40 e pausas da supervisão).
 * 3. Intervalo descontando pausas: tempo entre bipes menos os descontos.
 *
 * Desconta pausas sobrepostas uma única vez.
 * Considera somente a parte da pausa que pertence ao intervalo analisado.
 * Retorno antecipado no almoço (ex: 13h42) reabre o trabalho ativo imediatamente.
 */
export function calcularIntervaloComPausas(params: {
  startMs: number;
  endMs: number;
  primeiroBipeAlmocoMs?: number | null; // Se houve bipe entre 13h e 14h07
  pausasSupervisao?: { inicioMs: number; fimMs?: number | null }[];
  descontarAlmocoAuto?: boolean;
  descontarParada1640?: boolean;
}): CalculoIntervaloResult {
  const {
    startMs,
    endMs,
    primeiroBipeAlmocoMs,
    pausasSupervisao = [],
    descontarAlmocoAuto = true,
    descontarParada1640 = true
  } = params;

  if (!startMs || !endMs || startMs >= endMs) {
    return {
      tempoEntreBipesMs: 0,
      tempoEntreBipesMinutos: 0,
      tempoEntreBipesFormatado: '0 min',
      pausasDescontadasMs: 0,
      pausasDescontadasMinutos: 0,
      pausasDescontadasFormatado: '0 min',
      intervaloDescontadoMs: 0,
      intervaloDescontadoMinutos: 0,
      intervaloDescontadoFormatado: '0 min',
      intervaloMs: 0,
      intervaloMinutos: 0,
      intervaloFormatado: '0 min'
    };
  }

  const rawDiffMs = endMs - startMs;
  const boundaries = getSaoPauloDayBoundaries(startMs);
  const { lunchStartMs, lunchAutoResumeMs, expedienteEndMs } = boundaries;

  const rawPauseSegments: { inicioMs: number; fimMs: number }[] = [];

  // A) Desconto do Almoço Automático:
  // Se houve retorno antecipado (ex: bipe às 13h42), o almoço encerra às 13h42!
  // Para qualquer intervalo que comece após o retorno do almoço, o almoço NÃO tem sobreposição!
  if (descontarAlmocoAuto) {
    const lunchResumeMs = (primeiroBipeAlmocoMs && primeiroBipeAlmocoMs >= lunchStartMs && primeiroBipeAlmocoMs < lunchAutoResumeMs)
      ? primeiroBipeAlmocoMs
      : lunchAutoResumeMs;

    // Apenas se o intervalo começou antes do término do almoço
    if (startMs < lunchResumeMs) {
      const segStart = Math.max(startMs, lunchStartMs);
      const segEnd = Math.min(endMs, lunchResumeMs);
      if (segEnd > segStart) {
        rawPauseSegments.push({ inicioMs: segStart, fimMs: segEnd });
      }
    }
  }

  // B) Desconto da Parada das 16:40:
  // Se o intervalo iniciou antes das 16:40 e ultrapassou 16:40, o período a partir das 16:40 até o bipe é pausa
  if (descontarParada1640) {
    if (startMs < expedienteEndMs && endMs > expedienteEndMs) {
      rawPauseSegments.push({ inicioMs: expedienteEndMs, fimMs: endMs });
    }
  }

  // C) Pausas Registradas pela Supervisão:
  for (const p of pausasSupervisao) {
    if (!p.inicioMs) continue;
    const pStart = p.inicioMs;
    const pEnd = (p.fimMs && p.fimMs > pStart) ? p.fimMs : endMs;
    const segStart = Math.max(startMs, pStart);
    const segEnd = Math.min(endMs, pEnd);
    if (segEnd > segStart) {
      rawPauseSegments.push({ inicioMs: segStart, fimMs: segEnd });
    }
  }

  // União dos segmentos de pausa sobrepostos (cada milissegundo contado apenas UMA vez)
  const unificados = unirIntervalosPausas(rawPauseSegments);
  const pausasDescontadasMs = unificados.reduce((sum, seg) => sum + (seg.fimMs - seg.inicioMs), 0);
  const intervaloDescontadoMs = Math.max(0, rawDiffMs - pausasDescontadasMs);

  const tempoEntreBipesMinutos = Number((rawDiffMs / 60000).toFixed(2));
  const pausasDescontadasMinutos = Number((pausasDescontadasMs / 60000).toFixed(2));
  const intervaloDescontadoMinutos = Number((intervaloDescontadoMs / 60000).toFixed(2));

  const tempoEntreBipesFormatado = formatDurationStandard(tempoEntreBipesMinutos);
  const pausasDescontadasFormatado = formatDurationStandard(pausasDescontadasMinutos);
  const intervaloDescontadoFormatado = formatDurationStandard(intervaloDescontadoMinutos);

  return {
    tempoEntreBipesMs: rawDiffMs,
    tempoEntreBipesMinutos,
    tempoEntreBipesFormatado,
    pausasDescontadasMs,
    pausasDescontadasMinutos,
    pausasDescontadasFormatado,
    intervaloDescontadoMs,
    intervaloDescontadoMinutos,
    intervaloDescontadoFormatado,
    intervaloMs: intervaloDescontadoMs,
    intervaloMinutos: intervaloDescontadoMinutos,
    intervaloFormatado: intervaloDescontadoFormatado
  };
}

/**
 * Calcula o tempo ativo (em milissegundos) trabalhado em um intervalo [startMs, endMs],
 * aplicando as regras operacionais no fuso America/Sao_Paulo e descontando pausas.
 */
export function calcularTempoAtivoIntervalo(
  startMs: number,
  endMs: number,
  options: {
    primeiroBipeAlmocoMs?: number | null;
    pausasSupervisao?: { inicioMs: number; fimMs?: number | null }[];
    primeiroBipePos1640Ms?: number | null;
  } = {}
): number {
  const res = calcularIntervaloComPausas({
    startMs,
    endMs,
    primeiroBipeAlmocoMs: options.primeiroBipeAlmocoMs,
    pausasSupervisao: options.pausasSupervisao
  });
  return res.intervaloDescontadoMs;
}

/**
 * Calcula o total de desconto de pausas (em ms) no intervalo
 */
export function calcularDescontoAlmocoMs(
  startMs: number,
  endMs: number,
  options: {
    primeiroBipeAlmocoMs?: number | null;
    pausasSupervisao?: { inicioMs: number; fimMs?: number | null }[];
  } = {}
): number {
  const res = calcularIntervaloComPausas({
    startMs,
    endMs,
    primeiroBipeAlmocoMs: options.primeiroBipeAlmocoMs,
    pausasSupervisao: options.pausasSupervisao
  });
  return res.pausasDescontadasMs;
}

export interface StatusOperadorAoVivo {
  status: 'sem_bipes' | 'encerrado' | 'em_pausa' | 'pausa_almoco' | 'retorno_antecipado' | 'ativo' | 'expediente_parado' | 'ativo_pos_1640';
  label: string;
  isLiveRunning: boolean;
  tempoEntreBipesMin: number;
  tempoEntreBipesFormatado: string;
  pausasDescontadasMin: number;
  pausasDescontadasFormatado: string;
  elapsedActiveMin: number;
  elapsedActiveFormatado: string;
  liveExceededMin: number; // 0, mantido para compatibilidade
}

/**
 * Calcula o status e os tempos ativos ao vivo no momento atual:
 * - Durante uma pausa, mantém o valor anterior congelado.
 * - Após o retorno, continua sem incluir o período pausado.
 * - No retorno antecipado do almoço às 13h42, às 14h12 devem aparecer 30 minutos.
 * - Não conecta jornadas de dias diferentes.
 */
export function calcularStatusOperadorAoVivo(params: {
  nowMs?: number;
  lastBipMs?: number | null;
  mediaMin?: number;
  bipesTodayTimestamps?: number[];
  isEncerrado?: boolean;
  encerradoEm?: string | null;
  isPaused?: boolean;
  activePause?: { inicioMs: number; tipo?: string } | null;
  pausasSupervisaoHoje?: { inicioMs: number; fimMs?: number | null; tipo?: string }[];
}): StatusOperadorAoVivo {
  const {
    nowMs = Date.now(),
    lastBipMs,
    bipesTodayTimestamps = [],
    isEncerrado = false,
    encerradoEm = null,
    isPaused = false,
    activePause = null,
    pausasSupervisaoHoje = []
  } = params;

  if (!lastBipMs || lastBipMs <= 0) {
    return {
      status: 'sem_bipes',
      label: 'Sem confirmações hoje',
      isLiveRunning: false,
      tempoEntreBipesMin: 0,
      tempoEntreBipesFormatado: '0 min',
      pausasDescontadasMin: 0,
      pausasDescontadasFormatado: '0 min',
      elapsedActiveMin: 0,
      elapsedActiveFormatado: '0 min',
      liveExceededMin: 0
    };
  }

  const boundaries = getSaoPauloDayBoundaries(nowMs);
  const { lunchStartMs, lunchAutoResumeMs, expedienteEndMs } = boundaries;

  // Se o último bipe for de outro dia (São Paulo), não há bipes na jornada de hoje
  const lastBipDateStr = getSaoPauloDayBoundaries(lastBipMs).dateStr;
  if (lastBipDateStr !== boundaries.dateStr) {
    return {
      status: 'sem_bipes',
      label: 'Sem confirmações hoje',
      isLiveRunning: false,
      tempoEntreBipesMin: 0,
      tempoEntreBipesFormatado: '0 min',
      pausasDescontadasMin: 0,
      pausasDescontadasFormatado: '0 min',
      elapsedActiveMin: 0,
      elapsedActiveFormatado: '0 min',
      liveExceededMin: 0
    };
  }

  // Identifica se houve retorno antecipado durante o almoço
  const earlyBeep = bipesTodayTimestamps.find(t => t >= lunchStartMs && t < lunchAutoResumeMs);
  const primeiroBipeAlmocoMs = earlyBeep || (lastBipMs >= lunchStartMs && lastBipMs < lunchAutoResumeMs ? lastBipMs : null);

  // 1. Encerramento manual de atividade
  if (isEncerrado) {
    const encMs = encerradoEm
      ? parseHoraToMs(boundaries.dateStr, encerradoEm) || new Date(encerradoEm).getTime()
      : nowMs;
    const targetEnd = Math.max(lastBipMs, encMs);
    const res = calcularIntervaloComPausas({
      startMs: lastBipMs,
      endMs: targetEnd,
      primeiroBipeAlmocoMs,
      pausasSupervisao: pausasSupervisaoHoje
    });

    return {
      status: 'encerrado',
      label: 'Atividade encerrada',
      isLiveRunning: false,
      tempoEntreBipesMin: res.tempoEntreBipesMinutos,
      tempoEntreBipesFormatado: res.tempoEntreBipesFormatado,
      pausasDescontadasMin: res.pausasDescontadasMinutos,
      pausasDescontadasFormatado: res.pausasDescontadasFormatado,
      elapsedActiveMin: res.intervaloDescontadoMinutos,
      elapsedActiveFormatado: res.intervaloDescontadoFormatado,
      liveExceededMin: 0
    };
  }

  // 2. Durante pausa da supervisão: mantém o valor anterior congelado
  if (isPaused || activePause) {
    const pauseStart = activePause?.inicioMs || nowMs;
    const effectiveWorkEnd = Math.max(lastBipMs, Math.min(nowMs, pauseStart));
    const resAtivo = calcularIntervaloComPausas({
      startMs: lastBipMs,
      endMs: effectiveWorkEnd,
      primeiroBipeAlmocoMs,
      pausasSupervisao: pausasSupervisaoHoje.filter(p => !p.fimMs || p.fimMs <= pauseStart)
    });

    const rawTotalMs = Math.max(0, nowMs - lastBipMs);
    const totalPausasMs = Math.max(0, rawTotalMs - resAtivo.intervaloDescontadoMs);
    const totalPausasMin = Number((totalPausasMs / 60000).toFixed(1));

    return {
      status: 'em_pausa',
      label: activePause?.tipo ? `Em pausa (${activePause.tipo})` : 'Em pausa registrada',
      isLiveRunning: false,
      tempoEntreBipesMin: Number((rawTotalMs / 60000).toFixed(1)),
      tempoEntreBipesFormatado: formatDurationStandard(rawTotalMs / 60000),
      pausasDescontadasMin: totalPausasMin,
      pausasDescontadasFormatado: formatDurationStandard(totalPausasMin),
      elapsedActiveMin: resAtivo.intervaloDescontadoMinutos, // Congelado no valor antes da pausa!
      elapsedActiveFormatado: resAtivo.intervaloDescontadoFormatado,
      liveExceededMin: 0
    };
  }

  // 3. Avaliação por horário de operação:
  if (nowMs >= lunchStartMs && nowMs < lunchAutoResumeMs) {
    // Entre 13:00 e 14:07:
    if (lastBipMs >= lunchStartMs) {
      // Retorno antecipado! Trabalho ativo ocorrendo desde o último bipe
      const res = calcularIntervaloComPausas({
        startMs: lastBipMs,
        endMs: nowMs,
        primeiroBipeAlmocoMs,
        pausasSupervisao: pausasSupervisaoHoje
      });
      return {
        status: 'retorno_antecipado',
        label: 'Ativo (Retorno Antecipado)',
        isLiveRunning: true,
        tempoEntreBipesMin: res.tempoEntreBipesMinutos,
        tempoEntreBipesFormatado: res.tempoEntreBipesFormatado,
        pausasDescontadasMin: res.pausasDescontadasMinutos,
        pausasDescontadasFormatado: res.pausasDescontadasFormatado,
        elapsedActiveMin: res.intervaloDescontadoMinutos,
        elapsedActiveFormatado: res.intervaloDescontadoFormatado,
        liveExceededMin: 0
      };
    } else {
      // Pausa Almoço normal: contagem ativa congelada no valor até as 13:00
      const res = calcularIntervaloComPausas({
        startMs: lastBipMs,
        endMs: lunchStartMs,
        primeiroBipeAlmocoMs,
        pausasSupervisao: pausasSupervisaoHoje
      });
      const rawTotalMs = Math.max(0, nowMs - lastBipMs);
      const totalPausasMs = Math.max(0, rawTotalMs - res.intervaloDescontadoMs);
      const totalPausasMin = Number((totalPausasMs / 60000).toFixed(1));

      return {
        status: 'pausa_almoco',
        label: 'Pausa Almoço (retorno às 14:07)',
        isLiveRunning: false,
        tempoEntreBipesMin: Number((rawTotalMs / 60000).toFixed(1)),
        tempoEntreBipesFormatado: formatDurationStandard(rawTotalMs / 60000),
        pausasDescontadasMin: totalPausasMin,
        pausasDescontadasFormatado: formatDurationStandard(totalPausasMin),
        elapsedActiveMin: res.intervaloDescontadoMinutos, // Congelado no valor até 13h!
        elapsedActiveFormatado: res.intervaloDescontadoFormatado,
        liveExceededMin: 0
      };
    }
  }

  if (nowMs >= expedienteEndMs) {
    // A partir das 16:40:
    if (lastBipMs >= expedienteEndMs) {
      // Retorno pós-16:40 ativado por novo bipe pós-16:40
      const res = calcularIntervaloComPausas({
        startMs: lastBipMs,
        endMs: nowMs,
        primeiroBipeAlmocoMs,
        pausasSupervisao: pausasSupervisaoHoje
      });
      return {
        status: 'ativo_pos_1640',
        label: 'Ativo pós-16:40',
        isLiveRunning: true,
        tempoEntreBipesMin: res.tempoEntreBipesMinutos,
        tempoEntreBipesFormatado: res.tempoEntreBipesFormatado,
        pausasDescontadasMin: res.pausasDescontadasMinutos,
        pausasDescontadasFormatado: res.pausasDescontadasFormatado,
        elapsedActiveMin: res.intervaloDescontadoMinutos,
        elapsedActiveFormatado: res.intervaloDescontadoFormatado,
        liveExceededMin: 0
      };
    } else {
      // Demais operadores: contagem congelada no valor até as 16:40
      const res = calcularIntervaloComPausas({
        startMs: lastBipMs,
        endMs: expedienteEndMs,
        primeiroBipeAlmocoMs,
        pausasSupervisao: pausasSupervisaoHoje
      });
      const rawTotalMs = Math.max(0, nowMs - lastBipMs);
      const totalPausasMs = Math.max(0, rawTotalMs - res.intervaloDescontadoMs);
      const totalPausasMin = Number((totalPausasMs / 60000).toFixed(1));

      return {
        status: 'expediente_parado',
        label: 'Expediente Parado (16:40)',
        isLiveRunning: false,
        tempoEntreBipesMin: Number((rawTotalMs / 60000).toFixed(1)),
        tempoEntreBipesFormatado: formatDurationStandard(rawTotalMs / 60000),
        pausasDescontadasMin: totalPausasMin,
        pausasDescontadasFormatado: formatDurationStandard(totalPausasMin),
        elapsedActiveMin: res.intervaloDescontadoMinutos, // Congelado no valor até 16:40!
        elapsedActiveFormatado: res.intervaloDescontadoFormatado,
        liveExceededMin: 0
      };
    }
  }

  // Operação normal (antes das 13h ou entre 14:07 e 16:40)
  const res = calcularIntervaloComPausas({
    startMs: lastBipMs,
    endMs: nowMs,
    primeiroBipeAlmocoMs,
    pausasSupervisao: pausasSupervisaoHoje
  });

  return {
    status: 'ativo',
    label: 'Em operação',
    isLiveRunning: true,
    tempoEntreBipesMin: res.tempoEntreBipesMinutos,
    tempoEntreBipesFormatado: res.tempoEntreBipesFormatado,
    pausasDescontadasMin: res.pausasDescontadasMinutos,
    pausasDescontadasFormatado: res.pausasDescontadasFormatado,
    elapsedActiveMin: res.intervaloDescontadoMinutos,
    elapsedActiveFormatado: res.intervaloDescontadoFormatado,
    liveExceededMin: 0
  };
}

/**
 * Retorna os limites da semana (Segunda-feira a Hoje/Domingo) no fuso America/Sao_Paulo.
 */
export function getSaoPauloWeekBoundaries(nowMs: number = Date.now()): {
  mondayDateStr: string;
  todayDateStr: string;
  mondayStartMs: number;
} {
  const boundaries = getSaoPauloDayBoundaries(nowMs);
  const now = new Date(`${boundaries.dateStr}T12:00:00-03:00`);
  const day = now.getDay(); // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado
  const diffToMonday = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now);
  monday.setDate(diffToMonday);

  const year = monday.getFullYear();
  const month = String(monday.getMonth() + 1).padStart(2, '0');
  const d = String(monday.getDate()).padStart(2, '0');
  const mondayDateStr = `${year}-${month}-${d}`;
  const mondayStartMs = new Date(`${mondayDateStr}T00:00:00-03:00`).getTime();

  return {
    mondayDateStr,
    todayDateStr: boundaries.dateStr,
    mondayStartMs
  };
}
