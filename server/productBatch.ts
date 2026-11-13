import { createHash } from 'node:crypto';

export const PRODUCT_BATCH_LIMIT = 499; // One additional write for the receipt.
export interface BatchProduct { codigo: string; validade: string; operador: string }
export type SavedBatchProduct = BatchProduct & { id: string; criadoEm: string };
export class ProductBatchError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function parseProductBatch(input: unknown, key: unknown, actor: { id: string; name: string }) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) {
    throw new ProductBatchError(400, 'Informe uma chave Idempotency-Key válida e reutilize a mesma chave ao reenviar o lote.');
  }
  if (!Array.isArray(input) || input.length < 1 || input.length > PRODUCT_BATCH_LIMIT) {
    throw new ProductBatchError(400, `Envie de 1 a ${PRODUCT_BATCH_LIMIT} produtos por lote.`);
  }
  const products: BatchProduct[] = input.map(item => {
    if (typeof item?.codigo !== 'string' || typeof item?.validade !== 'string') {
      throw new ProductBatchError(400, 'Cada produto precisa de código e validade.');
    }
    const codigo = item.codigo.trim(), validade = item.validade.trim();
    if (!codigo || codigo.length > 256 || !validade || validade.length > 64) {
      throw new ProductBatchError(400, 'Código ou validade inválidos no lote.');
    }
    return { codigo, validade, operador: actor.name };
  });
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  return { products, batchId: hash([actor.id, key]), fingerprint: hash(products.map(({ codigo, validade }) => [codigo, validade])) };
}
export type ProductBatch = ReturnType<typeof parseProductBatch>;

interface BatchTransaction {
  readReceipt(): Promise<{ fingerprint: string; criadoEm: string; operador: string } | null>;
  writeReceipt(value: { fingerprint: string; criadoEm: string; operador: string }): void;
  writeProduct(product: SavedBatchProduct): void;
}

export async function commitProductBatch(batch: ProductBatch, transact: <T>(fn: (tx: BatchTransaction) => Promise<T>) => Promise<T>) {
  const now = new Date().toISOString();
  return transact(async tx => {
    const previous = await tx.readReceipt();
    if (previous && previous.fingerprint !== batch.fingerprint) {
      throw new ProductBatchError(409, 'Esta chave já foi usada para outro lote.');
    }
    const receipt = previous || { fingerprint: batch.fingerprint, criadoEm: now, operador: batch.products[0].operador };
    const products = batch.products.map((product, index) => ({
      ...product, operador: receipt.operador, id: `batch_${batch.batchId}_${index}`, criadoEm: receipt.criadoEm
    }));
    if (!previous) {
      for (const product of products) tx.writeProduct(product);
      tx.writeReceipt(receipt);
    }
    return { products, replayed: Boolean(previous) };
  });
}
