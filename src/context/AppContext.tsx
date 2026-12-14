import { SingleFlight } from '../utils/singleFlight';
import { QueryCache } from '../utils/queryCache';
import { pendingConfirmationId, completeConfirmation } from '../utils/pendingConfirmation';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { 
  Supervisor, 
  Separador, 
  CaixaBase, 
  Lancamento, 
  RankingSummary, 
  SSEMessage, 
  PeriodoFiltro, 
  TempoOcioso, 
  TipoTempoOcioso, 
  CaixasBaseStats, 
  CaixasBasePageResponse,
  MetricasProdutividadeOperador,
  ConfigTemposOperacao,
  TempoOperacao,
  RelatorioHistoricoBipesResponse,
  PeriodoHistoricoBipes,
  RegistroReinicioProdutividade,
  PreviaExclusaoMetricasAntigasResponse,
  ExcluirMetricasAntigasResponse
} from '../types';
import { getPeriodDates } from '../utils/dateUtils';
import { safeFetchJson, CD_LAST_ACTIVITY_KEY, CD_SESSION_EXPIRED_KEY, INACTIVITY_TIMEOUT_MS, getLastActivityTimestamp } from '../utils/apiUtils';

interface NotificationToast {
  id: string;
  message: string;
  sender: string;
  type: 'info' | 'success' | 'warning' | 'error';
  timestamp: string;
}

export const FELIPE_PETRA_SUPERVISOR: Supervisor = {
  id: 'sup_admin_felipe',
  name: 'Felipe Petra',
  email: 'petrafelipe28@gmail.com',
  cargo: 'Líder Logístico',
  turno: 'Manhã',
  avatarColor: '#6B1D2F',
  role: 'administrador',
  createdAt: '2026-01-01T00:00:00.000Z'
};

interface AppContextType {
  // Current user & Auth
  currentSupervisor: Supervisor | null;
  supervisores: Supervisor[];
  login: (email: string, password: string) => Promise<Supervisor>;
  logout: () => void;
  registerSupervisor: (data: {
    name: string;
    email: string;
    cargo: string;
    turno: Supervisor['turno'];
    role?: Supervisor['role'];
    avatarColor?: string;
    password: string;
    confirmPassword: string;
    adminKey?: string;
  }) => Promise<Supervisor>;
  updateSupervisor: (id: string, updates: Partial<Supervisor>, adminKey?: string) => Promise<Supervisor>;
  deleteSupervisor: (id: string, adminKey?: string) => Promise<void>;
  changePassword: (data: {
    email: string;
    currentPassword?: string;
    newPassword: string;
    confirmNewPassword: string;
    adminKey?: string;
  }) => Promise<void>;
  resetPassword: (data: {
    email: string;
    newPassword: string;
    confirmNewPassword: string;
    adminKey: string;
  }) => Promise<void>;
  verifyAdminKey: (key: string) => Promise<boolean>;
  resetAccountsToOnlyFelipe: (adminKey?: string) => Promise<void>;
  
  // Inactivity & Session Management (20 min)
  isSessionExpired: boolean;
  unlockSession: (password: string) => Promise<void>;
  recordActivity: () => void;
  
