import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { decryptBackup } from "./protect-backup.mjs";

export function validateBackupWebhook(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      (url.hostname.endsWith(".logic.azure.com") ||
        url.hostname.endsWith(".api.powerplatform.com"))
    );
  } catch {
    return false;
  }
}
// Dedicated backup flow, separate from the existing spreadsheet/event synchronization.
// A 202 Accepted is not evidence that a file was saved.
export async function uploadEncryptedBackup(bytes, webhook, passphrase, send = fetch) {
  if (
    !validateBackupWebhook(webhook) ||
    !Buffer.isBuffer(bytes) ||
    bytes.length > 50 * 1024 * 1024
  )
    throw new Error("Arquivo criptografado ou destino inválido.");
  try {
    decryptBackup(bytes, passphrase).fill(0);
  } catch {
    throw new Error("Não foi possível autenticar a integridade do arquivo criptografado.");
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const filename = `cd-logistica-${sha256}.enc`;
  const response = await send(webhook, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "CD-Logistica-Encrypted-Backup/1.0",
      "Idempotency-Key": sha256,
    },
    body: JSON.stringify({
      type: "CD_LOGISTICA_ENCRYPTED_BACKUP_V1",
      filename,
      bytes: bytes.length,
      sha256,
      contentBase64: bytes.toString("base64"),
    }),
  });
  if (response.status !== 200 && response.status !== 201)
    throw new Error("O fluxo não confirmou o armazenamento do arquivo.");
  const receipt = await response.json();
  if (
    receipt?.stored !== true ||
    receipt.filename !== filename ||
    receipt.bytes !== bytes.length ||
    receipt.sha256 !== sha256
  )
    throw new Error("Recibo de armazenamento ausente ou incompatível.");
  return {
    status: "storage_receipt_received",
    filename,
    bytes: bytes.length,
    sha256,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const filename = process.argv[2];
    const info = await stat(filename);
    if (!info.isFile() || info.size > 50 * 1024 * 1024) throw Error();
    const result = await uploadEncryptedBackup(
      await readFile(filename),
      process.env.CD_BACKUP_WEBHOOK_URL,
      process.env.CD_BACKUP_PASSPHRASE,
    );
    console.log(JSON.stringify(result));
  } catch {
    console.error(
      "Envio de backup não confirmado. A cópia local deve ser preservada. Verifique o fluxo exclusivo de backup e seu recibo, sem compartilhar a URL secreta.",
    );
    process.exitCode = 1;
  }
}
