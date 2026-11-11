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
  return new Promise((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData: { data, targets }, resourceLimits: { maxOldGenerationSizeMb: 128 } });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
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
  });
}
