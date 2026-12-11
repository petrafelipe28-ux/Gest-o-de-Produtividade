import {recordDbUsage} from './dbUsage';
import { createHash } from 'node:crypto';

export const LANCAMENTOS_MANIFEST = 'upstash:lancamentos:months:v1';
const LEGACY = 'upstash:lancamentos';
type Entry = { month: string; key: string; count: number };
const baselines = new WeakMap<object, string | null>();
const incomplete = new WeakSet<object>();
export type MissingLaunchMonth = {month:string;expected:number};
const snapshots = new WeakMap<object,{rows:any[];length:number;manifest:string}>();
const PUBLISH = `
local current = redis.call('GET', KEYS[1]) or ''
if current ~= ARGV[1] then return 0 end
local next = cjson.decode(ARGV[2])
local retained = {}
for _, part in ipairs(next.parts) do retained[part.key] = true end
if current ~= '' then
  for _, part in ipairs(cjson.decode(current).parts) do
    if not retained[part.key] then redis.call('EXPIRE', part.key, 60) end
  end
end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('PERSIST', KEYS[2])
return 1`;

function decode(raw: string): any[] {
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.some(r => !r || typeof r.id !== 'string')) throw new Error('Cache de lançamentos inválido.');
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw new Error('IDs duplicados no cache de lançamentos.');
  return rows;
}

// UTC month is a storage partition only; displayed dates and report filters remain unchanged.
function monthOf(row: any): string {
  const month = typeof row.data === 'string' ? row.data.slice(0, 7) : '';
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : 'sem-data';
}

export async function loadLancamentosPartitions(client: any, recoverMonth: (month: string) => Promise<any[]>, forceCanonical = false, journalRows?: () => Promise<any[]>, missing?: MissingLaunchMonth[]): Promise<any[] | undefined> {
  const raw = await client.get(LANCAMENTOS_MANIFEST);
  baselines.set(client, raw);
  snapshots.delete(client);
  incomplete.delete(client);
  if (forceCanonical) return undefined;
  if (!raw) {
    const legacy = await client.get(LEGACY);
    if (legacy === null) return undefined;
    const rows = decode(legacy);
    await client.persist(LEGACY);
    return rows;
  }
  const manifest = JSON.parse(raw);
  if (manifest.version !== 1 || !Array.isArray(manifest.parts)) throw new Error('Manifesto de lançamentos inválido.');
  // Protect every still-existing active partition before trying any missing month.
  // Do not expire the legacy snapshot: it may be a verified recovery source.
  for (const part of manifest.parts as Entry[]) {
    if (!part.key.startsWith('upstash:lancamentos:month:') || !/^(\d{4}-(0[1-9]|1[0-2])|sem-data)$/.test(part.month)) throw new Error('Partição inválida.');
    await client.persist(part.key);
  }
  await client.persist(LEGACY);
  let legacyRows: any[] | undefined;
  let journal: any[] | undefined;
  const rows: any[] = [];
  for (const part of manifest.parts as Entry[]) {
    if (!part.key.startsWith('upstash:lancamentos:month:') || !/^(\d{4}-(0[1-9]|1[0-2])|sem-data)$/.test(part.month)) throw new Error('Partição inválida.');
    const cached = await client.get(part.key);
    if (cached !== null) {
      const items = decode(cached);
      if (items.length !== part.count || items.some(r => monthOf(r) !== part.month)) throw new Error('Partição de lançamentos incompleta.');
      rows.push(...items);
    } else {
      // An old snapshot may only replace a missing partition if it matches
      // the manifest's exact content hash and count, never merely its month.
      if (legacyRows === undefined) {
        const legacy = await client.get(LEGACY);
        try { legacyRows = legacy === null ? [] : decode(legacy); }
        catch { legacyRows = []; }
      }
      const matches = (source: any[]) => {
        const candidate = source.filter(r => monthOf(r) === part.month).sort((a,b)=>a.id.localeCompare(b.id));
        const payload = JSON.stringify(candidate);
        const digest = createHash('sha256').update(payload).digest('hex');
        return candidate.length === part.count && part.key === `upstash:lancamentos:month:${part.month}:${digest}` ? {candidate,payload} : undefined;
      };
      let recovered = matches(legacyRows);
      if (!recovered && journalRows) {
        if (journal === undefined) journal = await journalRows();
        recovered = matches(journal) || matches([...new Map([...legacyRows,...journal].map(r=>[r.id,r])).values()]);
      }
      if (recovered) {
        const {candidate,payload} = recovered;
        // CAS publication still guards against any concurrent manifest change.
        await client.set(part.key,payload,'NX');
        await client.persist(part.key);
        rows.push(...candidate);
        continue;
      }
      if (part.month === 'sem-data') throw new Error('Histórico legado sem data indisponível.');
      if(missing){ missing.push({month:part.month,expected:part.count}); incomplete.add(client); continue; }
      // Failure propagates: never publish a partially recovered history as complete.
      console.warn('[Recuperação] Partição ausente no Redis:', JSON.stringify({month:part.month,expected:part.count}));
      const items = await recoverMonth(part.month);
      if (!Array.isArray(items) || items.some(r => monthOf(r) !== part.month)) throw new Error('Recuperação mensal inválida.');
      const exact = matches(items);
      if (exact) { await client.set(part.key,exact.payload,'NX'); await client.persist(part.key); }
      rows.push(...items);
    }
  }
  if (await client.get(LANCAMENTOS_MANIFEST) !== raw) throw new Error('Histórico alterado por outra instância durante a recuperação.');
  return decode(JSON.stringify(rows));
}

