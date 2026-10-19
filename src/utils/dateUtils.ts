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

/**
 * Calcula o tempo ativo (em milissegundos) trabalhado em um intervalo [startMs, endMs],
 * aplicando as regras operacionais no fuso America/Sao_Paulo:
 * 1. Pausa às 13:00
 * 2. Retorno antecipado no almoço se houve bipe entre 13:00 e 14:07 (retoma a partir do bipe)
 * 3. Retorno automático às 14:07 para os demais
 * 4. Parada às 16:40 para todos
 * 5. Retorno pós-16:40 exclusivamente a partir do bipe pós-16:40
 */
export function calcularTempoAtivoIntervalo(
  startMs: number,
  endMs: number,
  options: {
    primeiroBipeAlmocoMs?: number | null;
    primeiroBipePos1640Ms?: number | null;
  } = {}
): number {
  if (!startMs || !endMs || startMs >= endMs) return 0;

  const rawDiffMs = endMs - startMs;
  const { lunchStartMs, lunchAutoResumeMs, expedienteEndMs } = getSaoPauloDayBoundaries(startMs);

  // 1. Desconto do Almoço (13:00 às 14:07 ou retorno antecipado):
  const lunchResumeMs = options.primeiroBipeAlmocoMs
    ? Math.min(options.primeiroBipeAlmocoMs, lunchAutoResumeMs)
    : lunchAutoResumeMs;

  let lunchPauseDeduction = 0;
  if (startMs < lunchResumeMs) {
    const overlapStart = Math.max(startMs, lunchStartMs);
    const overlapEnd = Math.min(endMs, lunchResumeMs);
    if (overlapEnd > overlapStart) {
      lunchPauseDeduction = overlapEnd - overlapStart;
    }
  }

  // 2. Desconto da Parada das 16:40:
  // Se o intervalo iniciou antes das 16:40 e o bipe de fechamento ocorreu pós-16:40,
  // o período entre 16:40 e o novo bipe foi pausa e não entra no trabalho ativo.
  let tardePauseDeduction = 0;
  if (startMs < expedienteEndMs && endMs > expedienteEndMs) {
    tardePauseDeduction = endMs - expedienteEndMs;
  }

  return Math.max(0, rawDiffMs - lunchPauseDeduction - tardePauseDeduction);
}

/**
 * Mantém compatibilidade com chamadas antigas de desconto de almoço
 */
export function calcularDescontoAlmocoMs(startMs: number, endMs: number): number {
  if (!startMs || !endMs || startMs >= endMs) return 0;
  const raw = endMs - startMs;
  const active = calcularTempoAtivoIntervalo(startMs, endMs);
  return Math.max(0, raw - active);
}

export interface StatusOperadorAoVivo {
  status: 'sem_bipes' | 'encerrado' | 'pausa_almoco' | 'retorno_antecipado' | 'ativo' | 'expediente_parado' | 'ativo_pos_1640';
  label: string;
  isLiveRunning: boolean;
  elapsedActiveMin: number;
  liveExceededMin: number;
}

/**
 * Calcula o status e os tempos ativos ao vivo no momento atual
 */
