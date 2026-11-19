import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE ||
    "/opt/codex/cua_node/lib/node_modules/playwright",
);
const origin = "http://127.0.0.1:18382";
const code = "7000029990",
  failedCode = "7000029991";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const context = await browser.newContext();
  async function login(who) {
    const response = await context.request.post(origin + "/api/auth/login", {
      headers: { Origin: origin },
      data: {
        email: `fixture-${who}@example.invalid`,
        password: "Fixture-password-2026",
      },
    });
    assert.equal(response.status(), 200);
  }
  async function open() {
    const p = await context.newPage();
    await p.goto(origin);
    return p;
  }
  const ready = (p) =>
    p
      .getByTestId("scan-draft-status")
      .filter({ hasText: "A fila é salva neste navegador" })
      .waitFor();
  const queued = (p) => p.getByText(code, { exact: true }).first().waitFor();
  await login("one");
  let page = await open();
  await ready(page);
  const input = page.getByPlaceholder(
    "Bipe o código do picklist ou caixa aqui...",
  );
  await input.fill(code);
  await input.press("Enter");
  await queued(page);
  await page
    .getByPlaceholder("Observação opcional para todo o lote...")
    .fill("Synthetic durable queue");
  const other = await open();
  await other
    .getByTestId("scan-draft-status")
    .filter({ hasText: "outra aba" })
    .waitFor();
  assert.equal(
    await other
      .getByPlaceholder("Bipe o código do picklist ou caixa aqui...")
      .isDisabled(),
    true,
  );
  await page.close();
  await other.reload();
  page = other;
  await ready(page);
  await queued(page);
  assert.equal(
    await page
      .getByPlaceholder("Observação opcional para todo o lote...")
      .inputValue(),
    "Synthetic durable queue",
  );
  // Restoring one account must not expose its unconfirmed draft to another account.
  await login("two");
  await page.reload();
  await ready(page);
  assert.equal(await page.getByText(code, { exact: true }).count(), 0);
  await login("one");
  await page.reload();
  await ready(page);
  await queued(page);
  await page.route("**/api/caixas_base/" + failedCode, (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Synthetic temporary failure" }),
    }),
  );
  await page
    .getByPlaceholder("Bipe o código do picklist ou caixa aqui...")
    .fill(failedCode);
  await page
    .getByPlaceholder("Bipe o código do picklist ou caixa aqui...")
    .press("Enter");
  await page
    .getByText("Consulta falhou — não confirmado", { exact: true })
    .waitFor();
  await page.close();
  page = await open();
  await ready(page);
  await page
    .getByText("Consulta falhou — não confirmado", { exact: true })
    .waitFor();
  const pending = page.getByText(failedCode, { exact: true }).locator("..");
  await pending.getByRole("button", { name: "Remover", exact: true }).click();
  let attempt;
  await page.route("**/api/lancamentos/batch", async (route) => {
    attempt = route.request().postDataJSON().confirmacaoId;
    const result = await route.fetch();
    assert.equal(result.status(), 201);
    await route.abort("failed"); // Server committed; browser never received the receipt.
  });
  await page.getByRole("button", { name: /Confirmar Lote \(1\)/ }).click();
  await page
    .getByText(/Confirme novamente para recuperar o mesmo lote/)
    .first()
    .waitFor();
  // The queue and its ID must suffice even if the older, separate key is gone.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('cd_pending_confirmation_v2_') && key.endsWith('_batch')) localStorage.removeItem(key);
    }
  });
  await page.close();
  page = await open();
  await ready(page);
  await queued(page);
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/lancamentos/batch") &&
      r.request().method() === "POST",
  );
  await page.getByRole("button", { name: /Confirmar Lote \(1\)/ }).click();
  const reply = await response;
  assert.equal(reply.request().postDataJSON().confirmacaoId, attempt);
  assert.equal((await reply.json()).replayed, true);
  await page.getByText("Nenhum picklist na fila", { exact: true }).waitFor();
  console.log(
    "Chromium queue: close/reopen, restored observations, exclusive tab lock, account isolation, failed lookup recovery and lost-response receipt replay passed.",
  );
} finally {
  await browser.close();
}
