import {positiveMaterials} from './materialQuantity';
import * as XLSX from 'xlsx';
import { ImportPreviewRow, ImportSeparadorPreviewRow, Separador } from '../types';

export function normalizeColumnKey(key: string): string {
  return key
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove accents
    .replace(/[^a-z0-9]/g, ''); // remove symbols and spaces
}

export function parseDateTimeFlexible(raw: any): string | undefined {
  if (raw == null || String(raw).trim()==='') return undefined;

  // If already a Date object
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return raw.toISOString();
  }

  const str = String(raw).trim();
  if (!str) return undefined;

  // Excel serial number (e.g. 45520.5)
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const serial = parseFloat(str);
    const excelEpoch = new Date(1899, 11, 30);
    const ms = Math.round(serial * 24 * 60 * 60 * 1000);
    const dateObj = new Date(excelEpoch.getTime() + ms);
    if (!isNaN(dateObj.getTime())) return dateObj.toISOString();
  }

  // Brazilian Date Format: DD/MM/YYYY or DD/MM/YYYY HH:mm:ss or DD/MM/YYYY HH:mm
  const brMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (brMatch) {
    const day = parseInt(brMatch[1], 10);
    const month = parseInt(brMatch[2], 10) - 1;
    const year = parseInt(brMatch[3], 10);
    const hour = brMatch[4] ? parseInt(brMatch[4], 10) : 12;
    const min = brMatch[5] ? parseInt(brMatch[5], 10) : 0;
    const sec = brMatch[6] ? parseInt(brMatch[6], 10) : 0;
    const dateObj = new Date(year, month, day, hour, min, sec);
    if (!isNaN(dateObj.getTime())) return dateObj.toISOString();
  }

  // Standard ISO / JavaScript parse
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }

  return undefined;
}

export function detectColumnMapping(headers: string[]): {
  caixaKey?: string;
  pedidoKey?: string;
  itensKey?: string;
  dataKey?: string;
  cepKey?: string;
  rotaKey?: string;
} {
  const mapping: {
    caixaKey?: string;
    pedidoKey?: string;
    itensKey?: string;
    dataKey?: string;
    cepKey?: string;
    rotaKey?: string;
  } = {};

  for (const header of headers) {
    const norm = normalizeColumnKey(header);

    // Caixa detection
    if (!mapping.caixaKey) {
      if (['caixa', 'codigocaixa', 'codcaixa', 'idcaixa', 'volume', 'etiqueta', 'barcode', 'box', 'codigo', 'picklist'].includes(norm) ||
          norm.includes('caixa') || norm.includes('etiqueta') || norm.includes('barcode') || norm.includes('picklist')) {
        mapping.caixaKey = header;
        continue;
      }
    }

    // Pedido detection
    if (!mapping.pedidoKey) {
      if (['pedido', 'numpedido', 'numeropedido', 'ordem', 'numordem', 'order', 'doc', 'numdoc'].includes(norm) ||
          norm.includes('pedido') || norm.includes('ordem')) {
        mapping.pedidoKey = header;
        continue;
      }
    }

    // Itens detection
    if (!mapping.itensKey) {
      if (['itens', 'qtditens', 'quantidade', 'qtd', 'totalitens', 'unidades', 'items', 'qty', 'volumeitens', 'pecas', 'materiais', 'qtdmateriais', 'totalmateriais'].includes(norm) ||
          norm.includes('iten') || norm.includes('materiai') || norm.includes('qtd') || norm.includes('quant')) {
        mapping.itensKey = header;
        continue;
      }
    }

    // CEP Entrega detection (check before generic fields)
    if (!mapping.cepKey) {
      if (['cepentrega', 'cepdeentrega', 'cep', 'cepedestino', 'cepdestion', 'codigopostal', 'zipcode', 'zip', 'cependereco'].includes(norm) ||
          norm.includes('cep') || norm.includes('postal')) {
        mapping.cepKey = header;
        continue;
      }
    }

    // Rota detection
    if (!mapping.rotaKey) {
      if (['rota', 'rotas', 'itinerario', 'linha', 'route', 'codrota', 'nomedeentrega'].includes(norm) ||
          norm.includes('rota') || norm.includes('route')) {
        mapping.rotaKey = header;
        continue;
      }
    }

    // Data Captação detection
    if (!mapping.dataKey) {
      if (['datacaptacao', 'datacaptacao', 'captacao', 'data', 'datahora', 'datacriacao', 'captura', 'date', 'datetime', 'emissao'].includes(norm) ||
          norm.includes('captacao') || norm.includes('data') || norm.includes('date')) {
        mapping.dataKey = header;
        continue;
      }
    }
  }

  // Fallback defaults if exact match not found
  if (!mapping.caixaKey && headers.length > 0) mapping.caixaKey = headers[0];
  if (!mapping.pedidoKey && headers.length > 1) mapping.pedidoKey = headers[1];
  // Do not infer the quantity column from position: it may be a date or route.

  return mapping;
}

