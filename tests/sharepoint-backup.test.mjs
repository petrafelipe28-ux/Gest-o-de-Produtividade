import { test } from "node:test";
import assert from "node:assert/strict";
import {
  uploadEncryptedBackup,
  validateBackupWebhook,
} from "../scripts/sharepoint-backup.mjs";
import { encryptBackup } from "../scripts/protect-backup.mjs";
const encrypted = encryptBackup(
  Buffer.from('{"synthetic":true}'),
  "synthetic-passphrase-backup-test",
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
  const first = await uploadEncryptedBackup(encrypted, url, send);
  assert.deepEqual(await uploadEncryptedBackup(encrypted, url, send), first);
  assert.equal(
    requests[0].headers["Idempotency-Key"],
    requests[1].headers["Idempotency-Key"],
  );
  await assert.rejects(
    uploadEncryptedBackup(
      encrypted,
      url,
      async () => new Response("", { status: 202 }),
    ),
    /não confirmou/,
  );
  await assert.rejects(
    uploadEncryptedBackup(
      encrypted,
      url,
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
    uploadEncryptedBackup(Buffer.from('{"plaintext":true}'), url, async () => {
      sent = true;
    }),
  );
  assert.equal(sent, false);
});
