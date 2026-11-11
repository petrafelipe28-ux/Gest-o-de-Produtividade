import type * as Spreadsheet from 'xlsx';
import type { Lancamento, Separador, Supervisor, TempoOcioso } from '../src/types';
export interface WorkbookData { lancamentos: Lancamento[]; separadores: Separador[]; supervisores: Supervisor[]; caixas_base: any[]; tempos_ociosos?: TempoOcioso[]; }
/** Pure builder shared by manual exports and the isolated automatic writer. */
export function buildWorkbook(dataToExport: WorkbookData, XLSX: typeof Spreadsheet): Buffer {
    const wb = XLSX.utils.book_new();

    // Sheet 1: LANÇAMENTOS / BIPAGENS (Main operational data)
    const lancamentosRows = dataToExport.lancamentos.map((l, index) => {
      const d = new Date(l.data);
      const dataFormatada = !isNaN(d.getTime()) 
        ? d.toLocaleDateString('pt-BR') 
        : l.data;
      const horaFormatada = !isNaN(d.getTime()) 
        ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) 
        : '';

      return {
        'Nº': index + 1,
        'Data': dataFormatada,
        'Hora': horaFormatada,
        'Caixa': l.caixa,
        'Pedido': l.pedido,
        'Itens': l.itens,
        'Separador': l.separador_nome,
        'Autor/Supervisor': l.autor || 'Supervisor',
        'Email Autor': l.autor_email || '',
        'Observações': l.observacoes || ''
      };
    });
    const wsLancamentos = XLSX.utils.json_to_sheet(lancamentosRows);
    XLSX.utils.book_append_sheet(wb, wsLancamentos, 'Lançamentos Bipados');

    // Sheet 2: RESUMO POR SEPARADOR (Productivity calculation)
    const separadoresStats: Record<string, { nome: string; caixas: number; totalItens: number; ativo: string }> = {};
    dataToExport.separadores.forEach(s => {
      separadoresStats[s.id] = {
        nome: s.nome,
        caixas: 0,
        totalItens: 0,
        ativo: s.ativo ? 'Sim' : 'Não'
      };
    });

    dataToExport.lancamentos.forEach(l => {
      if (separadoresStats[l.separador_id]) {
        separadoresStats[l.separador_id].caixas += 1;
        separadoresStats[l.separador_id].totalItens += (l.itens || 0);
      }
    });

    const resumoRows = Object.values(separadoresStats)
      .sort((a, b) => b.caixas - a.caixas)
      .map((s, idx) => ({
        'Posição': idx + 1,
        'Separador': s.nome,
        'Ativo no Sistema': s.ativo,
        'Total de Caixas Bipadas': s.caixas,
        'Total de Itens Separados': s.totalItens,
        'Média Itens/Caixa': s.caixas > 0 ? (s.totalItens / s.caixas).toFixed(1) : '0.0'
      }));
    const wsResumo = XLSX.utils.json_to_sheet(resumoRows);
    XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo Produtividade');

    // Sheet 3: BASE GERAL DE CAIXAS (Imported reference boxes)
    const caixasRows = dataToExport.caixas_base.map((c, idx) => {
      const d = c.data_captacao ? new Date(c.data_captacao) : null;
      const dataCap = d && !isNaN(d.getTime()) ? d.toLocaleDateString('pt-BR') : (c.data_captacao || '');
      
      return {
        'Nº': idx + 1,
        'Código da Caixa': c.caixa,
        'Número do Pedido': c.pedido,
        'Qtd Itens': c.itens,
        'Rota': c.rota || '',
        'CEP de Entrega': c.cep_entrega || '',
        'Data Captação': dataCap
      };
    });
    const wsCaixas = XLSX.utils.json_to_sheet(caixasRows);
    XLSX.utils.book_append_sheet(wb, wsCaixas, 'Base de Caixas Geral');

    // Sheet 4: SEPARADORES CADASTRADOS
    const separadoresRows = dataToExport.separadores.map((s, idx) => ({
      'ID': idx + 1,
      'Nome Completo': s.nome,
      'Status': s.ativo ? 'ATIVO' : 'INATIVO',
      'Data de Cadastro': s.createdAt ? new Date(s.createdAt).toLocaleDateString('pt-BR') : ''
    }));
    const wsSeparadores = XLSX.utils.json_to_sheet(separadoresRows);
    XLSX.utils.book_append_sheet(wb, wsSeparadores, 'Equipe Separadores');

    // Sheet 5: SUPERVISORES
    const supervisoresRows = dataToExport.supervisores.map((sup, idx) => ({
      'ID': idx + 1,
      'Nome': sup.name,
      'Cargo': sup.cargo || 'Supervisor',
      'Turno': sup.turno || 'Manhã',
      'Email': sup.email,
      'Perfil': sup.role === 'administrador' ? 'Administrador Geral' : 'Supervisor'
    }));
    const wsSupervisores = XLSX.utils.json_to_sheet(supervisoresRows);
    XLSX.utils.book_append_sheet(wb, wsSupervisores, 'Supervisores');

    // Sheet 6: TEMPO OCIOSO E ALMOÇO
    const tempoOciosoRows = (dataToExport.tempos_ociosos || []).map((t, idx) => {
      return {
        'Nº': idx + 1,
        'Data': t.data,
        'Colaborador': t.separador_nome,
        'Tipo de Ociosidade / Pausa': t.tipo,
        'Hora Início': t.hora_inicio,
        'Hora Retorno': t.hora_fim || 'Em Andamento',
        'Duração (Minutos)': t.duracao_minutos !== undefined ? t.duracao_minutos : (t.status === 'em_andamento' ? 'Em curso' : ''),
        'Status': t.status === 'em_andamento' ? 'EM PAUSA' : 'FINALIZADO',
        'Supervisor Responsável': t.autor_nome || '',
        'Observações': t.observacao || ''
      };
    });
    const wsTempoOcioso = XLSX.utils.json_to_sheet(tempoOciosoRows);
    XLSX.utils.book_append_sheet(wb, wsTempoOcioso, 'Tempo Ocioso e Almoço');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