  // Real-time connection
  isConnected: boolean;
  onlineSupervisores: { name: string; email: string }[];
  notifications: NotificationToast[];
  addNotification: (message: string, sender?: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  addToast: (toast: { title?: string; message: string; type?: 'info' | 'success' | 'warning' | 'error' }) => void;
  dismissNotification: (id: string) => void;

  // Data collections
  lancamentos: Lancamento[];
  caixasBase: CaixaBase[];
  totalCaixasBase: number;
  caixasBaseRevision: number;
  isCaixasBaseReady: boolean;
  caixasBaseStats: CaixasBaseStats;
  separadores: Separador[];
  temposOciosos: TempoOcioso[];
  
  // Loading states
  isLoading: boolean;
  isCaixasLoading: boolean;
  
  // Actions - Lancamentos
  addLancamento: (data: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    observacoes?: string;
  }) => Promise<{ lancamento: Lancamento; isDuplicateWarning: boolean; previousLaunchCount: number }>;
  addLancamentoBatch: (entries: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    observacoes?: string;
  }[]) => Promise<{ lancamentos: Lancamento[]; totalInserted: number; duplicatesCount: number }>;
  updateLancamento: (id: string, updates: Partial<Lancamento>) => Promise<void>;
  deleteLancamento: (id: string) => Promise<void>;
  deleteLancamentosBatch: (ids: string[]) => Promise<{ deletedCount: number }>;
  updateLancamentosBatch: (ids: string[], updates: { separador_id?: string; observacoes?: string; itens?: number }) => Promise<{ updatedCount: number }>;
  
  // Actions - Base Geral
  lookupCaixa: (caixaCode: string) => Promise<{ found: boolean; caixa?: CaixaBase; jaLancada?: boolean; historicoLancamentos?: Lancamento[]; error?: string }>;
  addOrUpdateCaixa: (caixa: Omit<CaixaBase, 'id' | 'updatedAt'>) => Promise<void>;
  importCaixas: (rows: any[]) => Promise<{ inserted: number; updated: number; total: number }>;
  deleteCaixa: (id: string) => Promise<void>;
  clearBaseGeral: () => Promise<void>;
  fetchCaixasBasePage: (params: { page: number; pageSize?: number; search?: string; refresh?: boolean }) => Promise<CaixasBasePageResponse | null>;
  
  // Actions - Separadores
  addSeparador: (nome: string) => Promise<void>;
  updateSeparador: (id: string, updates: { nome?: string; ativo?: boolean }) => Promise<void>;
  deleteSeparador: (id: string) => Promise<void>;
  importSeparadores: (rows: any[]) => Promise<{ inserted: number; updated: number; total: number }>;

  // Actions - Tempo Ocioso & Pausas / Almoço
  iniciarTempoOcioso: (data: {
    separador_id: string;
    tipo?: TipoTempoOcioso;
    observacao?: string;
    hora_inicio?: string;
    data?: string;
  }) => Promise<TempoOcioso>;
  finalizarTempoOcioso: (id: string, observacao?: string, hora_fim?: string) => Promise<TempoOcioso>;
  addTempoOciosoManual: (data: {
    separador_id: string;
    tipo: TipoTempoOcioso;
    data: string;
    hora_inicio: string;
    hora_fim?: string;
    duracao_minutos?: number;
    observacao?: string;
  }) => Promise<TempoOcioso>;
  updateTempoOcioso: (id: string, updates: Partial<TempoOcioso>) => Promise<TempoOcioso>;
  deleteTempoOcioso: (id: string) => Promise<void>;
  
  // Metricas de Produtividade e Intervalos entre Lotes (Ao Vivo)
  metricasProdutividade: MetricasProdutividadeOperador[];
  configTemposOperacao: ConfigTemposOperacao;
  fetchMetricasProdutividade: (data?: string) => Promise<void>;
  updateConfigTemposOperacao: (limiarMinutos: number) => Promise<void>;
  fetchHistoricoBipes: (params: {
    periodo?: PeriodoHistoricoBipes;
    dataInicio?: string;
    dataFim?: string;
    operadorId?: string;
  }) => Promise<RelatorioHistoricoBipesResponse | null>;
  encerrarAtividade: (operadorId: string, observacao?: string) => Promise<{ success: boolean; message?: string }>;
  zerarMetricasProdutividade: (params: {
    colaboradorId?: string;
    periodo: 'hoje' | 'esta_semana';
    password: string;
    motivo?: string;
  }) => Promise<{ success: boolean; message: string; reinicio?: RegistroReinicioProdutividade; error?: string }>;
  getPreviaExclusaoMetricasAntigas: (dataCorte: string) => Promise<PreviaExclusaoMetricasAntigasResponse>;
  excluirMetricasAntigas: (params: {
    dataCorte: string;
    password: string;
    confirmacao: string;
  }) => Promise<ExcluirMetricasAntigasResponse>;

  // Ranking calculation
  getRanking: (periodo: PeriodoFiltro, customStart?: string, customEnd?: string, onlyActive?: boolean) => Promise<RankingSummary>;

  getCachedRanking: (periodo: PeriodoFiltro, customStart?: string, customEnd?: string, onlyActive?: boolean) => RankingSummary | undefined;

  // Theme Management
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  setTheme: (theme: 'dark' | 'light') => void;

  // System
  refreshAll: () => Promise<void>;
  resetDemoSeeds: () => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Theme State with localStorage persistence (Default: dark)
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('petra_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  useEffect(() => {
    try {
      if (theme === 'light') {
        document.documentElement.classList.add('light');
        document.documentElement.classList.remove('dark');
        document.documentElement.setAttribute('data-theme', 'light');
      } else {
        document.documentElement.classList.remove('light');
        document.documentElement.classList.add('dark');
        document.documentElement.setAttribute('data-theme', 'dark');
      }
      localStorage.setItem('petra_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setThemeState(prev => (prev === 'dark' ? 'light' : 'dark'));
  }, []);
  // Stored profile data is never proof of authentication; restore from the server.
  const [currentSupervisor, setCurrentSupervisor] = useState<Supervisor | null>(null);
  const [isSessionExpired, setIsSessionExpired] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const authGenerationRef = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const generation = authGenerationRef.current;
    const timer = setTimeout(() => {
      if (generation === authGenerationRef.current) setIsLoading(false);
      controller.abort();
    }, 12000);
    void safeFetchJson<Supervisor>('/api/auth/session', { signal: controller.signal }).then(user => {
      if (!controller.signal.aborted && generation === authGenerationRef.current) {
        setCurrentSupervisor(user);
        setIsSessionExpired(false);
      }
    }).catch(() => {
      if (!controller.signal.aborted && generation === authGenerationRef.current) setIsLoading(false);
    }).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, []);

  const lastActivityRef = useRef<number>(getLastActivityTimestamp());
  const lastWriteTimeRef = useRef<number>(0);
  const lastServerActivityRef = useRef<number>(0);

  // Registro de atividade em tempo real
  const recordActivity = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    if (currentSupervisor && now - lastServerActivityRef.current >= 60000) {
      lastServerActivityRef.current = now;
      void safeFetchJson('/api/auth/activity', { method: 'POST' }).catch(() => { /* Retry on the next throttled activity; never flood Redis. */ });
    }
    // Throttle escritas no storage a cada 3s para desempenho máximo
    if (now - lastWriteTimeRef.current > 3000) {
      lastWriteTimeRef.current = now;
      try {
        localStorage.setItem(CD_LAST_ACTIVITY_KEY, String(now));
        sessionStorage.setItem(CD_LAST_ACTIVITY_KEY, String(now));
      } catch {
        // ignore
      }
    }
  }, [currentSupervisor]);

  const [supervisores, setSupervisores] = useState<Supervisor[]>([]);
  const [onlineSupervisores, setOnlineSupervisores] = useState<{ name: string; email: string }[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [notifications, setNotifications] = useState<NotificationToast[]>([]);

  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [caixasBase, setCaixasBase] = useState<CaixaBase[]>([]);
  const [caixasBaseRevision, setCaixasBaseRevision] = useState(0);
  const [totalCaixasBase, setTotalCaixasBase] = useState<number>(0);
  const [isCaixasBaseReady, setIsCaixasBaseReady] = useState(false);
  const [caixasBaseStats, setCaixasBaseStats] = useState<CaixasBaseStats>({
    total: 0,
    totalSeparadas: 0,
    totalPendentes: 0
  });
  const [separadores, setSeparadores] = useState<Separador[]>([]);
  const [temposOciosos, setTemposOciosos] = useState<TempoOcioso[]>([]);
  const [metricasProdutividade, setMetricasProdutividade] = useState<MetricasProdutividadeOperador[]>([]);
  const [configTemposOperacao, setConfigTemposOperacao] = useState<ConfigTemposOperacao>({
    limiarPausaProlongadaMinutos: 60
  });
  const [isCaixasLoading, setIsCaixasLoading] = useState(false);

  // Save current supervisor to localStorage
  useEffect(() => {
    if (currentSupervisor) {
      localStorage.setItem('cd_current_supervisor', JSON.stringify(currentSupervisor));
    } else {
      localStorage.removeItem('cd_current_supervisor');
    }
  }, [currentSupervisor]);

  // Monitor de inatividade de 20 minutos (executa levemente a cada 5 segundos)
  useEffect(() => {
    if (!currentSupervisor) return;

    const checkInterval = setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastActivityRef.current;
      if (elapsed >= INACTIVITY_TIMEOUT_MS && !isSessionExpired) {
        setIsSessionExpired(true);
        try {
          localStorage.setItem(CD_SESSION_EXPIRED_KEY, 'true');
        } catch {
          // ignore
        }
      }
    }, 5000);

    return () => clearInterval(checkInterval);
  }, [currentSupervisor, isSessionExpired]);

  // Captura de atividade do usuário e sincronização entre abas
  useEffect(() => {
    if (!currentSupervisor) return;

    const handleUserActivity = () => {
      if (!isSessionExpired) {
        recordActivity();
      }
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === CD_LAST_ACTIVITY_KEY && e.newValue) {
        const val = Number(e.newValue);
        if (!isNaN(val)) {
          lastActivityRef.current = val;
        }
      }
      if (e.key === CD_SESSION_EXPIRED_KEY) {
        if (e.newValue === 'true') {
          setIsSessionExpired(true);
        } else if (e.newValue === null) {
          setIsSessionExpired(false);
        }
      }
    };

    const handleSessionExpiredEvent = () => {
      setIsSessionExpired(true);
      try {
        localStorage.setItem(CD_SESSION_EXPIRED_KEY, 'true');
      } catch {
        // ignore
      }
    };

    window.addEventListener('mousemove', handleUserActivity, { passive: true });
    window.addEventListener('mousedown', handleUserActivity, { passive: true });
    window.addEventListener('keydown', handleUserActivity, { passive: true });
    window.addEventListener('touchstart', handleUserActivity, { passive: true });
    window.addEventListener('scroll', handleUserActivity, { passive: true });
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('cd:session-expired', handleSessionExpiredEvent);

    return () => {
      window.removeEventListener('mousemove', handleUserActivity);
      window.removeEventListener('mousedown', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
      window.removeEventListener('scroll', handleUserActivity);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('cd:session-expired', handleSessionExpiredEvent);
    };
  }, [currentSupervisor, isSessionExpired, recordActivity]);

  const addNotification = (message: string, sender: string = 'Sistema', type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    const toast: NotificationToast = {
      id: `toast_${Date.now()}_${Math.random()}`,
      message,
      sender,
      type,
      timestamp: new Date().toISOString()
    };
    setNotifications(prev => [toast, ...prev.slice(0, 4)]);

    // Auto dismiss after 6 seconds
    setTimeout(() => {
      setNotifications(prev => prev.filter(t => t.id !== toast.id));
    }, 6000);
  };

  const addToast = (opts: { title?: string; message: string; type?: 'info' | 'success' | 'warning' | 'error' }) => {
    addNotification(opts.message, opts.title || 'Sistema', opts.type || 'info');
  };

  const dismissNotification = (id: string) => {
    setNotifications(prev => prev.filter(t => t.id !== id));
  };

  const isFetchingRef = useRef(false);

  // Consulta das métricas de produtividade e intervalos entre lotes
  const fetchMetricasProdutividade = useCallback(async (data?: string) => {
    try {
      const emailParam = currentSupervisor?.email ? `&user_email=${encodeURIComponent(currentSupervisor.email)}` : '';
      const dateParam = data ? `?data=${encodeURIComponent(data)}` : '?data=' + new Date().toISOString().split('T')[0];
      const res = await fetch(`/api/tempos-operacao/metricas${dateParam}${emailParam}`);
      if (res.ok) {
        const json = await res.json();
        setMetricasProdutividade(Array.isArray(json) ? json : []);
      }
    } catch (err) {
      console.warn('Notice fetching metricas produtividade:', err);
    }
  }, [currentSupervisor?.email]);

  const updateConfigTemposOperacao = async (limiarMinutos: number) => {
    const res = await safeFetchJson<ConfigTemposOperacao>('/api/tempos-operacao/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        limiarPausaProlongadaMinutos: limiarMinutos,
        user_email: currentSupervisor?.email
      })
    }, 'Erro ao salvar configuração de pausas prolongadas');
    if (res) {
      setConfigTemposOperacao(res);
    }
  };

  const fetchHistoricoBipes = useCallback(async (params: {
    periodo?: PeriodoHistoricoBipes;
    dataInicio?: string;
    dataFim?: string;
    operadorId?: string;
  }): Promise<RelatorioHistoricoBipesResponse | null> => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const q = new URLSearchParams();
      if (params.periodo) q.set('periodo', params.periodo);
      if (params.dataInicio) q.set('dataInicio', params.dataInicio);
      if (params.dataFim) q.set('dataFim', params.dataFim);
      if (params.operadorId) q.set('operador_id', params.operadorId);
      if (currentSupervisor?.email) q.set('user_email', currentSupervisor.email);

      const res = await fetch(`/api/tempos-operacao/historico-bipes?${q.toString()}`, { signal: controller.signal });
      if (res.ok) {
        const json = await res.json();
        return json as RelatorioHistoricoBipesResponse;
      }
    } catch (err) {
      console.warn('Erro ao consultar histórico consolidado de bipes:', err);
    } finally { window.clearTimeout(timeout); }
    return null;
  }, [currentSupervisor?.email]);

  const encerrarAtividade = useCallback(async (operadorId: string, observacao?: string): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await safeFetchJson<{
        success: boolean;
        jaEncerrado?: boolean;
        estado?: any;
        metricas?: MetricasProdutividadeOperador[];
        error?: string;
      }>(
        '/api/tempos-operacao/encerrar-atividade',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operadorId,
            observacao,
            user_email: currentSupervisor?.email
          })
        },
        'Erro ao encerrar atividade do separador'
      );

      if (res && res.success) {
        if (Array.isArray(res.metricas)) {
          setMetricasProdutividade(res.metricas);
        } else {
          fetchMetricasProdutividade();
        }
        return {
          success: true,
          message: res.jaEncerrado
            ? 'Atividade deste colaborador já estava encerrada hoje.'
            : 'Atividade encerrada com sucesso! O tempo ocioso foi congelado.'
        };
      }
      return {
        success: false,
        message: res?.error || 'Não foi possível encerrar a atividade do colaborador.'
      };
    } catch (err: any) {
      console.error('Erro em encerrarAtividade:', err);
      return {
        success: false,
        message: err?.message || 'Falha de conexão ao salvar encerramento de atividade.'
      };
    }
  }, [currentSupervisor?.email, fetchMetricasProdutividade]);

  const zerarMetricasProdutividade = useCallback(async (params: {
    colaboradorId?: string;
    periodo: 'hoje' | 'esta_semana';
    password: string;
    motivo?: string;
  }): Promise<{ success: boolean; message: string; reinicio?: RegistroReinicioProdutividade; error?: string }> => {
    try {
      const email = currentSupervisor?.email;
      if (!email) {
        return { success: false, message: 'Usuário não autenticado.', error: 'Sessão expirada. Faça login novamente.' };
      }

      const res = await fetch('/api/tempos-operacao/zerar-metricas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-email': email
        },
        body: JSON.stringify({
          colaboradorId: params.colaboradorId || 'todos',
          periodo: params.periodo,
          password: params.password,
          motivo: params.motivo,
          email
        })
      });

      const data = await res.json();
      if (!res.ok) {
        return {
          success: false,
          message: data?.error || 'Erro ao processar zeragem de métricas.',
          error: data?.error
        };
      }

      if (Array.isArray(data.metricas)) {
        setMetricasProdutividade(data.metricas);
      } else {
        await fetchMetricasProdutividade();
      }

      return {
        success: true,
        message: data.message || 'Métricas zeradas com sucesso!',
        reinicio: data.reinicio
      };
    } catch (err: any) {
      console.error('Erro ao chamar zerarMetricasProdutividade:', err);
      return {
        success: false,
        message: err?.message || 'Falha de comunicação com o servidor ao zerar métricas.',
        error: err?.message
      };
    }
  }, [currentSupervisor?.email, fetchMetricasProdutividade]);

  const getPreviaExclusaoMetricasAntigas = useCallback(async (dataCorte: string): Promise<PreviaExclusaoMetricasAntigasResponse> => {
    const emailParam = currentSupervisor?.email ? `&user_email=${encodeURIComponent(currentSupervisor.email)}` : '';
    const res = await safeFetchJson<PreviaExclusaoMetricasAntigasResponse>(
      `/api/tempos-operacao/previa-exclusao-antigas?dataCorte=${encodeURIComponent(dataCorte)}${emailParam}`,
      undefined,
      'Erro ao carregar prévia de exclusão de métricas antigas'
    );
    return res;
  }, [currentSupervisor?.email]);

  const excluirMetricasAntigas = useCallback(async (params: {
    dataCorte: string;
    password: string;
    confirmacao: string;
  }): Promise<ExcluirMetricasAntigasResponse> => {
    const email = currentSupervisor?.email;
    if (!email) {
      throw new Error('Sessão expirada. Faça login novamente.');
    }
    const res = await fetch('/api/tempos-operacao/excluir-metricas-antigas', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-email': email
      },
      body: JSON.stringify({
        dataCorte: params.dataCorte,
        password: params.password,
        confirmacao: params.confirmacao,
        email
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Erro ao processar exclusão de métricas antigas.');
    }
    await fetchMetricasProdutividade();
    return data;
  }, [currentSupervisor?.email, fetchMetricasProdutividade]);

  // Fetch all initial data
  const fetchData = useCallback(async () => {
    if (isFetchingRef.current) {
      console.log('⚡ [Economia] Ignorando chamada concorrente de fetchData.');
      return;
    }
    isFetchingRef.current = true;

    try {
      // Todas as rotas de inicialização possuem limitação segura
      // Each completed response publishes independently; one slow route cannot hold the others.
      const tasks = [
        fetch('/api/separadores?all=true').then(async response => {
          // Publish confirmed names as soon as this request finishes, independently of boxes.
          if (response.ok) {
            const payload = await response.clone().json();
            const rows = Array.isArray(payload) ? payload : payload.data;
            if (Array.isArray(rows) && rows.every(s => typeof s.id === 'string' && typeof s.nome === 'string')) {
              setSeparadores(rows);
            }
          }
          return response;
        }),
        fetch('/api/lancamentos?limit=50&page=1').then(async lancRes => {
          if (lancRes.ok) {
            const data = await lancRes.json();
            setLancamentos(Array.isArray(data) ? data : (data.data || []));
          }

        }),
        fetch('/api/caixas_base?limit=50&offset=0&page=1').then(async caixasRes => {
          if (caixasRes.ok) {
            const json = await caixasRes.json();
            setCaixasBase(json.data || []);
            const total = json.totalBase ?? json.total;
            if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) throw new Error('Contagem da base indisponível.');
            setTotalCaixasBase(total);
            setIsCaixasBaseReady(true);
            setCaixasBaseStats({
              total,
              totalSeparadas: json.totalSeparadas || 0,
              totalPendentes: json.totalPendentes !== undefined ? json.totalPendentes : total - (json.totalSeparadas || 0)
            });
          }
          // Status reads cached metadata only; never scan Firebase just to render a badge.
          if (!caixasRes.ok) {
            try {
              const statusResponse = await fetch('/api/firebase/status');
              if (statusResponse.ok) {
                const status = await statusResponse.json();
                const knownTotal = status.caixasBase?.ready
                  ? status.counts?.caixas_base
                  : status.caixasBase?.snapshotCount;
                if (typeof knownTotal === 'number' && Number.isInteger(knownTotal) && knownTotal >= 0) {
                  setTotalCaixasBase(knownTotal);
                }
              }
            } catch (error) {
              console.warn('Contagem em cache indisponível:', error);
            }
          }

        }),
        fetch('/api/auth/supervisores?limit=50').then(async supRes => {
          if (supRes.ok) {
            const data = await supRes.json();
            const list: Supervisor[] = Array.isArray(data) ? data : (data.data || []);
            const hasFelipe = list.some(s => s.id === 'sup_admin_felipe' || s.email?.toLowerCase() === 'petrafelipe28@gmail.com');
            const finalSups = hasFelipe ? list : [FELIPE_PETRA_SUPERVISOR, ...list];
            setSupervisores(finalSups);
            setCurrentSupervisor(prev => {
              if (!prev) return null;
              const found = finalSups.find(s => s.id === prev.id || s.email.toLowerCase() === prev.email.toLowerCase());
              return found || prev;
            });
          }

        }),
        fetch('/api/tempo_ocioso?limit=50').then(async tempoRes => {
          if (tempoRes.ok) {
            const data = await tempoRes.json();
            setTemposOciosos(Array.isArray(data) ? data : (data.data || []));
          }

        }),
        fetch('/api/tempos-operacao/config').then(async cfgRes => {
          if (cfgRes.ok) {
            const cfgData = await cfgRes.json();
            if (cfgData && typeof cfgData.limiarPausaProlongadaMinutos === 'number') {
              setConfigTemposOperacao(cfgData);
            }
          }

        }),
      ];
      void fetchMetricasProdutividade();
      const results = await Promise.allSettled(tasks);
      results.forEach(result => { if (result.status === 'rejected') console.error('Falha no carregamento de uma seção:', result.reason); });
    } catch (err) {
      console.error('Error loading data:', err);
    } finally {
      setIsLoading(false);
      isFetchingRef.current = false;
    }
  }, []);

  const fetchCaixasBasePage = useCallback(async (params: { page: number; pageSize?: number; search?: string; refresh?: boolean }): Promise<CaixasBasePageResponse | null> => {
    setIsCaixasLoading(true);
    try {
      const page = Math.max(1, params.page || 1);
      // Trava rígida de segurança: limite restrito a no máximo 50 caixas por busca
      const limit = Math.min(Math.max(1, params.pageSize || 50), 50);
      const offset = (page - 1) * limit;
      const searchParam = params.search && params.search.trim() ? `&search=${encodeURIComponent(params.search.trim())}` : '';
      const refreshParam = params.refresh ? '&refresh=true' : '';
      const res = await fetch(`/api/caixas_base?limit=${limit}&offset=${offset}&page=${page}${searchParam}${refreshParam}`);
      if (res.ok) {
        const json: CaixasBasePageResponse = await res.json();
        setCaixasBase(json.data || []);
        const totalBase = json.totalBase ?? (!params.search?.trim() ? json.total : undefined);
        if (typeof totalBase !== 'number' || !Number.isFinite(totalBase) || totalBase < 0) throw new Error('Contagem da base indisponível.');
        setTotalCaixasBase(totalBase);
        setIsCaixasBaseReady(true);
        setCaixasBaseStats({
          total: totalBase,
          totalSeparadas: json.totalSeparadas || 0,
          totalPendentes: json.totalPendentes !== undefined ? json.totalPendentes : totalBase - (json.totalSeparadas || 0)
        });
        return json;
      }
    } catch (err) {
      console.error('Error fetching caixas page:', err);
    } finally {
      setIsCaixasLoading(false);
    }
    return null;
  }, []);

  // Fetch protected sections only after the server has authenticated the account.
  useEffect(() => {
    if (currentSupervisor?.id) void fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSupervisor?.id]);

  // Connect to SSE stream for real-time multi-user updates
  useEffect(() => {
    if (!currentSupervisor) return;

    const query = new URLSearchParams({
      name: currentSupervisor.name,
      email: currentSupervisor.email
    }).toString();

    let eventSource: EventSource | null = null;
    let reconnectTimeout: any = null;
    let metricsTimer: ReturnType<typeof setTimeout> | undefined;
    let metricsDirty = false;
    const scheduleMetrics = () => {
      metricsDirty = true;
      if (document.visibilityState !== 'visible' || metricsTimer) return;
      metricsTimer = setTimeout(() => {
        metricsTimer = undefined;
        if (document.visibilityState !== 'visible') return;
        metricsDirty = false;
        void fetchMetricasProdutividade();
      }, 5000);
    };
    const resumeMetrics = () => { if(metricsDirty) scheduleMetrics(); };
    document.addEventListener('visibilitychange', resumeMetrics);

    const connectSSE = () => {
      try {
        eventSource = new EventSource(`/api/events?${query}`);

        eventSource.onopen = () => {
          setIsConnected(true);
        };

        eventSource.onmessage = (event) => {
          try {
            if (!event.data || event.data.startsWith(':')) return; // ignore comments/heartbeats
            const sse: SSEMessage = JSON.parse(event.data);

            if (sse.payload?.baseStats) setCaixasBaseStats(sse.payload.baseStats);
            switch (sse.type) {
              case 'LANCAMENTO_CREATED': {
                const { lancamento, warning } = sse.payload;
                setLancamentos(prev => {
                  const exists = prev.some(l => l.id === lancamento.id);
                  if (exists) return prev;
                  return [lancamento, ...prev];
                });
                scheduleMetrics();

                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `Lançou caixa ${lancamento.caixa} (${lancamento.itens} itens) para ${lancamento.separador_nome}`,
                    sse.sender,
                    'info'
                  );
                }
                break;
              }

              case 'LANCAMENTOS_BATCH_CREATED': {
                const { lancamentos: newItems, count } = sse.payload;
                if (Array.isArray(newItems) && newItems.length > 0) {
                  setLancamentos(prev => {
                    const existingIds = new Set(prev.map(l => l.id));
                    const toAdd = newItems.filter(l => !existingIds.has(l.id));
                    return toAdd.length ? [...toAdd, ...prev] : prev;
                  });
                }
                // Administrative picking has no synthetic beep intervals.
                if(!sse.payload.administrativePicking)scheduleMetrics();
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `Lançou lote com ${count || newItems?.length || 'vários'} picklists`,
                    sse.sender,
                    'info'
                  );
                }
                break;
              }

              case 'LANCAMENTO_UPDATED': {
                const { lancamento } = sse.payload;
                setLancamentos(prev => prev.map(l => l.id === lancamento.id ? lancamento : l));
                break;
              }

              case 'LANCAMENTO_DELETED': {
                scheduleMetrics();
                const { id } = sse.payload;
                setLancamentos(prev => prev.filter(l => l.id !== id));
                break;
              }

              case 'LANCAMENTOS_BULK_DELETED': {
                scheduleMetrics();
                const { ids } = sse.payload;
                if (Array.isArray(ids)) {
                  const idSet = new Set(ids);
                  setLancamentos(prev => prev.filter(l => !idSet.has(l.id)));
                }
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `Excluiu lote de ${sse.payload.count || ids?.length || 'vários'} lançamentos`,
                    sse.sender,
                    'warning'
                  );
                }
                break;
              }

              case 'LANCAMENTOS_BULK_UPDATED': {
                const { updated } = sse.payload;
                if (Array.isArray(updated)) {
                  const updatedMap = new Map(updated.map((u: Lancamento) => [u.id, u]));
                  setLancamentos(prev => prev.map(l => updatedMap.get(l.id) || l));
                }
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `Atualizou lote de ${sse.payload.count || updated?.length || 'vários'} lançamentos`,
                    sse.sender,
                    'info'
                  );
                }
                break;
              }

              case 'BASE_IMPORTED': {
                fetchData();
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    sse.payload.action === 'cleared'
                      ? 'Base geral foi limpa'
                      : `Importou nova base (${sse.payload.count || 'múltiplas'} caixas)`,
                    sse.sender,
                    'warning'
                  );
                }
                break;
              }

              case 'CAIXA_UPDATED': {
                setCaixasBaseRevision(revision => revision + 1);
                const updatedCaixa = sse.payload;
                setCaixasBase(prev => {
                  const idx = prev.findIndex(c => c.caixa === updatedCaixa.caixa);
                  if (idx >= 0) {
                    const copy = [...prev];
                    copy[idx] = updatedCaixa;
                    return copy;
                  }
                  return [updatedCaixa, ...prev];
                });
                break;
              }

              case 'SEPARADOR_CREATED': {
                const newSep: Separador = sse.payload;
                if (!newSep || !newSep.id) break;
                setSeparadores(prev => {
                  if (prev.some(s => s.id === newSep.id || s.nome.trim().toLowerCase() === newSep.nome.trim().toLowerCase())) {
                    return prev;
                  }
                  return [...prev, newSep];
                });
                break;
              }

              case 'SEPARADOR_UPDATED': {
                const updated = sse.payload;
                setSeparadores(prev => prev.map(s => s.id === updated.id ? updated : s));
                break;
              }

              case 'SEPARADOR_DELETED': {
                const { id } = sse.payload;
                setSeparadores(prev => prev.filter(s => s.id !== id));
                break;
              }

              case 'SEPARADORES_IMPORTED': {
                fetchData();
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `Importou planilha de colaboradores (${sse.payload.count || 'múltiplos'} registros)`,
                    sse.sender,
                    'info'
                  );
                }
                break;
              }

              case 'SUPERVISOR_CREATED': {
                const newSup: Supervisor = sse.payload;
                setSupervisores(prev => {
                  if (prev.some(s => s.id === newSup.id)) return prev;
                  return [...prev, newSup];
                });
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `Novo supervisor cadastrado: ${newSup.name} (${newSup.cargo || 'Supervisor'})`,
                    sse.sender,
                    'info'
                  );
                }
                break;
              }

              case 'SUPERVISOR_UPDATED': {
                const updatedSup: Supervisor = sse.payload;
                setSupervisores(prev => prev.map(s => s.id === updatedSup.id ? updatedSup : s));
                if (currentSupervisor.id === updatedSup.id) {
                  setCurrentSupervisor(updatedSup);
                }
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `Dados do supervisor ${updatedSup.name} foram atualizados`,
                    sse.sender,
                    'info'
                  );
                }
                break;
              }

              case 'SUPERVISOR_DELETED': {
                const { id, name } = sse.payload;
                setSupervisores(prev => prev.filter(s => s.id !== id));
                if (currentSupervisor?.id === id) {
                  sessionStorage.removeItem('cd_auth_session');
                  localStorage.removeItem('cd_current_supervisor');
                  setCurrentSupervisor(null);
                  addNotification(
                    `Perfil (${name}) removido. Selecione uma conta e digite a senha.`,
                    'Sistema',
                    'info'
                  );
                } else if (sse.sender !== currentSupervisor?.name) {
                  addNotification(
                    `Supervisor ${name} foi removido do sistema`,
                    sse.sender,
                    'warning'
                  );
                }
                break;
              }

              case 'SUPERVISORS_RESET': {
                setSupervisores([FELIPE_PETRA_SUPERVISOR]);
                if (currentSupervisor?.email.toLowerCase() !== 'petrafelipe28@gmail.com') {
                  sessionStorage.removeItem('cd_auth_session');
                  localStorage.removeItem('cd_current_supervisor');
                  setCurrentSupervisor(null);
                }
                addNotification(
                  'Base de contas sincronizada: apenas Felipe Petra ativo.',
                  'Sistema',
                  'success'
                );
                break;
              }

              case 'SUPERVISOR_PRESENCE': {
                if (sse.payload.activeSupervisors) {
                  setOnlineSupervisores(sse.payload.activeSupervisors);
                }
                break;
              }

              case 'TEMPO_OCIOSO_STARTED': {
                const item: TempoOcioso = sse.payload;
                setTemposOciosos(prev => {
                  const filtered = prev.filter(t => t.id !== item.id);
                  return [item, ...filtered];
                });
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `${item.separador_nome} iniciou pausa (${item.tipo}) às ${item.hora_inicio}`,
                    sse.sender,
                    'info'
                  );
                }
                break;
              }

              case 'TEMPO_OCIOSO_FINISHED': {
                const item: TempoOcioso = sse.payload;
                setTemposOciosos(prev => prev.map(t => t.id === item.id ? item : t));
                if (sse.sender !== currentSupervisor.name) {
                  addNotification(
                    `${item.separador_nome} retornou da pausa (${item.tipo}) às ${item.hora_fim}${item.duracao_minutos ? ` (${item.duracao_minutos} min)` : ''}`,
                    sse.sender,
                    'success'
                  );
                }
                break;
              }

              case 'TEMPO_OCIOSO_CREATED': {
                const item: TempoOcioso = sse.payload;
                setTemposOciosos(prev => [item, ...prev.filter(t => t.id !== item.id)]);
                break;
              }

              case 'TEMPO_OCIOSO_UPDATED': {
                const item: TempoOcioso = sse.payload;
                setTemposOciosos(prev => prev.map(t => t.id === item.id ? item : t));
                break;
              }

              case 'TEMPO_OCIOSO_DELETED': {
                const { id } = sse.payload;
                setTemposOciosos(prev => prev.filter(t => t.id !== id));
                break;
              }

              case 'TEMPO_OPERACAO_RECORDED':
              case 'ATIVIDADE_OPERADOR_ENCERRADA':
              case 'ATIVIDADE_OPERADOR_REABERTA':
              case 'PRODUTIVIDADE_ZERADA':
              case 'METRICAS_ANTIGAS_EXCLUIDAS': {
                scheduleMetrics();
                break;
              }

              case 'CONFIG_TEMPOS_OPERACAO_UPDATED': {
                if (sse.payload && typeof sse.payload.limiarPausaProlongadaMinutos === 'number') {
                  setConfigTemposOperacao(sse.payload);
                }
                break;
              }

              case 'FULL_SYNC': {
                fetchData();
                break;
              }
            }
          } catch (err) {
            console.warn('Error parsing SSE data:', err);
          }
        };

        eventSource.onerror = () => {
          setIsConnected(false);
          if (eventSource) {
            eventSource.close();
          }
          // Reconnect after 3 seconds
          reconnectTimeout = setTimeout(connectSSE, 3000);
        };
      } catch (err) {
        setIsConnected(false);
        reconnectTimeout = setTimeout(connectSSE, 3000);
      }
    };

    connectSSE();

    return () => {
      if (eventSource) eventSource.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (metricsTimer) clearTimeout(metricsTimer);
      document.removeEventListener('visibilitychange', resumeMetrics);
    };
  }, [currentSupervisor?.id, currentSupervisor?.name, currentSupervisor?.email, fetchData, fetchMetricasProdutividade]);

  // Auth methods
  const login = async (email: string, password: string): Promise<Supervisor> => {
    authGenerationRef.current++;
    const data = await safeFetchJson<{ success: boolean; supervisor: Supervisor }>(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      },
      'Erro ao realizar login'
    );
    setCurrentSupervisor(data.supervisor);
    sessionStorage.setItem('cd_auth_session', JSON.stringify(data.supervisor));
    localStorage.setItem('cd_current_supervisor', JSON.stringify(data.supervisor));

    // Reinicia o ciclo de inatividade de 20 minutos
    const now = Date.now();
    lastActivityRef.current = now;
    lastWriteTimeRef.current = now;
    try {
      localStorage.setItem(CD_LAST_ACTIVITY_KEY, String(now));
      sessionStorage.setItem(CD_LAST_ACTIVITY_KEY, String(now));
      localStorage.removeItem(CD_SESSION_EXPIRED_KEY);
    } catch {
      // ignore
    }
    setIsSessionExpired(false);

    await fetchData();
    return data.supervisor;
  };

  const unlockSession = async (password: string): Promise<void> => {
    if (!currentSupervisor) {
      throw new Error('Nenhuma conta ativa para desbloquear.');
    }
    const result = await safeFetchJson<{ success: boolean; supervisor: Supervisor; unlockedAt: number }>(
      '/api/auth/unlock-session',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: currentSupervisor.email,
          password
        })
      },
      'Erro ao desbloquear sessão'
    );

    const updated = result.supervisor || currentSupervisor;
    setCurrentSupervisor(updated);
    sessionStorage.setItem('cd_auth_session', JSON.stringify(updated));
    localStorage.setItem('cd_current_supervisor', JSON.stringify(updated));

    // Reinicia o ciclo de inatividade de 20 minutos
    const now = Date.now();
    lastActivityRef.current = now;
    lastWriteTimeRef.current = now;
    try {
      localStorage.setItem(CD_LAST_ACTIVITY_KEY, String(now));
      sessionStorage.setItem(CD_LAST_ACTIVITY_KEY, String(now));
      localStorage.removeItem(CD_SESSION_EXPIRED_KEY);
    } catch {
      // ignore
    }
    setIsSessionExpired(false);

    addNotification('Sessão revalidada com sucesso! Você tem mais 20 minutos de atividade.', 'Segurança Operacional', 'success');
  };

  const logout = async () => {
    authGenerationRef.current++;
    try {
      await safeFetchJson('/api/auth/logout', { method: 'POST' });
    } catch {
      addNotification('Não foi possível encerrar a sessão no servidor. Tente novamente.', 'Sessão', 'error');
      return;
    }
    sessionStorage.removeItem('cd_auth_session');
    localStorage.removeItem('cd_current_supervisor');
    try {
      localStorage.removeItem(CD_LAST_ACTIVITY_KEY);
      sessionStorage.removeItem(CD_LAST_ACTIVITY_KEY);
      localStorage.removeItem(CD_SESSION_EXPIRED_KEY);
    } catch {
      // ignore
    }
    setIsSessionExpired(false);
    setCurrentSupervisor(null);
  };

  const registerSupervisor = async (data: {
    name: string;
    email: string;
    cargo: string;
    turno: Supervisor['turno'];
    role?: Supervisor['role'];
    avatarColor?: string;
    password: string;
    confirmPassword: string;
    adminKey?: string;
  }): Promise<Supervisor> => {
    const newSup = await safeFetchJson<Supervisor>(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          requesterEmail: currentSupervisor?.email
        })
      },
      'Erro ao cadastrar funcionário'
    );
    setSupervisores(prev => {
      if (prev.some(s => s.id === newSup.id)) return prev;
      return [...prev, newSup];
    });
    return newSup;
  };

  const updateSupervisor = async (id: string, updates: Partial<Supervisor>, adminKey?: string): Promise<Supervisor> => {
    const updatedSup = await safeFetchJson<Supervisor>(
      `/api/auth/supervisores/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...updates,
          requesterEmail: currentSupervisor?.email,
          adminKey
        })
      },
      'Erro ao atualizar funcionário'
    );
    if (!updatedSup || !updatedSup.id) {
      throw new Error('Servidor retornou resposta inválida ao atualizar funcionário.');
    }
    setSupervisores(prev => prev.map(s => s.id === id ? { ...s, ...updatedSup } : s));
    if (currentSupervisor?.id === id) {
      const merged = { ...currentSupervisor, ...updatedSup };
      setCurrentSupervisor(merged);
      sessionStorage.setItem('cd_auth_session', JSON.stringify(merged));
    }
    return updatedSup;
  };

  const deleteSupervisor = async (id: string, adminKey?: string): Promise<void> => {
    const query = new URLSearchParams({
      requesterEmail: currentSupervisor?.email || '',
      adminKey: adminKey || ''
    }).toString();
    await safeFetchJson(
      `/api/auth/supervisores/${id}?${query}`,
      {
        method: 'DELETE'
      },
      'Erro ao excluir funcionário'
    );
    setSupervisores(prev => prev.filter(s => s.id !== id));
    if (currentSupervisor?.id === id) {
      logout();
    }
  };

  const changePassword = async (data: {
    email: string;
    currentPassword?: string;
    newPassword: string;
    confirmNewPassword: string;
    adminKey?: string;
  }): Promise<void> => {
    await safeFetchJson(
      '/api/auth/change-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          requesterEmail: currentSupervisor?.email
        })
      },
      'Erro ao alterar senha'
    );
  };

  const resetPassword = async (data: {
    email: string;
    newPassword: string;
    confirmNewPassword: string;
    adminKey: string;
  }): Promise<void> => {
    await safeFetchJson(
      '/api/auth/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      },
      'Erro ao redefinir senha'
    );
  };

  const verifyAdminKey = async (key: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/verify-admin-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key })
      });
      return res.ok;
    } catch {
      return false;
    }
  };

  const resetAccountsToOnlyFelipe = async (adminKey?: string): Promise<void> => {
    const res = await safeFetchJson<{ success: boolean; supervisor: Supervisor; supervisores: Supervisor[] }>(
      '/api/auth/reset-to-only-felipe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminKey })
      },
      'Erro ao redefinir contas'
    );
    if (res.supervisores) {
      setSupervisores(res.supervisores);
    }
  };

  // Lancamentos Actions
  const addLancamento = async (data: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    observacoes?: string;
  }) => {
    if (isSessionExpired) {
      throw new Error('Sessão expirada por inatividade de 20 minutos. Por favor, confirme sua senha.');
    }
    recordActivity();
    const supervisor = currentSupervisor || (supervisores.length > 0 ? supervisores[0] : FELIPE_PETRA_SUPERVISOR);

    const confirmationPayload = { data, autor: supervisor.name, autor_email: supervisor.email };
    const confirmacaoId = pendingConfirmationId('single', confirmationPayload);

    const result = await safeFetchJson<{
      lancamento: Lancamento;
      isDuplicateWarning: boolean;
      previousLaunchCount: number;
    }>(
      '/api/lancamentos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmacaoId,
          ...data,
          autor: supervisor.name,
          autor_email: supervisor.email
        })
      },
      'Erro ao salvar lançamento'
    );

    setLancamentos(prev => {
      const exists = prev.some(l => l.id === result.lancamento.id);
      if (exists) return prev;
      return [result.lancamento, ...prev];
    });

    completeConfirmation('single', confirmacaoId);
    return result;
  };

  const addLancamentoBatch = async (entries: {
    separador_id: string;
    caixa: string;
    pedido?: string;
    itens?: number;
    observacoes?: string;
  }[]) => {
    if (isSessionExpired) {
      throw new Error('Sessão expirada por inatividade de 20 minutos. Por favor, confirme sua senha.');
    }
    recordActivity();
    const supervisor = currentSupervisor || (supervisores.length > 0 ? supervisores[0] : FELIPE_PETRA_SUPERVISOR);

    const confirmationPayload = { entries, autor: supervisor.name, autor_email: supervisor.email };
    const confirmacaoId = pendingConfirmationId('batch', confirmationPayload);

    const result = await safeFetchJson<{
      lancamentos: Lancamento[];
      totalInserted: number;
      duplicatesCount: number;
    }>(
      '/api/lancamentos/batch',
      {
        method: 'POST',
        signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmacaoId,
          entries,
          autor: supervisor.name,
          autor_email: supervisor.email
        })
      },
      'Erro ao salvar lote de lançamentos'
    );

    if (result.lancamentos && Array.isArray(result.lancamentos)) {
      setLancamentos(prev => {
        const existingIds = new Set(prev.map(l => l.id));
        const toAdd = result.lancamentos.filter((l: Lancamento) => !existingIds.has(l.id));
        return [...toAdd, ...prev];
      });
    }

    completeConfirmation('batch', confirmacaoId);
    return result;
  };

  const updateLancamento = async (id: string, updates: Partial<Lancamento>) => {
    const updated = await safeFetchJson<Lancamento>(
      `/api/lancamentos/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      },
      'Erro ao atualizar lançamento'
    );
    setLancamentos(prev => prev.map(l => l.id === id ? updated : l));
  };

  const deleteLancamento = async (id: string) => {
    await safeFetchJson(
      `/api/lancamentos/${id}`,
      {
        method: 'DELETE'
      },
      'Erro ao excluir lançamento'
    );
    setLancamentos(prev => prev.filter(l => l.id !== id));
  };

  const deleteLancamentosBatch = async (ids: string[]) => {
    if (!ids || ids.length === 0) return { deletedCount: 0 };
    const result = await safeFetchJson<{ deletedCount: number }>(
      '/api/lancamentos/bulk-delete',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids,
          autor: currentSupervisor?.name || 'Supervisor'
        })
      },
      'Erro ao excluir lote de lançamentos'
    );
    const idSet = new Set(ids);
    setLancamentos(prev => prev.filter(l => !idSet.has(l.id)));
    return { deletedCount: result.deletedCount || ids.length };
  };

  const updateLancamentosBatch = async (ids: string[], updates: { separador_id?: string; observacoes?: string; itens?: number }) => {
    if (!ids || ids.length === 0) return { updatedCount: 0 };
    const result = await safeFetchJson<{ updated: Lancamento[]; updatedCount: number }>(
      '/api/lancamentos/bulk-update',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids,
          updates,
          autor: currentSupervisor?.name || 'Supervisor'
        })
      },
      'Erro ao atualizar lote de lançamentos'
    );
    if (result.updated && Array.isArray(result.updated)) {
      const updatedMap = new Map<string, Lancamento>(result.updated.map((u: Lancamento) => [u.id, u]));
      setLancamentos(prev => prev.map(l => {
        const found = updatedMap.get(l.id);
        return found ? found : l;
      }));
    }
    return { updatedCount: result.updatedCount || ids.length };
  };

  // Base Geral Actions
  const lookupRequests = useMemo(() => new SingleFlight<{ found: boolean; caixa?: CaixaBase; jaLancada?: boolean; historicoLancamentos?: Lancamento[]; error?: string }>(), [currentSupervisor?.email]);
  const lookupCaixa = useCallback(async (caixaCode: string): Promise<{ found: boolean; caixa?: CaixaBase; jaLancada?: boolean; historicoLancamentos?: Lancamento[]; error?: string }> => {
    const clean = caixaCode.trim().toUpperCase();
    if (!clean) return { found: false };

    return lookupRequests.run(clean, async () => {
    try {
      const res = await safeFetchJson<{ found?: boolean; caixa?: CaixaBase; jaLancada?: boolean; historicoLancamentos?: Lancamento[] }>(
        `/api/caixas_base/${encodeURIComponent(clean)}`,
        undefined,
        'Erro ao buscar caixa'
      );
      if (res && res.found !== false && res.caixa) {
        return {
          found: true,
          caixa: res.caixa,
          jaLancada: Boolean(res.jaLancada),
          historicoLancamentos: res.historicoLancamentos || []
        };
      }
      return { found: false };
    } catch (err: any) {
      console.warn('Erro de comunicação na busca da caixa:', err?.message);
      return { found: false, error: err?.message || 'Falha de comunicação com o servidor' };
    }
    });
  }, [lookupRequests]);

  const addOrUpdateCaixa = async (caixa: Omit<CaixaBase, 'id' | 'updatedAt'>) => {
    const result = await safeFetchJson<{ caixa: CaixaBase; isNew: boolean }>(
      '/api/caixas_base',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(caixa)
      },
      'Erro ao salvar caixa na base'
    );
    setCaixasBase(prev => {
      const idx = prev.findIndex(c => c.caixa === result.caixa.caixa);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = result.caixa;
        return copy;
      }
      return [result.caixa, ...prev];
    });
    if (result.isNew) {
      setTotalCaixasBase(prev => prev + 1);
    }
  };

  const importCaixas = async (rows: any[]) => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    const result={inserted:0,updated:0,skipped:0,total:totalCaixasBase};
    let confirmed=0;
    try {
      // Keep bounded requests; previously confirmed chunks remain durable after a failed chunk.
      for(let offset=0;offset<rows.length;offset+=500){
        const data=await safeFetchJson<{inserted:number;updated:number;skipped?:number;total:number}>(
          '/api/caixas_base/import',{
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({rows:rows.slice(offset,offset+500),autor:currentSupervisor.name})
          },'Importação não confirmada; confira a base antes de repetir a mesma lista.'
        );
        result.inserted+=data.inserted;result.updated+=data.updated;result.skipped+=data.skipped||0;result.total=data.total;
        confirmed=Math.min(rows.length,offset+500);
      }
    } catch(error) {
      await fetchData();
      throw new Error(`${error instanceof Error?error.message:'Importação interrompida.'} ${confirmed} linhas tiveram resposta confirmada; confira a base antes de repetir a mesma lista. Nenhum lote anterior foi desfeito.`);
    }
    await fetchData();return result;
  };

  const deleteCaixa = async (id: string) => {
    await safeFetchJson(
      `/api/caixas_base/${id}`,
      { method: 'DELETE' },
      'Erro ao excluir caixa'
    );
    setCaixasBase(prev => prev.filter(c => c.id !== id));
  };

  const clearBaseGeral = async () => {
    await safeFetchJson(
      '/api/caixas_base',
      { method: 'DELETE' },
      'Erro ao limpar base geral'
    );
    setCaixasBase([]);
  };

  // Separadores Actions
  const addSeparador = async (nome: string) => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    const cleanNome = nome.trim();
    const tempId = `temp_${Date.now()}`;
    const optimisticSep: Separador = {
      id: tempId,
      nome: cleanNome,
      ativo: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // Atualização otimista imediata na interface (0ms)
    setSeparadores(prev => {
      if (prev.some(s => s.nome.trim().toLowerCase() === cleanNome.toLowerCase())) {
        return prev;
      }
      return [...prev, optimisticSep];
    });

    try {
      const newSep = await safeFetchJson<Separador>(
        '/api/separadores',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nome: cleanNome, autor: currentSupervisor.name })
        },
        'Erro ao cadastrar separador'
      );
      setSeparadores(prev => {
        if (!newSep || !newSep.id) return prev;
        return prev.map(s => s.id === tempId ? newSep : s);
      });
    } catch (err) {
      // Reverte em caso de erro na rede
      setSeparadores(prev => prev.filter(s => s.id !== tempId));
      throw err;
    }
  };

  const updateSeparador = async (id: string, updates: { nome?: string; ativo?: boolean }) => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    const updated = await safeFetchJson<Separador>(
      `/api/separadores/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...updates, autor: currentSupervisor.name })
      },
      'Erro ao atualizar separador'
    );
    setSeparadores(prev => prev.map(s => s.id === id ? updated : s));
  };

  const deleteSeparador = async (id: string) => {
    await safeFetchJson(
      `/api/separadores/${id}`,
      { method: 'DELETE' },
      'Erro ao remover separador'
    );
    setSeparadores(prev => prev.filter(s => s.id !== id));
  };

  const importSeparadores = async (rows: any[]) => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    const data = await safeFetchJson<{ inserted: number; updated: number; total: number }>(
      '/api/separadores/import',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows,
          autor: currentSupervisor.name
        })
      },
      'Erro ao importar colaboradores'
    );
    await fetchData();
    return data;
  };

  // Tempo Ocioso & Pausas / Almoço Actions
  const iniciarTempoOcioso = async (data: {
    separador_id: string;
    tipo?: TipoTempoOcioso;
    observacao?: string;
    hora_inicio?: string;
    data?: string;
  }): Promise<TempoOcioso> => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    if (isSessionExpired) {
      throw new Error('Sessão expirada por inatividade de 20 minutos. Por favor, confirme sua senha.');
    }
    recordActivity();
    const record = await safeFetchJson<TempoOcioso>(
      '/api/tempo_ocioso/iniciar',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          autor_nome: currentSupervisor.name,
          autor_email: currentSupervisor.email
        })
      },
      'Erro ao iniciar registro de tempo ocioso'
    );
    setTemposOciosos(prev => [record, ...prev.filter(t => t.id !== record.id)]);
    return record;
  };

  const finalizarTempoOcioso = async (id: string, observacao?: string, hora_fim?: string): Promise<TempoOcioso> => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    if (isSessionExpired) {
      throw new Error('Sessão expirada por inatividade de 20 minutos. Por favor, confirme sua senha.');
    }
    recordActivity();
    const updated = await safeFetchJson<TempoOcioso>(
      '/api/tempo_ocioso/finalizar',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          observacao,
          hora_fim,
          autor_nome: currentSupervisor.name
        })
      },
      'Erro ao finalizar pausa'
    );
    setTemposOciosos(prev => prev.map(t => t.id === updated.id ? updated : t));
    return updated;
  };

  const addTempoOciosoManual = async (data: {
    separador_id: string;
    tipo: TipoTempoOcioso;
    data: string;
    hora_inicio: string;
    hora_fim?: string;
    duracao_minutos?: number;
    observacao?: string;
  }): Promise<TempoOcioso> => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    if (isSessionExpired) {
      throw new Error('Sessão expirada por inatividade de 20 minutos. Por favor, confirme sua senha.');
    }
    recordActivity();
    const record = await safeFetchJson<TempoOcioso>(
      '/api/tempo_ocioso/manual',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          autor_nome: currentSupervisor.name,
          autor_email: currentSupervisor.email
        })
      },
      'Erro ao lançar tempo ocioso manual'
    );
    setTemposOciosos(prev => [record, ...prev.filter(t => t.id !== record.id)]);
    return record;
  };

  const updateTempoOcioso = async (id: string, updates: Partial<TempoOcioso>): Promise<TempoOcioso> => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    const updated = await safeFetchJson<TempoOcioso>(
      `/api/tempo_ocioso/${id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...updates,
          autor_nome: currentSupervisor.name
        })
      },
      'Erro ao atualizar registro'
    );
    setTemposOciosos(prev => prev.map(t => t.id === updated.id ? updated : t));
    return updated;
  };

  const deleteTempoOcioso = async (id: string): Promise<void> => {
    if (!currentSupervisor) throw new Error('Supervisor não autenticado');
    await safeFetchJson(
      `/api/tempo_ocioso/${id}?autor=${encodeURIComponent(currentSupervisor.name)}`,
      {
        method: 'DELETE'
      },
      'Erro ao excluir registro de tempo ocioso'
    );
    setTemposOciosos(prev => prev.filter(t => t.id !== id));
  };

  // Cache is scoped to the current account and current operational records.
  const rankingRevision = useMemo(() => JSON.stringify([lancamentos, separadores]), [lancamentos, separadores]);
  const rankingCache = useMemo(() => new QueryCache<RankingSummary>(60_000), [rankingRevision, currentSupervisor?.email]);
  const rankingUrl = (periodo: PeriodoFiltro, customStart?: string, customEnd?: string, onlyActive = false) => {
    const { startDate, endDate, label } = getPeriodDates(periodo, customStart, customEnd);
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (onlyActive) params.set('onlyActive', 'true');
    params.set('periodo', label);

    return `/api/ranking?${params.toString()}`;
  };
  const getCachedRanking = useCallback((periodo: PeriodoFiltro, customStart?: string, customEnd?: string, onlyActive = false) =>
    rankingCache.peek(rankingUrl(periodo, customStart, customEnd, onlyActive)), [rankingCache]);
  const getRanking = useCallback(async (
    periodo: PeriodoFiltro,
    customStart?: string,
    customEnd?: string,
    onlyActive = false
  ): Promise<RankingSummary> => {
    const url = rankingUrl(periodo, customStart, customEnd, onlyActive);
    return rankingCache.get(url, async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      try {
        return await safeFetchJson<RankingSummary>(url, { signal: controller.signal }, 'Erro ao calcular ranking');
      } catch (error) {
        if (controller.signal.aborted) throw new Error('O ranking demorou para responder. Tente novamente.');
        throw error;
      } finally { window.clearTimeout(timeout); }
    });
  }, [rankingCache]);

  // Keep today's ranking warm on other screens without one request per beep.
  // The mounted ranking view and this worker share the same revision-scoped cache.
  const rankingWarmRef = useRef(getRanking);
  rankingWarmRef.current = getRanking;
  useEffect(() => {
    if (!currentSupervisor?.email || isSessionExpired) return;
    let stopped = false;
    let running = false;
    let lastLoader: typeof getRanking | undefined;
    let lastDay = '';
    const warm = async () => {
      if (stopped || running || document.visibilityState !== 'visible') return;
      const loader = rankingWarmRef.current;
      const day = String(getPeriodDates('hoje').startDate || '');
      if (lastLoader === loader && lastDay === day) return;
      running = true;
      try {
        await loader('hoje', undefined, undefined, true);
        if (!stopped) { lastLoader = loader; lastDay = day; }
      } catch {
        // Leave dirty for the next interval; never interfere with launch writes.
      } finally { running = false; }
    };
    const initial = window.setTimeout(() => void warm(), 5000);
    const interval = window.setInterval(() => void warm(), 30000);
    return () => {
      stopped = true;
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [currentSupervisor?.email, isSessionExpired]);

  const resetDemoSeeds = async () => {
    await safeFetchJson(
      '/api/admin/reset-seeds',
      { method: 'POST' },
      'Erro ao restaurar dados de demonstração'
    );
    await fetchData();
  };

  return (
    <AppContext.Provider
      value={{
        currentSupervisor,
        supervisores,
        login,
        logout,
        registerSupervisor,
        updateSupervisor,
        deleteSupervisor,
        changePassword,
        resetPassword,
        verifyAdminKey,
        resetAccountsToOnlyFelipe,
        isSessionExpired,
        unlockSession,
        recordActivity,
        isConnected,
        onlineSupervisores,
        notifications,
        addNotification,
        addToast,
        dismissNotification,
        lancamentos,
        caixasBase,
        totalCaixasBase,
        caixasBaseRevision,
        isCaixasBaseReady,
        caixasBaseStats,
        separadores,
        temposOciosos,
        isLoading,
        isCaixasLoading,
        addLancamento,
        addLancamentoBatch,
        updateLancamento,
        deleteLancamento,
        deleteLancamentosBatch,
        updateLancamentosBatch,
        lookupCaixa,
        addOrUpdateCaixa,
        importCaixas,
        deleteCaixa,
        clearBaseGeral,
        fetchCaixasBasePage,
        addSeparador,
        updateSeparador,
        deleteSeparador,
        importSeparadores,
        iniciarTempoOcioso,
        finalizarTempoOcioso,
        addTempoOciosoManual,
        updateTempoOcioso,
        deleteTempoOcioso,
        metricasProdutividade,
        configTemposOperacao,
        fetchMetricasProdutividade,
        updateConfigTemposOperacao,
        fetchHistoricoBipes,
        encerrarAtividade,
        zerarMetricasProdutividade,
        getPreviaExclusaoMetricasAntigas,
        excluirMetricasAntigas,
        getRanking,
        getCachedRanking,
        theme,
        toggleTheme,
        setTheme: setThemeState,
        refreshAll: fetchData,
        resetDemoSeeds
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};

