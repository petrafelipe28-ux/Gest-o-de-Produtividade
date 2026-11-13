import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

export interface CaixaBase {
  id?: string;
  caixa: string;
  pedido?: string;
  itens?: number;
  items?: number;
  data_captacao?: string;
  validade?: string;
  operador?: string;
  criadoEm?: string;
  status?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface DiscardedCaixaRecord {
  caixa: string;
  discardedId: string;
  discardedUpdatedAt: string;
  discardedDataCaptacao: string;
  discardedPedido: string;
  discardedItens: number;
  keptId: string;
  keptUpdatedAt: string;
  keptDataCaptacao: string;
  keptPedido: string;
  keptItens: number;
  reason: string;
}

/**
 * Extrai timestamp numérico em milissegundos para ordenação cronológica rigorosa.
 */
export function getDocTimestamp(doc: CaixaBase): number {
  if (doc.updatedAt) {
    const t = new Date(doc.updatedAt).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (doc.data_captacao) {
    const t = new Date(doc.data_captacao).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (doc.criadoEm) {
    const t = new Date(doc.criadoEm).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  return 0;
}

/**
 * Deduplica documentos preservando estritamente a OCORRÊNCIA MAIS RECENTE
 * e isolando todos os documentos anteriores descartados para auditoria completa.
 */
export function deduplicateKeepingMostRecent(rawDocs: CaixaBase[]): {
  uniqueBoxes: CaixaBase[];
  discardedRecords: DiscardedCaixaRecord[];
  summary: {
    totalRaw: number;
    totalUnique: number;
    totalDiscarded: number;
  };
} {
  const groups = new Map<string, CaixaBase[]>();

  for (const doc of rawDocs) {
    const code = String(doc.caixa || '').trim().toUpperCase();
    if (!code) continue;
    if (!groups.has(code)) {
      groups.set(code, []);
    }
    groups.get(code)!.push({ ...doc, caixa: code });
  }

  const uniqueBoxes: CaixaBase[] = [];
  const discardedRecords: DiscardedCaixaRecord[] = [];

  for (const [code, docs] of groups.entries()) {
    if (docs.length === 1) {
      uniqueBoxes.push(docs[0]);
    } else {
      // Ordena decrescente: o registro mais recente fica no índice 0
      docs.sort((a, b) => {
        const timeA = getDocTimestamp(a);
        const timeB = getDocTimestamp(b);
        if (timeA !== timeB) return timeB - timeA;
        // Critério secundário: se mesmo timestamp, prefere o que tem mais campos preenchidos
        const scoreA = (a.pedido ? 2 : 0) + (a.itens ? 1 : 0) + (a.data_captacao ? 1 : 0);
        const scoreB = (b.pedido ? 2 : 0) + (b.itens ? 1 : 0) + (b.data_captacao ? 1 : 0);
        return scoreB - scoreA;
      });

      const kept = docs[0];
      uniqueBoxes.push(kept);

      for (let i = 1; i < docs.length; i++) {
        const discarded = docs[i];
        discardedRecords.push({
          caixa: code,
          discardedId: discarded.id || 'sem-id',
          discardedUpdatedAt: discarded.updatedAt || '',
          discardedDataCaptacao: discarded.data_captacao || '',
          discardedPedido: discarded.pedido || '',
          discardedItens: Number(discarded.itens ?? discarded.items ?? 1),
          keptId: kept.id || 'sem-id',
          keptUpdatedAt: kept.updatedAt || '',
          keptDataCaptacao: kept.data_captacao || '',
          keptPedido: kept.pedido || '',
          keptItens: Number(kept.itens ?? kept.items ?? 1),
          reason: `Substituído por ocorrência mais recente (Mantido: ${kept.updatedAt || kept.data_captacao || 'recente'} vs Descartado: ${discarded.updatedAt || discarded.data_captacao || 'antigo'})`
        });
      }
    }
  }

  return {
    uniqueBoxes,
    discardedRecords,
    summary: {
      totalRaw: rawDocs.length,
      totalUnique: uniqueBoxes.length,
      totalDiscarded: discardedRecords.length
    }
  };
}

async function runConsolidation() {
  console.log('🚀 Iniciando consolidação das caixas da base geral...');
  const startTime = Date.now();
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const candidatePaths = [
    process.env.RAW_BACKUP_PATH,
    path.join(dataDir, 'backup_caixas_23565_raw.json'),
    path.join(dataDir, 'backup_caixas_raw.json'),
    '/workspace/scratch/6d5868e7f1d2/backup_caixas_23565_nao_validado_2026-10-26.json',
    path.join(dataDir, 'snapshot_caixas_base.json')
  ].filter(Boolean) as string[];

  let rawDocs: CaixaBase[] = [];
  let sourceLoaded = '';

  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      try {
        const content = fs.readFileSync(p, 'utf8');
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed) && parsed.length > 0) {
          rawDocs = parsed;
          sourceLoaded = p;
          console.log(`📁 Dados carregados com sucesso do arquivo local: ${p} (${rawDocs.length} documentos).`);
          break;
        }
      } catch (err: any) {
        console.warn(`Aviso ao ler ${p}:`, err.message);
      }
    }
  }

