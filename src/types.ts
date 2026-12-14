export interface Supervisor {
  id: string;
  name: string;
  email: string;
  cargo: string; // Ex: 'Supervisor de Logística', 'Líder de Expedição', 'Coordenador de CD', 'Gerente de Operações', 'Supervisor de Turno', 'Administrador'
  turno: 'Manhã' | 'Tarde' | 'Noite' | 'Geral';
  avatarColor: string;
  role: 'supervisor' | 'administrador';
  online?: boolean;
  lastActive?: string;
  createdAt?: string;
  hasPassword?: boolean;
  passwordHash?: string;
  passwordSalt?: string;
}

export interface Separador {
  id: string;
  nome: string;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CaixaBase {
  id: string;
  caixa: string; // Unique key / Barcode
  pedido: string;
  itens: number;
  data_captacao?: string; // ISO date string (SP Timezone)
  cep_entrega?: string; // CEP de entrega (ex: 04571-010)
  rota?: string; // Logistics Route
  updatedAt: string;
}

export interface CaixasBaseStats {
  total: number;
  totalSeparadas: number;
  totalPendentes: number;
}

export interface CaixasBasePageResponse {
  total: number;
  totalBase: number;
  totalSeparadas: number;
  totalPendentes: number;
  data: CaixaBase[];
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface Lancamento {
  /** Provisional scanned box: order number and material count are not yet supplied. */
  pedidoPendente?: boolean;
  /** Administrative import with a date but no actual scan time. */
  pickingSemHorario?: boolean;
  /** Date the order was captured, independent of the production date. */
  dataCaptacao?: string;
  loteConfirmacaoId?: string;
  loteConfirmadoEm?: string;
  id: string;
  data: string; // ISO date string
  separador_id: string;
  separador_nome: string;
  caixa: string;
  pedido: string;
  itens: number;
  autor: string; // Supervisor name
  autor_email: string;
  observacoes?: string;
  createdAt: string;
  updatedAt?: string;
}

export type ClassificacaoRanking = 'Alta Performance' | 'Dentro do Esperado' | 'Abaixo do Esperado';

export interface RankingItem {
  separador_id: string;
  separador_nome: string;
  ativo: boolean;
  total_itens: number;
  total_pedidos: number;
  total_caixas: number;
  itens_por_pedido: number;
  itens_normalizados: number;
  pedidos_normalizados: number;
  itens_por_pedido_normalizados: number;
  score: number;
  classificacao: ClassificacaoRanking;
  posicao: number;
  lancamentos_ids: string[];
  saldoInformado?: {pedidos:number;itens:number;caixas:number};
}

export interface RankingSummary {
  periodo: string;
  dataInicio: string;
  dataFim: string;
  totalSeparadores: number;
  totalItens: number;
  totalItensConfirmados?: number;
  pedidosProvisorios?: number;
  saldoItensInformados?: number;
  totalPedidos: number;
  totalCaixas: number;
  maxItens: number;
  maxPedidos: number;
  maxItensPorPedido: number;
  items: RankingItem[];
  pickingDeclarado?: {rows:Array<{name:string;pedidos:number;itens:number}>;totalPedidos:number;originalMaterials:number;totalMaterials:number;confirmed:number;identified:number;pending:number};
}

export type PeriodoFiltro = 'hoje' | 'ontem' | 'ultimos_7_dias' | 'esta_semana' | 'este_mes' | 'personalizado';

export interface ImportPreviewRow {
  caixa: string;
  pedido: string;
  itens: number;
  data_captacao?: string;
  cep_entrega?: string;
  rota?: string;
  status: 'novo' | 'atualizar' | 'invalido';
  erro?: string;
}

export interface BatchScannedPicklist {
  id: string;
  caixa: string;
  pedido: string;
  itens: number;
  data_captacao?: string;
  cep_entrega?: string;
  rota?: string;
  foundInBase: boolean;
  isDuplicate: boolean;
  status: 'valid' | 'warning' | 'error';
  message?: string;
  timestamp: string;
}

export interface ImportSeparadorPreviewRow {
  id?: string;
  nome: string;
  ativo: boolean;
  status: 'novo' | 'atualizar' | 'invalido' | 'sem_mudanca';
  mudancas?: string[];
  erro?: string;
  originalNome?: string;
  originalAtivo?: boolean;
}

export type TipoTempoOcioso =
  | 'Almoço'
  | 'Café / Lanche'
  | 'Banheiro / Higiene'
  | 'Aguardando Abastecimento'
  | 'Troca de Pallet / Limpeza'
  | 'Manutenção / Equipamento'
  | 'Reunião / DDS / Treinamento'
  | 'Ambulatório / Saúde'
  | 'Tarefa Externa / Apoio'
  | 'Outros';

export interface TempoOcioso {
  id: string;
  separador_id: string;
  separador_nome: string;
  tipo: TipoTempoOcioso;
  data: string; // YYYY-MM-DD
  hora_inicio: string; // HH:mm:ss or ISO
  hora_fim?: string; // HH:mm:ss or ISO (optional when in progress)
  duracao_minutos?: number;
  status: 'em_andamento' | 'finalizado';
  observacao?: string;
  autor_nome?: string;
  autor_email?: string;
  createdAt: string;
  updatedAt?: string;
}

// Medição de Produtividade e Tempo Ocioso entre Lotes Bipados
export interface TempoOperacao {
  loteExcluido?: boolean; // Tombstone: prevents deleted confirmations and bridged intervals.

