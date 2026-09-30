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
  data_captacao: string; // ISO date string (SP Timezone)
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
}

export interface RankingSummary {
  periodo: string;
  dataInicio: string;
  dataFim: string;
  totalSeparadores: number;
  totalItens: number;
  totalPedidos: number;
  totalCaixas: number;
  maxItens: number;
  maxPedidos: number;
  maxItensPorPedido: number;
  items: RankingItem[];
}

export type PeriodoFiltro = 'hoje' | 'ontem' | 'ultimos_7_dias' | 'esta_semana' | 'este_mes' | 'personalizado';

export interface ImportPreviewRow {
  caixa: string;
  pedido: string;
  itens: number;
  data_captacao: string;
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
    | 'NETWORK_SYNCED'
    | 'FULL_SYNC';
  payload: any;
  sender: string;
  timestamp: string;
}