export async function parseBaseFile(file: File, existingCaixas: Set<string>): Promise<{
  rows: ImportPreviewRow[];
  headers: string[];
  mapping: ReturnType<typeof detectColumnMapping>;
  summary: {
    total: number;
    novas: number;
    atualizar: number;
    invalidas: number;
  };
}> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
  
  // Use first sheet
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  
  // A common five-column export has no header: Caixa, Pedido, Itens, Nome, Data.
  // Detect its shape from TWO data rows before deciding whether to consume row 1 as headers.
  const matrix = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '', raw: false });
  const rawMatrix = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '', raw: true });
  const looksLikeData = (row: any[]) => row.length === 5 &&
    /^\\d{6,}$/.test(String(row[0] ?? '').trim()) &&
    /^\\d{6,}$/.test(String(row[1] ?? '').trim()) &&
    positiveMaterials(row[2]) !== null &&
    typeof row[3] === 'string' && row[3].trim().length > 1 &&
    parseDateTimeFlexible(row[4]) !== undefined;
  const headerless = matrix.length >= 2 && looksLikeData(matrix[0]) && looksLikeData(matrix[1]);
  const positionalHeaders = ['Caixa', 'Pedido', 'Itens', 'Nome', 'Data Captação'];
  const positionalRows = (rows: any[][]) => rows.map(row =>
    Object.fromEntries(positionalHeaders.map((key, index) => [key, row[index] ?? ''])));
  const rawData: Record<string, any>[] = headerless
    ? positionalRows(matrix) : XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '', raw: false });
  const rawQuantities: Record<string, any>[] = headerless
    ? positionalRows(rawMatrix) : XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '', raw: true });
  if (rawData.length === 0) {
    throw new Error('O arquivo selecionado está vazio.');
  }

  const headers = Object.keys(rawData[0]);
  const mapping = detectColumnMapping(headers);

  const rows: ImportPreviewRow[] = [];
  let novas = 0;
  let atualizar = 0;
  let invalidas = 0;

  for (let i = 0; i < rawData.length; i++) {
    const raw = rawData[i];
    const caixaVal = mapping.caixaKey ? String(raw[mapping.caixaKey] ?? '').trim().toUpperCase() : '';
    const pedidoVal = mapping.pedidoKey ? String(raw[mapping.pedidoKey] ?? '').trim() : '';
    const itensRaw = mapping.itensKey ? rawQuantities[i]?.[mapping.itensKey] : undefined;
    const cepVal = mapping.cepKey ? String(raw[mapping.cepKey] ?? '').trim() : undefined;
    const rotaVal = mapping.rotaKey ? String(raw[mapping.rotaKey] ?? '').trim() : undefined;
    const dataRaw = mapping.dataKey ? raw[mapping.dataKey] : undefined;

    const quantity=positiveMaterials(itensRaw);
    const itensVal=quantity??0;

    const dataISO = parseDateTimeFlexible(dataRaw);
    const invalidDate = dataRaw != null && String(dataRaw).trim() !== '' && !dataISO;

    if (!caixaVal || !pedidoVal || quantity===null || invalidDate) {
      invalidas++;
      rows.push({
        caixa: caixaVal || `(Linha ${i + 2} sem Caixa)`,
        pedido: pedidoVal || '(Sem Pedido)',
        itens: itensVal,
        data_captacao: dataISO,
        cep_entrega: cepVal,
        rota: rotaVal,
        status: 'invalido',
        erro: !caixaVal ? 'Caixa ausente' : !pedidoVal ? 'Pedido ausente' : quantity===null ? 'Materiais ausentes ou inválidos' : 'Data de captação inválida'
      });
      continue;
    }

    const isExisting = existingCaixas.has(caixaVal);
    if (isExisting) {
      atualizar++;
      rows.push({
        caixa: caixaVal,
        pedido: pedidoVal,
        itens: itensVal,
        data_captacao: dataISO,
        cep_entrega: cepVal,
        rota: rotaVal,
        status: 'atualizar'
      });
    } else {
      novas++;
      rows.push({
        caixa: caixaVal,
        pedido: pedidoVal,
        itens: itensVal,
        data_captacao: dataISO,
        cep_entrega: cepVal,
        rota: rotaVal,
        status: 'novo'
      });
    }
  }

  return {
    rows,
    headers,
    mapping,
    summary: {
      total: rawData.length,
      novas,
      atualizar,
      invalidas
    }
  };
}

// --- SEPARADORES IMPORT PARSER ---