  id: string;
  operadorId: string;
  nomeOperador: string;
  loteId: string;
  loteAnteriorId?: string | null;
  tempoOciosoMs: number; // Intervalo desde a confirmação anterior (0 se for o primeiro do dia)
  timestampConfirmacao: string; // ISO string da confirmação
  timestampBipeAnterior?: string | null;
  pausaDetectada: boolean; // true se o intervalo exceder o limite (padrão > 60 min)
  tempoProcessamentoMs?: number; // Opcional, quando medido
  createdAt: string;
}

export type PeriodoHistoricoBipes =
  | 'hoje'
  | 'ontem'
  | 'esta_semana'
  | 'semana_anterior'
  | 'este_mes'
  | 'mes_anterior'
  | 'data_especifica'
  | 'personalizado';

export interface DetalheIntervaloBipe {
  id: string;
  data: string; // YYYY-MM-DD
  operadorId: string;
  nomeOperador: string;
  loteId: string;
  loteAnteriorId?: string;
  horarioBipeAnterior: string; // HH:mm:ss
  horarioBipeSeguinte: string; // HH:mm:ss

  // 1. Tempo entre bipes: diferença completa entre as confirmações
  tempoEntreBipesMs: number;
  tempoEntreBipesMinutos: number;
  tempoEntreBipesFormatado: string;

  // 2. Pausas descontadas: duração dos períodos descontáveis dentro do intervalo
  pausasDescontadasMs: number;
  pausasDescontadasMinutos: number;
  pausasDescontadasFormatado: string;

  // 3. Intervalo descontando pausas: tempo entre bipes menos os descontos
  intervaloDescontadoMs: number;
  intervaloDescontadoMinutos: number;
  intervaloDescontadoFormatado: string;