export function calcularStatusOperadorAoVivo(params: {
  nowMs?: number;
  lastBipMs?: number | null;
  mediaMin?: number;
  bipesTodayTimestamps?: number[];
  isEncerrado?: boolean;
  encerradoEm?: string | null;
}): StatusOperadorAoVivo {
  const {
    nowMs = Date.now(),
    lastBipMs,
    mediaMin = 0,
    bipesTodayTimestamps = [],
    isEncerrado = false,
    encerradoEm = null
  } = params;

  if (!lastBipMs) {
    return {
      status: 'sem_bipes',
      label: 'Sem bipes no período',
      isLiveRunning: false,
      elapsedActiveMin: 0,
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
      label: 'Sem bipes no período',
      isLiveRunning: false,
      elapsedActiveMin: 0,
      liveExceededMin: 0
    };
  }

  // Encerramento manual de atividade
  if (isEncerrado) {
    const encMs = encerradoEm ? new Date(encerradoEm).getTime() : nowMs;
    const activeMs = calcularTempoAtivoIntervalo(lastBipMs, encMs);
    const elapsedActiveMin = Number((activeMs / 60000).toFixed(1));
    return {
      status: 'encerrado',
      label: 'Atividade encerrada',
      isLiveRunning: false,
      elapsedActiveMin,
      liveExceededMin: 0
    };
  }

  const hasEarlyLunchBeep = bipesTodayTimestamps.some(t => t >= lunchStartMs && t < lunchAutoResumeMs);

  let elapsedActiveMs = 0;
  let isLiveRunning = false;
  let status: StatusOperadorAoVivo['status'] = 'ativo';
  let label = 'No ritmo';

  if (nowMs < lunchStartMs) {
    // 1. Antes das 13:00: ativo
    elapsedActiveMs = Math.max(0, nowMs - lastBipMs);
    isLiveRunning = true;
    status = 'ativo';
  } else if (nowMs >= lunchStartMs && nowMs < lunchAutoResumeMs) {
    // 2. Entre 13:00 e 14:07:
    if (lastBipMs >= lunchStartMs) {
      // Retorno antecipado! Contagem ativa a partir desse bipe
      elapsedActiveMs = Math.max(0, nowMs - lastBipMs);
      isLiveRunning = true;
      status = 'retorno_antecipado';
      label = 'Ativo (Retorno Antecipado)';
    } else {
      // Pausa às 13:00: contagem interrompida
      elapsedActiveMs = Math.max(0, lunchStartMs - lastBipMs);
      isLiveRunning = false;
      status = 'pausa_almoco';
      label = 'Pausa Almoço (retorno às 14:07)';
    }
  } else if (nowMs >= lunchAutoResumeMs && nowMs < expedienteEndMs) {
    // 3. Entre 14:07 e 16:40: Retorno automático para todos
    if (hasEarlyLunchBeep || lastBipMs >= lunchStartMs) {
      elapsedActiveMs = Math.max(0, nowMs - lastBipMs);
    } else {
      elapsedActiveMs = Math.max(0, lunchStartMs - lastBipMs) + Math.max(0, nowMs - lunchAutoResumeMs);
    }
    isLiveRunning = true;
    status = 'ativo';
  } else {
    // 4. Às 16:40 em diante: Parada para todos
    if (lastBipMs >= expedienteEndMs) {
      // Retorno pós-16:40 exclusivamente para quem recebeu novo bipe
      elapsedActiveMs = Math.max(0, nowMs - lastBipMs);
      isLiveRunning = true;
      status = 'ativo_pos_1640';
      label = 'Ativo pós-16:40';
    } else {
      // Os demais permanecem com contagem parada!
      if (lastBipMs >= lunchAutoResumeMs) {
        elapsedActiveMs = Math.max(0, expedienteEndMs - lastBipMs);
      } else if (lastBipMs >= lunchStartMs) {
        elapsedActiveMs = Math.max(0, expedienteEndMs - lastBipMs);
      } else {
        elapsedActiveMs = Math.max(0, lunchStartMs - lastBipMs) + Math.max(0, expedienteEndMs - lunchAutoResumeMs);
      }
      isLiveRunning = false;
      status = 'expediente_parado';
      label = 'Expediente Parado (16:40)';
    }
  }

  const elapsedActiveMin = Number((elapsedActiveMs / 60000).toFixed(1));
  let liveExceededMin = 0;
  if (mediaMin > 0 && elapsedActiveMin > mediaMin) {
    liveExceededMin = Number((elapsedActiveMin - mediaMin).toFixed(1));
    if (isLiveRunning) {
      label = 'Acima da média';
    }
  }

  return { status, label, isLiveRunning, elapsedActiveMin, liveExceededMin };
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
