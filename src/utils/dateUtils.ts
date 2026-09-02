import { PeriodoFiltro } from '../types';

const SAO_PAULO_TZ = 'America/Sao_Paulo';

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