  // Campos de compatibilidade (idênticos aos descontados)
  intervaloMs: number;
  intervaloMinutos: number;
  intervaloFormatado: string;
  tempoOciosoAtribuidoMinutos: number;
  tempoOciosoAtribuidoFormatado: string;
  classificacao: 'valido' | 'pausa_prolongada' | 'desconsiderado' | 'reiniciado';
  classificacaoLabel: string;
  entraNaMedia: boolean;
  entraNoOcioso: boolean;
  motivoClassificacao?: string;
}

export interface ResumoLoteConfirmado {
  id: string;
  confirmadoEm: string;
  quantidadePicklists: number;
  totalItens?: number | null;
  maiorItens: number | null;
  menorItens: number | null;
}

export interface ResumoHistoricoBipesSeparador {
  lotesConfirmados?: ResumoLoteConfirmado[];
  ultimoLoteConfirmado?: ResumoLoteConfirmado;
  operadorId: string;
  nomeOperador: string;
  totalLotes: number;
  totalCaixas?: number;
  totalItens?: number;
  totalIntervalosValidos: number;
  mediaIntervaloMinutos: number;
  mediaIntervaloFormatada: string;
  tempoAtivoTotalMinutos?: number;
  tempoAtivoTotalFormatado?: string;
  totalTempoEntreBipesMinutos?: number;
  totalTempoEntreBipesFormatado?: string;
  totalPausasDescontadasMinutos?: number;
  totalPausasDescontadasFormatado?: string;
  tempoOciosoTotalMinutos: number;
  tempoOciosoTotalFormatado: string;
  temDados: boolean;
  motivoSemDados?: string;
  diasComAtividade: number;
  intervalos: DetalheIntervaloBipe[];
  reinicioAplicado?: { data: string; admin: string; periodo: string };
  totalLotesOriginais?: number;
  maiorPicklist?: number;
menorPicklist?: number;
}

export interface RelatorioHistoricoBipesResponse {
  periodo: PeriodoHistoricoBipes;
  periodoLabel: string;
  dataInicio: string;
  dataFim: string;
  limiarMinutos: number;
  totalLotesGeral: number;
  totalCaixasGeral?: number;
  totalItensGeral?: number;
  totalIntervalosValidosGeral: number;
  mediaGeralMinutos: number;
  mediaGeralFormatada: string;
  tempoAtivoTotalGeralMinutos?: number;
  tempoAtivoTotalGeralFormatado?: string;
  totalTempoEntreBipesGeralMinutos?: number;
  totalTempoEntreBipesGeralFormatado?: string;
  totalPausasDescontadasGeralMinutos?: number;
  totalPausasDescontadasGeralFormatado?: string;
  tempoOciosoTotalGeralMinutos: number;
  tempoOciosoTotalGeralFormatado: string;
  separadores: ResumoHistoricoBipesSeparador[];
}

export interface RegistroReinicioProdutividade {
  id: string;
  periodo: 'hoje' | 'esta_semana';
  dataInicio: string; // YYYY-MM-DD em America/Sao_Paulo
  dataFim: string; // YYYY-MM-DD em America/Sao_Paulo
  tipoEscopo: 'individual' | 'todos';
  colaboradorId?: string | null;
  colaboradoresAfetados: Array<{ id: string; nome: string }>;
  timestampReinicio: string;
  timestampReinicioMs: number;
  adminEmail: string;
  adminNome: string;
  motivo?: string;
  criadoEm: string;
}

export interface EstadoAtividadeOperador {
  operadorId: string;
  nomeOperador: string;
  status: 'ativo' | 'encerrado';
  encerradoEm?: string | null;
  encerradoPor?: string | null;
  ultimoBipeTimestamp?: string | null;
  ociosidadeAdicionalConsolidadaMinutos: number;
  observacao?: string;
  updatedAt: string;
}

export interface MetricasProdutividadeOperador {
  operadorId: string;
  nomeOperador: string;
  totalLotesHoje: number;
  totalCaixasHoje?: number;
  totalItensHoje?: number;
  intervalosConsiderados: number; // Quantidade de intervalos entre confirmações
  mediaIntervaloMinutos: number; // Média de tempo entre confirmações (ritmo descritivo)
  mediaIntervaloFormatada: string;
  tempoAtivoTotalMinutos?: number; // Soma de tempo ativo entre confirmações no dia
  tempoAtivoTotalFormatado?: string;
  minutosOciososHoje: number; // Mantido para retrocompatibilidade
  minutosOciososBaseMinutos?: number;
  minutosOciososFormatado: string;
  pausasProlongadasHoje: number;
  ultimoBipTimestamp: string | null;
  mediaTempoProcessamentoMinutos?: number | null;
  atividadeEncerrada?: boolean;
  atividadeEncerradaEm?: string | null;
  atividadeEncerradaPor?: string | null;
  ociosidadeConsolidadaEncerramentoMinutos?: number;
}

export interface ConfigTemposOperacao {
  limiarPausaProlongadaMinutos: number; // Limite em minutos para pausar prolonged (padrão 60)
  updatedAt?: string;
  updatedBy?: string;
}

export interface SSEMessage {
  type:
    | 'LANCAMENTO_CREATED'
    | 'LANCAMENTOS_BATCH_CREATED'
    | 'LANCAMENTO_DELETED'
    | 'LANCAMENTOS_BULK_DELETED'
    | 'LANCAMENTO_UPDATED'
    | 'LANCAMENTOS_BULK_UPDATED'
    | 'BASE_IMPORTED'
    | 'CAIXA_UPDATED'
    | 'CAIXA_DELETED'
    | 'SEPARADOR_UPDATED'
    | 'SEPARADOR_CREATED'
    | 'SEPARADOR_DELETED'
    | 'SEPARADORES_IMPORTED'
    | 'SUPERVISOR_CREATED'
    | 'SUPERVISOR_UPDATED'
    | 'SUPERVISOR_DELETED'
    | 'SUPERVISORS_RESET'
    | 'SUPERVISOR_PRESENCE'
    | 'TEMPO_OCIOSO_STARTED'
    | 'TEMPO_OCIOSO_FINISHED'
    | 'TEMPO_OCIOSO_CREATED'
    | 'TEMPO_OCIOSO_UPDATED'
    | 'TEMPO_OCIOSO_DELETED'
    | 'TEMPO_OPERACAO_RECORDED'
    | 'CONFIG_TEMPOS_OPERACAO_UPDATED'
    | 'ATIVIDADE_OPERADOR_ENCERRADA'
    | 'ATIVIDADE_OPERADOR_REABERTA'
    | 'PRODUTIVIDADE_ZERADA'
    | 'METRICAS_ANTIGAS_EXCLUIDAS'
    | 'NETWORK_SYNCED'
    | 'FULL_SYNC';
  payload: any;
  sender: string;
  timestamp: string;
}
export type PeriodoZeragemMetricas = 'hoje' | 'esta_semana';

export interface SolicitacaoZeragemMetricas {
  periodo: PeriodoZeragemMetricas;
  operadorId: string | 'todos';
}

export interface RegistroZeragemMetricas {
  id: string;
  periodo: PeriodoZeragemMetricas;
  operadorIds: string[];
  dataInicio: string;
  dataFim: string;
  zeradoEm: string;
  administradorId: string;
  administradorNome: string;
}

export interface ResultadoZeragemMetricas {
  success: boolean;
  message: string;
  registro: RegistroZeragemMetricas;
}

export interface PreviaExclusaoMetricasAntigasResponse {
  dataCorte: string;
  dataCorteFormatada: string;
  periodoAfetado: {
    inicio: string;
    fim: string;
  } | null;
  temposOperacaoCount: number;
  intervalosHistoricoCount: number;
  totalRegistros: number;
  operadoresAfetadosCount: number;
  mensagemDependencia: string;
  temRegistros: boolean;
}

export interface RegistroExclusaoMetricasAntigas {
  id: string;
  dataOperacao: string;
  dataCorte: string;
  usuarioNome: string;
  usuarioEmail: string;
  usuarioCargo: string;
  quantidadeRegistrosExcluidos: number;
  periodoAfetado: {
    inicio: string;
    fim: string;
  } | null;
  totalTemposOperacaoExcluidos: number;
  totalIntervalosHistoricoExcluidos: number;
  totalColaboradoresAfetados: number;
  criadoEm: string;
}

export interface ExcluirMetricasAntigasResponse {
  success: boolean;
  quantidadeExcluida: number;
  dataCorte: string;
  audit?: RegistroExclusaoMetricasAntigas;
  message: string;
  error?: string;
}