  // Se nenhum arquivo bruto foi encontrado e Firestore não foi expressamente autorizado via CLI
  const allowLiveReads = process.argv.includes('--allow-firestore-read');

  if (rawDocs.length === 0 && !allowLiveReads) {
    console.error('\n⚠️ AVISO DE PROTEÇÃO DE COTA (Zero Impacto):');
    console.error('Nenhum arquivo de backup bruto foi localizado nos caminhos temporários:');
    candidatePaths.forEach(p => console.error(`  - ${p}`));
    console.error('\nPara proteger a cota diária do Firebase Firestore contra 23.565 leituras acidentais,');
    console.error('a leitura da coleção foi BLOQUEADA.');
    console.error('Se você possui o arquivo bruto, copie-o para "data/backup_caixas_23565_raw.json"');
    console.error('ou defina a variável RAW_BACKUP_PATH.');
    process.exit(1);
  }

  // Se autorizado expressamente a ler do Firestore (caso necessário no futuro)
  if (rawDocs.length === 0 && allowLiveReads) {
    console.log('⚠️ Flag --allow-firestore-read detectada. Coletando documentos de caixas_base do Firestore...');
    const { getFirestoreDb } = await import('../server/firebase');
    const { collection, query, orderBy, limit, startAfter, getDocs } = await import('../server/firestoreAdminAdapter');
    const db = getFirestoreDb();
    if (!db) {
      console.error('❌ Falha ao inicializar Firestore');
      process.exit(1);
    }
    const colRef = collection(db, 'caixas_base');
    const BATCH_SIZE = 1000;
    let lastVisibleDoc: any = null;
    let totalReads = 0;
    let page = 0;

    while (true) {
      page++;
      const q = lastVisibleDoc
        ? query(colRef, orderBy('__name__'), startAfter(lastVisibleDoc), limit(BATCH_SIZE))
        : query(colRef, orderBy('__name__'), limit(BATCH_SIZE));

      const snap = await getDocs(q);
      const docsCount = snap.docs.length;
      totalReads += docsCount;
      if (docsCount === 0) break;

      for (const d of snap.docs) {
        const data = d.data();
        const docId = d.id;
        if (docId.startsWith('_') || (data.status === 'pronto_para_importacao' && !data.caixa)) {
          continue;
        }
        const rawCode = data.caixa || (docId.startsWith('cx_') ? docId.replace(/^cx_/, '') : docId);
        const cleanCode = String(rawCode).trim().toUpperCase();
        if (!cleanCode) continue;

        rawDocs.push({
          id: docId,
          caixa: cleanCode,
          pedido: data.pedido || data.order || '',
          itens: Number(data.itens ?? data.items ?? 1),
          data_captacao: data.data_captacao || data.captacao || data.data || '',
          validade: data.validade || '',
          status: data.status || 'Disponível',
          updatedAt: data.updatedAt || new Date().toISOString()
        });
      }

      lastVisibleDoc = snap.docs[docsCount - 1];
      console.log(`  Página ${page}: ${docsCount} docs lidos (Total: ${totalReads})`);
      if (docsCount < BATCH_SIZE) break;
    }

    // Salvar o dump bruto ORIGINAL sem deduplicação para auditoria
    const rawDumpPath = path.join(dataDir, 'backup_caixas_raw.json');
    fs.writeFileSync(rawDumpPath, JSON.stringify(rawDocs, null, 2));
    console.log(`✅ Dump bruto completo salvo em ${rawDumpPath} (${rawDocs.length} documentos)`);
  }