export async function saveLancamentosPartitions(client: any, rows: any[], appendOnly=false): Promise<void> {
  if(incomplete.has(client))throw new Error('Manifesto incompleto: publicação de histórico bloqueada.');
  if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string'))throw new Error('Cache de lançamentos inválido.');
  if(new Set(rows.map(r=>r.id)).size!==rows.length)throw new Error('IDs duplicados no cache de lançamentos.');
  const snapshotLength=rows.length;
  if (!baselines.has(client)) throw new Error('Cache de lançamentos precisa ser carregado antes da publicação.');
  const expected = baselines.get(client) ?? '';
  if ((await client.get(LANCAMENTOS_MANIFEST) ?? '') !== expected) throw new Error('Cache atualizado por outra instância; publicação cancelada.');
  const groups = new Map<string, any[]>();
  for (let i=0;i<snapshotLength;i++) {
    const row=rows[i];
    const month = monthOf(row);
    const group = groups.get(month) || [];
    group.push(row); groups.set(month, group);
  }
  const parts: Entry[] = [];
  const previousParts:Entry[]=expected?JSON.parse(expected).parts:[];
  const previousKeys=new Set(previousParts.map(p=>p.key));
  const previousByMonth=new Map(previousParts.map(p=>[p.month,p]));
  const previous=snapshots.get(client);
  const canReuse=appendOnly&&previous?.rows===rows&&previous.manifest===expected&&previous.length<=snapshotLength;
  const dirtyMonths=new Set(canReuse?rows.slice(previous!.length,snapshotLength).map(monthOf):[]);
  // A failed publication must not become an eligible append baseline.
  snapshots.delete(client);
  let writes=0,skipped=0,bytes=0;
  for (const [month, items] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const old=previousByMonth.get(month);
    if(canReuse&&!dirtyMonths.has(month)&&old&&old.count===items.length&&await client.exists(old.key)){
      await client.persist(old.key);
      parts.push(old);skipped++;continue;
    }
    const payload = JSON.stringify([...items].sort((a, b) => a.id.localeCompare(b.id)));
    decode(payload);
    const digest = createHash('sha256').update(payload).digest('hex');
    const key = `upstash:lancamentos:month:${month}:${digest}`;
    // Active operational partitions are durable; only superseded generations expire.
    if(previousKeys.has(key)&&await client.exists(key)){skipped++;}
    else {
      const stored=await client.set(key,payload,'NX');
      if(stored==='OK')writes++;
      bytes+=Buffer.byteLength(payload);
    }
    await client.persist(key);
    parts.push({ month, key, count: items.length });
  }
  const next = JSON.stringify({ version: 1, parts });
  if(next===expected){
    if((await client.get(LANCAMENTOS_MANIFEST)??'')!==expected)throw new Error('Cache atualizado por outra instância; publicação cancelada.');
    snapshots.set(client,{rows,length:snapshotLength,manifest:next});
    recordDbUsage('Upstash / partições de lançamentos',{writes,skipped:skipped+1,bytes});return;
  }
  const published = await client.eval(PUBLISH, 2, LANCAMENTOS_MANIFEST, LEGACY, expected, next);
  if (published !== 1) throw new Error('Publicação de cache recusada: outra instância atualizou o histórico.');
  baselines.set(client, next);
  snapshots.set(client,{rows,length:snapshotLength,manifest:next});
  recordDbUsage('Upstash / partições de lançamentos',{writes:writes+1,skipped,bytes:bytes+Buffer.byteLength(next)});
}
