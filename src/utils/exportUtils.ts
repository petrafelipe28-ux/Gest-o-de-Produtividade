import * as XLSX from 'xlsx';
import { Lancamento, RankingItem, CaixaBase, Separador } from '../types';
import { formatDateTimeSP, formatDateSP } from './dateUtils';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportToExcel(data: any[], filename: string, sheetName = 'Dados') {
  const ws = XLSX.utils.json_to_sheet(data);

  // Auto column width calculation
  if (data.length > 0) {
    const colWidths = Object.keys(data[0]).map(key => {
      const maxLen = Math.max(
        key.length,
        ...data.map(row => String(row[key] ?? '').length)
      );
      return { wch: Math.min(Math.max(maxLen + 3, 10), 45) };
    });
    ws['!cols'] = colWidths;
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  triggerDownload(blob, `${filename}.xlsx`);
}

export function exportToCSV(data: any[], filename: string) {
  if (!data || data.length === 0) return;

  const headers = Object.keys(data[0]);
  const rows = data.map(row => 
    headers.map(fieldName => {
      const val = row[fieldName] ?? '';
      const escaped = String(val).replace(/"/g, '""');
      return `"${escaped}"`;
    }).join(';')
  );

  // Add UTF-8 BOM so Excel opens Portuguese accents cleanly
  const csvContent = '\uFEFF' + [headers.map(h => `"${h}"`).join(';'), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${filename}.csv`);
}

// Specialized exporters for each screen

export function exportLancamentos(lancamentos: Lancamento[], format: 'xlsx' | 'csv') {
  const dateStr = new Date().toISOString().split('T')[0];
  const filename = `lancamentos_cd_${dateStr}`;
  
  const mapped = lancamentos.map(l => ({
    'ID': l.id,
    'Data / Hora (SP)': formatDateTimeSP(l.data),
    'Caixa': l.caixa,
    'Pedido': l.pedido,
    'Qtd Itens': l.itens,
    'Separador': l.separador_nome,
    'Supervisor Autor': l.autor,
    'Email Supervisor': l.autor_email,
    'Observações': l.observacoes || '-'
  }));

  if (format === 'xlsx') {
    exportToExcel(mapped, filename, 'Lançamentos');
  } else {
    exportToCSV(mapped, filename);
  }
}

export function exportRanking(items: RankingItem[], periodo: string, format: 'xlsx' | 'csv') {
  const dateStr = new Date().toISOString().split('T')[0];
  const filename = `ranking_separadores_${periodo}_${dateStr}`;

  const mapped = items.map(item => ({
    'Posição': `${item.posicao}º`,
    'Separador': item.separador_nome,
    'Status': item.ativo ? 'Ativo' : 'Inativo',
    'Total Itens': item.total_itens,
    'Total Pedidos': item.total_pedidos,
    'Total Caixas': item.total_caixas,
    'Média Itens/Pedido': item.itens_por_pedido,
    'Aproveitamento Itens (%)': (item.itens_normalizados * 100).toFixed(1) + '%',
    'Aproveitamento Pedidos (%)': (item.pedidos_normalizados * 100).toFixed(1) + '%',
    'Aproveitamento Itens/Pedido (%)': (item.itens_por_pedido_normalizados * 100).toFixed(1) + '%',
    'Desempenho Geral (%)': (item.score * 100).toFixed(1) + '%',
    'Classificação': item.classificacao
  }));

  if (format === 'xlsx') {
    exportToExcel(mapped, filename, 'Ranking Produtividade');
  } else {
    exportToCSV(mapped, filename);
  }
}

export function exportBaseGeral(caixas: CaixaBase[], format: 'xlsx' | 'csv') {
  const dateStr = new Date().toISOString().split('T')[0];
  const filename = `base_geral_caixas_${dateStr}`;

  const mapped = caixas.map(c => ({
    'Caixa': c.caixa,
    'Pedido': c.pedido,
    'Itens': c.itens,
    'Data Captação': formatDateTimeSP(c.data_captacao),
    'Cep entrega': c.cep_entrega || '-',
    'Rota': c.rota || '-'
  }));

  if (format === 'xlsx') {
    exportToExcel(mapped, filename, 'Base Caixas');
  } else {
    exportToCSV(mapped, filename);
  }
}

export function exportSeparadores(separadores: Separador[], format: 'xlsx' | 'csv') {
  const dateStr = new Date().toISOString().split('T')[0];
  const filename = `separadores_cd_${dateStr}`;

  const mapped = separadores.map(s => ({
    'ID': s.id,
    'Nome do Colaborador': s.nome,
    'Status': s.ativo ? 'Ativo' : 'Inativo',
    'Data de Cadastro': formatDateSP(s.createdAt),
    'Última Atualização': formatDateSP(s.updatedAt)
  }));

  if (format === 'xlsx') {
    exportToExcel(mapped, filename, 'Separadores');
  } else {
    exportToCSV(mapped, filename);
  }
}

export function exportDadosFiscaisComTiming(
  lancamentos: Lancamento[],
  caixasBase: CaixaBase[],
  format: 'xlsx' | 'csv',
  options?: {
    cfopPadrao?: string;
    protocoloLote?: string;
    timingIntervalMinutes?: number;
  }
) {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '');
  const lote = options?.protocoloLote || `LOT-FISCAL-${dateStr.replace(/-/g, '')}-${timeStr}`;
  const cfop = options?.cfopPadrao || '5.102';
  const filename = `exportacao_fiscal_cd_${lote}`;

  // Map boxes by barcode/box for quick enrichment with CEP, Rota, etc.
  const caixasMap = new Map<string, CaixaBase>();
  caixasBase.forEach(c => caixasMap.set(c.caixa.toUpperCase(), c));

  const mapped = lancamentos.map((l, index) => {
    const caixaInfo = caixasMap.get(l.caixa.toUpperCase());
    const seq = String(index + 1).padStart(4, '0');
    // Generate a structured Fiscal Tracking Code / Access Key Mock
    const nfeKey = `352608${String(l.pedido.replace(/\D/g, '') || '100000').padStart(9, '0')}55001${seq}01234567890`;

    return {
      'Protocolo Lote Fiscal': lote,
      'Código Fiscal (CFOP)': cfop,
      'Chave Fiscal / NFe': nfeKey,
      'Código da Caixa': l.caixa,
      'Número do Pedido': l.pedido,
      'Qtd Itens Fiscais': l.itens,
      'Separador Responsável': l.separador_nome,
      'Supervisor Autor': l.autor,
      'E-mail Supervisor': l.autor_email,
      'Destino / Operação': 'Expedição CD Geral',
      'CEP de Entrega': caixaInfo?.cep_entrega || '04571-010',
      'Rota Fiscal': caixaInfo?.rota || 'ROTA GERAL',
      'Data Separação (SP)': formatDateTimeSP(l.data),
      'Timestamp Exportação Fiscal': formatDateTimeSP(now.toISOString()),
      'Observações Fiscais': l.observacoes || 'Conferência de Expedição Aprovada'
    };
  });

  if (format === 'xlsx') {
    exportToExcel(mapped, filename, 'Dados Fiscais CD');
  } else {
    exportToCSV(mapped, filename);
  }

  return {
    lote,
    totalRegistros: mapped.length,
    totalItens: mapped.reduce((acc, row) => acc + (row['Qtd Itens Fiscais'] || 0), 0),
    timestamp: now.toISOString()
  };
}

export function downloadSampleBaseTemplate(format: 'xlsx' | 'csv') {
  const sampleData = [
    { 'Caixa': 'CX-100201', 'Pedido': 'PED-500120', 'Itens': 18, 'Data Captação': '26/08/2026 08:30:00', 'Cep entrega': '04571-010', 'Rota': 'ROTA 01 - SP SUL' },
    { 'Caixa': 'CX-100202', 'Pedido': 'PED-500121', 'Itens': 4,  'Data Captação': '26/08/2026 08:35:00', 'Cep entrega': '13010-111', 'Rota': 'ROTA 02 - CAMPINAS' },
    { 'Caixa': 'CX-100203', 'Pedido': 'PED-500122', 'Itens': 32, 'Data Captação': '26/08/2026 08:40:00', 'Cep entrega': '11015-002', 'Rota': 'ROTA 03 - SANTOS' },
    { 'Caixa': 'CX-100204', 'Pedido': 'PED-500123', 'Itens': 12, 'Data Captação': '26/08/2026 08:45:00', 'Cep entrega': '01001-000', 'Rota': 'ROTA 04 - CENTRO' },
    { 'Caixa': 'CX-100205', 'Pedido': 'PED-500124', 'Itens': 7,  'Data Captação': '26/08/2026 08:50:00', 'Cep entrega': '07010-001', 'Rota': 'ROTA 05 - GUARULHOS' }
  ];

  if (format === 'xlsx') {
    exportToExcel(sampleData, 'modelo_importacao_base_caixas', 'Modelo Importação');
  } else {
    exportToCSV(sampleData, 'modelo_importacao_base_caixas');
  }
}

export function downloadSampleSeparadoresTemplate(format: 'xlsx' | 'csv') {
  const sampleData = [
    { 'ID': 'sep_1', 'Nome do Colaborador': 'Carlos Eduardo Silva', 'Status': 'Ativo' },
    { 'ID': 'sep_2', 'Nome do Colaborador': 'Bruno Henrique Santos', 'Status': 'Ativo' },
    { 'ID': 'sep_3', 'Nome do Colaborador': 'Lucas Mendes Oliveira', 'Status': 'Ativo' },
    { 'ID': '', 'Nome do Colaborador': 'Novo Colaborador Exemplo', 'Status': 'Ativo' },
    { 'ID': 'sep_4', 'Nome do Colaborador': 'Gabriel Souza Lima', 'Status': 'Inativo' }
  ];

  if (format === 'xlsx') {
    exportToExcel(sampleData, 'modelo_colaboradores_cd', 'Colaboradores');
  } else {
    exportToCSV(sampleData, 'modelo_colaboradores_cd');
  }
}