  // EXECUTAR DEDUPLICAÇÃO CORRIGIDA: MANTENDO A OCORRÊNCIA MAIS RECENTE
  console.log(`\n🔍 Executando deduplicação com regra: MANTER OCORRÊNCIA MAIS RECENTE...`);
  const { uniqueBoxes, discardedRecords, summary } = deduplicateKeepingMostRecent(rawDocs);

  console.log(`📊 Resultado da Deduplicação:`);
  console.log(`  - Total de documentos analisados: ${summary.totalRaw}`);
  console.log(`  - Total de códigos únicos (ocorrência mais recente preservada): ${summary.totalUnique}`);
  console.log(`  - Total de documentos descartados (duplicados mais antigos): ${summary.totalDiscarded}`);

  // Salvar registros descartados para auditoria completa
  const discardedPathJson = path.join(dataDir, 'caixas_descartadas_duplicadas.json');
  fs.writeFileSync(discardedPathJson, JSON.stringify(discardedRecords, null, 2));
  console.log(`💾 Auditoria de descartados salva em ${discardedPathJson} (${discardedRecords.length} registros).`);

  if (discardedRecords.length > 0) {
    const csvHeader = 'Caixa;Id_Descartado;UpdatedAt_Descartado;Pedido_Descartado;Itens_Descartado;Id_Mantido;UpdatedAt_Mantido;Pedido_Mantido;Itens_Mantido;Motivo\r\n';
    const csvRows = discardedRecords.map(r => 
      `"${r.caixa}";"${r.discardedId}";"${r.discardedUpdatedAt}";"${r.discardedPedido}";${r.discardedItens};"${r.keptId}";"${r.keptUpdatedAt}";"${r.keptPedido}";${r.keptItens};"${r.reason}"`
    ).join('\r\n');
    const discardedPathCsv = path.join(dataDir, 'caixas_descartadas_duplicadas.csv');
    fs.writeFileSync(discardedPathCsv, '\uFEFF' + csvHeader + csvRows, 'utf8');
    console.log(`💾 Auditoria CSV de descartados salva em ${discardedPathCsv}.`);
  }

  // Salvar base consolidada validada
  const snapshotPath = path.join(dataDir, 'snapshot_caixas_base.json');
  fs.writeFileSync(snapshotPath, JSON.stringify(uniqueBoxes));
  console.log(`💾 Snapshot consolidado salvo em ${snapshotPath} (${uniqueBoxes.length} caixas).`);

  // Se solicitado publicar no Redis
  const { getRedisClient } = await import('../server/redis');
  const redis = getRedisClient();
  if (redis && process.argv.includes('--publish-redis')) {
    console.log('\n⚡ Publicando base consolidada validada no Upstash Redis sem expiração...');
    await redis.set('upstash:caixas_base', JSON.stringify(uniqueBoxes));
    await redis.persist('upstash:caixas_base');
    console.log('✅ Base validada no Upstash Redis atualizada!');
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\n🎉 Processamento concluído com sucesso em ${elapsed}s!`);
  process.exit(0);
}

// Se executado diretamente
if (process.argv[1] && process.argv[1].endsWith('consolidate_caixas.ts')) {
  runConsolidation().catch(err => {
    console.error('❌ Erro na consolidação:', err);
    process.exit(1);
  });
}