export function detectSeparadorColumnMapping(headers: string[]): {
  idKey?: string;
  nomeKey?: string;
  statusKey?: string;
} {
  const mapping: {
    idKey?: string;
    nomeKey?: string;
    statusKey?: string;
  } = {};

  for (const header of headers) {
    const norm = normalizeColumnKey(header);

    // ID detection
    if (!mapping.idKey) {
      if (['id', 'codigo', 'cod', 'identificador', 'idcolaborador', 'idseparador', 'matricula'].includes(norm) ||
          norm === 'id' || norm.startsWith('id_') || norm.startsWith('cod_')) {
        mapping.idKey = header;
        continue;
      }
    }

    // Nome detection
    if (!mapping.nomeKey) {
      if (['nome', 'nomedocolaborador', 'colaborador', 'separador', 'name', 'funcionario', 'operador', 'nomecompleto'].includes(norm) ||
          norm.includes('nome') || norm.includes('colaborador') || norm.includes('separador')) {
        mapping.nomeKey = header;
        continue;
      }
    }

    // Status detection
    if (!mapping.statusKey) {
      if (['status', 'ativo', 'situacao', 'estado', 'active', 'habilitado', 'situacaocolaborador'].includes(norm) ||
          norm.includes('status') || norm.includes('ativo') || norm.includes('situacao')) {
        mapping.statusKey = header;
        continue;
      }
    }
  }

  // Fallbacks if not auto-detected
  if (!mapping.nomeKey) {
    // If column 0 looks like an ID, column 1 is likely the name
    if (mapping.idKey && headers.length > 1) {
      mapping.nomeKey = headers[1];
    } else if (headers.length > 0) {
      mapping.nomeKey = headers[0];
    }
  }

  return mapping;
}

export function parseStatusBoolean(val: any): boolean {
  if (val === undefined || val === null || val === '') return true;
  if (typeof val === 'boolean') return val;

  const str = String(val).trim().toLowerCase();
  const inactiveValues = ['inativo', 'inactive', 'nao', 'não', 'n', 'false', '0', 'desativado', 'afastado', 'bloqueado', 'off'];
  if (inactiveValues.includes(str)) return false;

  return true;
}

export async function parseSeparadoresFile(
  file: File,
  existingSeparadores: Separador[]
): Promise<{
  rows: ImportSeparadorPreviewRow[];
  headers: string[];
  mapping: ReturnType<typeof detectSeparadorColumnMapping>;
  summary: {
    total: number;
    novos: number;
    atualizados: number;
    semMudanca: number;
    invalidos: number;
  };
}> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });

  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];

  const rawData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '', raw: false });
  if (rawData.length === 0) {
    throw new Error('O arquivo selecionado está vazio.');
  }

  const headers = Object.keys(rawData[0]);
  const mapping = detectSeparadorColumnMapping(headers);

  const rows: ImportSeparadorPreviewRow[] = [];
  let novos = 0;
  let atualizados = 0;
  let semMudanca = 0;
  let invalidos = 0;

  for (let i = 0; i < rawData.length; i++) {
    const raw = rawData[i];
    const idVal = mapping.idKey ? String(raw[mapping.idKey] ?? '').trim() : '';
    const nomeVal = mapping.nomeKey ? String(raw[mapping.nomeKey] ?? '').trim() : '';
    const statusRaw = mapping.statusKey ? raw[mapping.statusKey] : true;
    const ativoVal = parseStatusBoolean(statusRaw);

    if (!nomeVal) {
      invalidos++;
      rows.push({
        id: idVal,
        nome: `(Linha ${i + 2} sem Nome)`,
        ativo: ativoVal,
        status: 'invalido',
        erro: 'Nome do colaborador está em branco'
      });
      continue;
    }

    // Match by ID first, then by exact case-insensitive Name
    let matched: Separador | undefined;
    if (idVal) {
      matched = existingSeparadores.find(s => s.id.toLowerCase() === idVal.toLowerCase());
    }
    if (!matched) {
      matched = existingSeparadores.find(s => s.nome.toLowerCase() === nomeVal.toLowerCase());
    }

    if (matched) {
      const mudancas: string[] = [];
      if (matched.nome !== nomeVal) {
        mudancas.push(`Nome: "${matched.nome}" → "${nomeVal}"`);
      }
      if (matched.ativo !== ativoVal) {
        mudancas.push(`Status: ${matched.ativo ? 'Ativo' : 'Inativo'} → ${ativoVal ? 'Ativo' : 'Inativo'}`);
      }

      if (mudancas.length > 0) {
        atualizados++;
        rows.push({
          id: matched.id,
          nome: nomeVal,
          ativo: ativoVal,
          status: 'atualizar',
          mudancas,
          originalNome: matched.nome,
          originalAtivo: matched.ativo
        });
      } else {
        semMudanca++;
        rows.push({
          id: matched.id,
          nome: nomeVal,
          ativo: ativoVal,
          status: 'sem_mudanca',
          originalNome: matched.nome,
          originalAtivo: matched.ativo
        });
      }
    } else {
      novos++;
      rows.push({
        id: idVal || undefined,
        nome: nomeVal,
        ativo: ativoVal,
        status: 'novo',
        mudancas: ['Novo colaborador a ser cadastrado']
      });
    }
  }

  return {
    rows,
    headers,
    mapping,
    summary: {
      total: rawData.length,
      novos,
      atualizados,
      semMudanca,
      invalidos
    }
  };
}
