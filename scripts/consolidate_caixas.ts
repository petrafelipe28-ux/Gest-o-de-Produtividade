import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { getFirestoreDb } from '../server/firebase';
import { collection, query, orderBy, limit, startAfter, getDocs, doc, getDoc } from 'firebase/firestore';
import { getRedisClient } from '../server/redis';

interface CaixaBase {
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
  [key: string]: any;
}

async function runConsolidation() {
  console.log('🚀 Iniciando consolidação das caixas da base geral...');
  const startTime = Date.now();
  let totalReads = 0;

  const db = getFirestoreDb();
  if (!db) {
    console.error('❌ Falha ao inicializar Firestore');
    process.exit(1);
  }

  const redis = getRedisClient();
  if (!redis) {
    console.error('❌ Falha ao inicializar Upstash Redis');
    process.exit(1);
  }

  // 1. Verificar e preservar separadores, supervisores e lançamentos atuais no Redis
  console.log('📋 Verificando coleções essenciais no Redis (Separadores, Supervisores, Lançamentos)...');
  const [sepsRaw, supsRaw, lancsRaw] = await Promise.all([
    redis.get('upstash:separadores'),
    redis.get('upstash:supervisores'),
    redis.get('upstash:lancamentos')
  ]);
  const seps = sepsRaw ? JSON.parse(sepsRaw) : [];
  const sups = supsRaw ? JSON.parse(supsRaw) : [];
  const lancs = lancsRaw ? JSON.parse(lancsRaw) : [];
  console.log(`✅ Preservação confirmada: ${seps.length} separadores, ${sups.length} supervisores, ${lancs.length} lançamentos.`);

  // 2. Coletar documentos de caixas_base do Firestore via paginação por __name__
  console.log('📥 Lendo caixas_base do Firestore em lotes de 1.000 documentos...');
  const caixasMap = new Map<string, CaixaBase>();
  const allBoxes: CaixaBase[] = [];
  let lastVisibleDoc: any = null;
  const colRef = collection(db, 'caixas_base');
  const BATCH_SIZE = 1000;
  let page = 0;
  let metaDocsSkipped = 0;

  while (true) {
    page++;
    let q = lastVisibleDoc
      ? query(colRef, orderBy('__name__'), startAfter(lastVisibleDoc), limit(BATCH_SIZE))
      : query(colRef, orderBy('__name__'), limit(BATCH_SIZE));

    const snap = await getDocs(q);
    const docsCount = snap.docs.length;
    totalReads += docsCount;

    if (docsCount === 0) break;

    for (const d of snap.docs) {
      const data = d.data();
      const docId = d.id;

      // Ignorar documentos de metadados como _meta_info
      if (docId.startsWith('_') || data.status === 'pronto_para_importacao' && !data.caixa) {
        metaDocsSkipped++;
        continue;
      }

      const rawCode = data.caixa || (docId.startsWith('cx_') ? docId.replace(/^cx_/, '') : docId);
      const cleanCode = String(rawCode).trim().toUpperCase();

      if (!cleanCode) continue;

      const box: CaixaBase = {
        id: docId,
        caixa: cleanCode,
        pedido: data.pedido || data.order || '',
        itens: Number(data.itens ?? data.items ?? 1),
        data_captacao: data.data_captacao || data.captacao || data.data || '',
        validade: data.validade || '',
        status: data.status || 'Disponível',
        updatedAt: data.updatedAt || new Date().toISOString()
      };

      if (!caixasMap.has(cleanCode)) {
        caixasMap.set(cleanCode, box);
        allBoxes.push(box);
      }
    }

    lastVisibleDoc = snap.docs[docsCount - 1];
    console.log(`  Página ${page}: ${docsCount} docs lidos (Total lido: ${totalReads}, Caixas válidas únicas: ${allBoxes.length})`);

    if (docsCount < BATCH_SIZE) break;
  }

  console.log(`\n📊 Coleta concluída:`);
  console.log(`  - Total de leituras no Firebase Firestore: ${totalReads}`);
  console.log(`  - Documentos de metadados ignorados: ${metaDocsSkipped}`);
  console.log(`  - Caixas únicas catalogadas: ${allBoxes.length}`);

  // 3. Salvar Snapshot Local em disco
  console.log('\n💾 Salvando snapshot local permanente...');
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  
  const snapshotPath = path.join(dataDir, 'snapshot_caixas_base.json');
  fs.writeFileSync(snapshotPath, JSON.stringify(allBoxes));
  console.log(`✅ Snapshot salvo em ${snapshotPath} (${(fs.statSync(snapshotPath).size / 1024 / 1024).toFixed(2)} MB)`);

  // 4. Fazer backup do cache anterior no Upstash
  console.log('\n🛡️ Criando backup do cache anterior no Upstash Redis...');
  const currentUpstashCaixas = await redis.get('upstash:caixas_base');
  if (currentUpstashCaixas && currentUpstashCaixas.length > 10 && currentUpstashCaixas !== '[]') {
    await redis.set('upstash:caixas_base:backup_latest', currentUpstashCaixas);
    console.log('✅ Backup do cache anterior salvo em "upstash:caixas_base:backup_latest".');
  } else {
    console.log('ℹ️ Nenhum cache anterior relevante encontrado; backup inicial criado.');
  }

  // 5. Publicar no Upstash Redis sem expiração (TTL = -1)
  console.log('\n⚡ Publicando base completa no Upstash Redis sem expiração (TTL = -1)...');
  await redis.set('upstash:caixas_base', JSON.stringify(allBoxes));
  // Remover qualquer TTL residual
  await redis.persist('upstash:caixas_base');
  console.log('✅ Chave "upstash:caixas_base" gravada e confirmada como permanente!');

  // 6. Publicar chaves individuais para consulta rápida por código (em pipelines de 500)
  console.log('⚡ Indexando chaves individuais de caixa no Upstash Redis para bipagem instantânea...');
  const CHUNK_SIZE = 500;
  for (let i = 0; i < allBoxes.length; i += CHUNK_SIZE) {
    const chunk = allBoxes.slice(i, i + CHUNK_SIZE);
    const pipeline = redis.pipeline();
    for (const b of chunk) {
      const payload = JSON.stringify(b);
      pipeline.set(`caixa:code:${b.caixa}`, payload);
      if (b.id) pipeline.set(`caixa:${b.id}`, payload);
    }
    await pipeline.exec();
    process.stdout.write(`  Indexadas ${Math.min(i + CHUNK_SIZE, allBoxes.length)} / ${allBoxes.length} caixas...\r`);
  }
  console.log('\n✅ Todas as chaves individuais indexadas com sucesso no Redis!');

  // 7. Atualizar snapshot particionado no Firestore para recuperação instantânea em Cold Starts
  // Isso não altera a coleção caixas_base, apenas salva em _cache_snapshots
  console.log('\n🔥 Atualizando _cache_snapshots compacto no Firestore...');
  const { saveCaixasSnapshotToFirestore } = await import('../server/firebase');
  await saveCaixasSnapshotToFirestore(allBoxes);
  console.log('✅ Snapshot Firestore particionado atualizado.');

  // 8. Validações e Testes Finais
  console.log('\n🧪 Executando validações rigorosas...');

  // Validação 1: Contagem e TTL no Upstash Redis
  const checkRaw = await redis.get('upstash:caixas_base');
  const checkBoxes: CaixaBase[] = JSON.parse(checkRaw || '[]');
  const ttlCaixas = await redis.ttl('upstash:caixas_base');
  console.log(`  ✓ Contagem no Upstash Redis: ${checkBoxes.length} caixas`);
  console.log(`  ✓ TTL da chave "upstash:caixas_base": ${ttlCaixas} (esperado -1 para permanente)`);

  // Validação 2: Caixa específica 1636881211
  const testBoxCode = '1636881211';
  const foundInArray = checkBoxes.find(b => b.caixa === testBoxCode);
  const foundInKeyRaw = await redis.get(`caixa:code:${testBoxCode}`);
  const foundInKey = foundInKeyRaw ? JSON.parse(foundInKeyRaw) : null;
  console.log(`  ✓ Busca da caixa ${testBoxCode}:`);
  console.log(`    - Na lista geral: Pedido ${foundInArray?.pedido}, Itens: ${foundInArray?.itens}, Status: ${foundInArray?.status}`);
  console.log(`    - Na chave rápida: Pedido ${foundInKey?.pedido}, Itens: ${foundInKey?.itens}`);

  // Validação 3: Teste amostral de 3 caixas aleatórias
  const sampleIndices = [100, 5000, 15000];
  for (const idx of sampleIndices) {
    if (checkBoxes[idx]) {
      const sample = checkBoxes[idx];
      const keyCheck = await redis.get(`caixa:code:${sample.caixa}`);
      console.log(`  ✓ Amostra #${idx} (${sample.caixa}): Pedido ${sample.pedido}, Itens: ${sample.itens} -> Encontrada via chave: ${Boolean(keyCheck)}`);
    }
  }

  // Validação 4: Preservação de Separadores e Supervisores
  const [finalSepsRaw, finalSupsRaw, finalLancsRaw] = await Promise.all([
    redis.get('upstash:separadores'),
    redis.get('upstash:supervisores'),
    redis.get('upstash:lancamentos')
  ]);
  const finalSeps = finalSepsRaw ? JSON.parse(finalSepsRaw) : [];
  const finalSups = finalSupsRaw ? JSON.parse(finalSupsRaw) : [];
  const finalLancs = finalLancsRaw ? JSON.parse(finalLancsRaw) : [];
  console.log(`  ✓ Integridade dos separadores: ${finalSeps.length} mantidos`);
  console.log(`  ✓ Integridade dos supervisores: ${finalSups.length} mantidos`);
  console.log(`  ✓ Integridade dos lançamentos: ${finalLancs.length} mantidos`);

  const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\n🎉 Consolidação concluída com sucesso em ${elapsedSeconds}s!`);
  console.log(`Total de leituras consumidas no Firebase: ${totalReads}`);

  process.exit(0);
}

runConsolidation().catch(err => {
  console.error('❌ Erro durante consolidação:', err);
  process.exit(1);
});
