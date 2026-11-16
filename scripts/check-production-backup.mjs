import { readFile } from 'node:fs/promises';

const collections = [
  'caixas_base', 'lancamentos', 'separadores', 'supervisores', 'tempos_operacao',
  'reinicios_produtividade', 'produtos', 'tempos_ociosos', 'exclusoes_metricas_antigas',
  'estados_atividade', 'produtos_lote_recibos', 'produtos_auditoria',
  'lancamentos_confirmacao_indices'
];
const string = value => typeof value === 'string' && value.trim() ? value.trim() : null;
const code = value => string(value)?.replace(/[\x00-\x1f\x7f]/g, '').trim().toUpperCase() || null;
function inspect(rows, select) {
  const keys = new Set();
  let missing = 0, repeated = 0;
  for (const row of rows) {
    const key = select(row);
    if (!key) missing++;
    else if (keys.has(key)) repeated++;
    else keys.add(key);
  }
  return { keys, missing, repeated };
}
const hex = (value, length) => typeof value === 'string' && value.length === length && /^[a-f\d]+$/i.test(value);

function analyze(data, cloud) {
  if (!data || Array.isArray(data) || typeof data !== 'object') throw Error();
  if (cloud !== undefined && (!cloud || Array.isArray(cloud) || typeof cloud !== 'object')) throw Error();
  const contagens = Object.fromEntries(collections.map(name =>
    [name, Array.isArray(data[name]) ? data[name].length : null]));
  const ids = Object.fromEntries(collections.filter(name => Array.isArray(data[name])).map(name => {
    const {missing, repeated} = inspect(data[name], row => string(row?.id));
    return [name, { semId:missing, ocorrenciasDuplicadas:repeated }];
  }));
  const boxes = Array.isArray(data.caixas_base) ? inspect(data.caixas_base, row => code(row?.caixa)) : null;
  const launches = Array.isArray(data.lancamentos) ? data.lancamentos : null;
  const separators = Array.isArray(data.separadores) ? data.separadores : null;
  const users = Array.isArray(data.supervisores) ? data.supervisores : null;
  const validScrypt = row => hex(row?.passwordHash, 128) && !!string(row?.passwordSalt);
  const userEmails = users ? inspect(users, row => string(row?.email)?.toLowerCase()) : null;
  const integridade = {
    ids,
    caixasSemCodigo:boxes?.missing ?? null,
    codigosCaixaDuplicados:boxes?.repeated ?? null,
    lancamentosSemCaixaCorrespondente:boxes && launches ? launches.filter(row => !boxes.keys.has(code(row?.caixa))).length : null,
    lotesDistintos:launches ? inspect(launches, row => string(row?.loteConfirmacaoId)).keys.size : null,
    lancamentosSemIdDeLote:launches ? launches.filter(row => !string(row?.loteConfirmacaoId)).length : null,
    separadoresAtivos:separators ? separators.filter(row => row?.ativo === true).length : null,
    separadoresInativos:separators ? separators.filter(row => row?.ativo === false).length : null,
    contasComFormatoDeHashESaltCompativel:users ? users.filter(validScrypt).length : null,
    contasSemFormatoCompativel:users ? users.filter(row => !validScrypt(row)).length : null,
    emailsAusentes:userEmails?.missing ?? null,
    emailsDuplicados:userEmails?.repeated ?? null
  };
  const comparacao = cloud === undefined ? null : Object.fromEntries(collections.map(name => {
    const count = cloud[name];
    const confirmed = Number.isSafeInteger(count) && count >= 0 ? count : null;
    return [name, { firestoreConfirmado:confirmed,
      diferencaFirestoreMenosBackup:confirmed !== null && contagens[name] !== null ? confirmed - contagens[name] : null }];
  }));
  return { contagens, integridade, comparacao };
}

try {
  const [backupPath, cloudPath] = process.argv.slice(2);
  if (!backupPath) throw Error();
  const data = JSON.parse(await readFile(backupPath, 'utf8'));
  const cloud = cloudPath ? JSON.parse(await readFile(cloudPath, 'utf8')) : undefined;
  console.log(JSON.stringify(analyze(data, cloud), null, 2));
} catch {
  console.error('Não foi possível analisar os arquivos. Uso: node check-production-backup.mjs backup.json [contagens-firestore.json]');
  process.exitCode = 1;
}
