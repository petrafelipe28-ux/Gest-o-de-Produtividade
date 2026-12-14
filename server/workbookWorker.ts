import {resourceBudget} from './resourceBudgetManager';
import { Worker } from 'node:worker_threads';
import { buildWorkbook, type WorkbookData } from './workbook';

/** CPU-heavy XLSX generation and file I/O never run on the HTTP event loop. */
export function writeWorkbookIsolated(data: WorkbookData, targets: string[]): Promise<void> {
  const code = `
    const { parentPort, workerData, threadId } = require('node:worker_threads');
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const build = ${buildWorkbook.toString()};
    (async () => {
      const buffer = build(workerData.data, require('xlsx'));
      const errors = [];
      for (const target of [...new Set(workerData.targets)]) {
        const temporary = target + '.tmp-' + process.pid + '-' + threadId;
        try {
          await fs.access(path.dirname(target));
          await fs.writeFile(temporary, buffer);
          await fs.rename(temporary, target);
        } catch (error) {
          await fs.unlink(temporary).catch(() => {});
          errors.push(error.message);
        }
      }
      if (errors.length) throw new Error(errors.join('; '));
      parentPort.postMessage({ok:true});
    })().catch(error => parentPort.postMessage({ok:false,error:error.message}));
  `;
  const release=resourceBudget.acquireWorker();
  return new Promise<void>((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData: { data, targets }, resourceLimits: { maxOldGenerationSizeMb: 128 } });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      release();
      void worker.terminate();
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => {
      void worker.terminate();
      finish(new Error('Exportação Excel excedeu o tempo limite; a cópia anterior foi preservada quando possível.'));
    }, 120000);
    timer.unref();
    worker.once('message', result => finish(result.ok ? undefined : new Error(result.error)));
    worker.once('error', finish);
    worker.once('exit', code => { if (!settled) finish(new Error('Exportação Excel terminou sem confirmação: ' + code)); });
  }).finally(release);
}

/** Manual downloads use the same six-sheet builder, outside the HTTP event loop. */
export function generateWorkbookIsolated(data: WorkbookData): Promise<Buffer> {
  const release=resourceBudget.acquireWorker();
  return new Promise<Buffer>((resolve, reject) => {
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads');
      const build = ${buildWorkbook.toString()};
      try {
        const buffer = build(workerData, require('xlsx'));
        const bytes = Uint8Array.from(buffer);
        parentPort.postMessage({ok:true, bytes}, [bytes.buffer]);
      } catch { parentPort.postMessage({ok:false}); }
    `, { eval: true, workerData: data, resourceLimits: { maxOldGenerationSizeMb: 128 } });
    let settled = false;
    const finish = (error?: Error, buffer?: Buffer) => {
      if (settled) return;
      settled = true;
      release();
      void worker.terminate();
      clearTimeout(timer);
      if (error) reject(error); else resolve(buffer!);
    };
    const timer = setTimeout(() => {
      void worker.terminate();
      finish(new Error('Exportação excedeu o tempo limite. Tente novamente.'));
    }, 120000);
    timer.unref();
    worker.once('message', result => finish(result.ok ? undefined : new Error('Não foi possível gerar a planilha.'), result.ok ? Buffer.from(result.bytes) : undefined));
    worker.once('error', () => finish(new Error('Falha no processamento da planilha.')));
    worker.once('exit', () => { if (!settled) finish(new Error('Exportação interrompida antes de concluir.')); });
  }).finally(release);
}

