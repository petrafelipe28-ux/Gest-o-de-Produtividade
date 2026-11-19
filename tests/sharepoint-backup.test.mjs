import { test } from "node:test";
import assert from "node:assert/strict";
import {
  uploadEncryptedBackup,
  validateBackupWebhook,
} from "../scripts/sharepoint-backup.mjs";
import { encryptBackup } from "../scripts/protect-backup.mjs";
const passphrase = "synthetic-passphrase-backup-test";
const encrypted = encryptBackup(
  Buffer.from('{"synthetic":true}'),
  passphrase,
);
const url = "https://test.logic.azure.com/synthetic-test-only";
test("encrypted backup gets a stable filename on retry; redirects and unconfirmed receipts fail closed", async () => {
  const requests = [];
  const send = async (_url, options) => {
    requests.push(options);
    const body = JSON.parse(options.body);
    assert.ok(!options.body.includes('"synthetic":true'));
    assert.equal(options.redirect, "error");
    assert.deepEqual(Buffer.from(body.contentBase64, "base64"), encrypted);
    return new Response(
      JSON.stringify({
        stored: true,
        filename: body.filename,
        bytes: body.bytes,
        sha256: body.sha256,
      }),
      { status: 201 },
    );
  };
  const first = await uploadEncryptedBackup(encrypted, url, passphrase, send);
  assert.deepEqual(await uploadEncryptedBackup(encrypted, url, passphrase, send), first);
  assert.equal(
    requests[0].headers["Idempotency-Key"],
    requests[1].headers["Idempotency-Key"],
  );
  await assert.rejects(
    uploadEncryptedBackup(
      encrypted,
      url,
      passphrase,
      async () => new Response("", { status: 202 }),
    ),
    /não confirmou/,
  );
  await assert.rejects(
    uploadEncryptedBackup(
      encrypted,
      url,
      passphrase,
      async () => new Response("{}", { status: 200 }),
    ),
    /Recibo/,
  );
});
test("webhook destination excludes HTTP, credentials, arbitrary hosts and plaintext files", async () => {
  for (const target of [
    "http://test.logic.azure.com",
    "https://test.logic.azure.com.attacker.invalid",
    "https://user:pass@test.logic.azure.com",
    "https://127.0.0.1",
  ])
    assert.equal(validateBackupWebhook(target), false);
  let sent = false;
  await assert.rejects(
    uploadEncryptedBackup(Buffer.from('{"plaintext":true}'), url, passphrase, async () => {
      sent = true;
    }),
  );
  assert.equal(sent, false);
});
test('truncated and corrupted encrypted backups are rejected before any upload', async () => {
  const corrupted = Buffer.from(encrypted);
  corrupted[corrupted.length - 1] ^= 1;
  let calls = 0;
  const send = async () => { calls++; };
  for (const invalid of [encrypted.subarray(0, -1), corrupted]) {
    await assert.rejects(uploadEncryptedBackup(invalid, url, passphrase, send), /integridade/);
  }
  assert.equal(calls, 0);
});
