import assert from "node:assert/strict";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cockpitDir = path.join(root, "artifacts/imperador-cockpit");
const requireCockpit = createRequire(path.join(cockpitDir, "package.json"));
const { createServer: createViteServer } = requireCockpit("vite");
const { chromium } = requireCockpit("@playwright/test");

async function unusedPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

const trashItem = {
  table: "tasks",
  id: "purge-cancel-test-task",
  title: "Tarefa preservada após cancelar",
  version: 1,
  deletedAt: "2026-12-15T12:00:00.000Z",
};
let previewRequests = 0;
let purgeRequests = 0;
let vite;
let browser;

try {
  const port = await unusedPort();
  const origin = `http://127.0.0.1:${port}`;
  const previousPort = process.env.PORT;
  const previousBasePath = process.env.BASE_PATH;
  process.env.PORT = String(port);
  process.env.BASE_PATH = "/";
  try {
    vite = await createViteServer({
      configFile: path.join(cockpitDir, "vite.config.ts"),
      logLevel: "error",
      server: { host: "127.0.0.1", port, strictPort: true },
    });
    await vite.listen();
  } finally {
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
    if (previousBasePath === undefined) delete process.env.BASE_PATH;
    else process.env.BASE_PATH = previousBasePath;
  }

  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ||
      process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
      "/repl/tools/bin/chromium",
    headless: true,
  });
  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem("imperador.scope", "pessoal");
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

    if (url.pathname === "/api/accounts/status") {
      await route.fulfill({ status: 404, body: "" });
    } else if (url.pathname === "/api/session") {
      await json({
        owner: { id: "purge-cancel-test", name: "Teste" },
        csrfToken: "purge-cancel-test-token",
        mode: "local",
      });
    } else if (
      url.pathname === "/api/v1/portability/trash" &&
      request.method() === "GET"
    ) {
      await json({
        scope: "pessoal",
        items: [trashItem],
        offset: 0,
        nextOffset: null,
        total: 1,
      });
    } else if (
      url.pathname === "/api/v1/portability/purge-all/preview" &&
      request.method() === "POST"
    ) {
      previewRequests += 1;
      const body = request.postDataJSON();
      assert.deepEqual(body.items, [{ table: trashItem.table, id: trashItem.id }]);
      await json({
        scope: "pessoal",
        previewToken: `preview-${previewRequests}`,
        items: [
          {
            table: "task_activity",
            id: `dependent-${previewRequests}`,
            title: `Dependência atual ${previewRequests}`,
          },
        ],
      });
    } else if (
      url.pathname === "/api/v1/portability/purge-all" &&
      request.method() === "POST"
    ) {
      purgeRequests += 1;
      await json({ ok: true });
    } else if (url.pathname === "/api/agents/governance") {
      await json({
        profiles: [],
        credentials: [],
        channels: [],
        projectAccess: [],
        history: [],
        operations: [],
        failures: [],
      });
    } else if (url.pathname === "/api/v1/automations") {
      await json({ rules: [], history: [], failures: [] });
    } else {
      await json({});
    }
  });

  await page.goto(`${origin}/configuracoes`);
  await page
    .getByRole("button", { name: /Administração, agentes, dados e conexões/ })
    .click();
  const portabilityPanel = page.getByTestId("panel-portability");
  const trashCheckbox = page.getByTestId(`checkbox-trash-${trashItem.id}`);
  await portabilityPanel.waitFor();
  await trashCheckbox.waitFor();
  await trashCheckbox.click();

  const assertSelectedTrashRecordRemains = async () => {
    await portabilityPanel.getByText(trashItem.title, { exact: true }).waitFor();
    assert.equal(
      await trashCheckbox.getAttribute("data-state"),
      "checked",
      "The selected Trash record must remain selected.",
    );
    await portabilityPanel.getByText(/1 selecionado\(s\)/).waitFor();
  };

  const openFreshPreview = async (number) => {
    const requestPromise = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname ===
          "/api/v1/portability/purge-all/preview" &&
        request.method() === "POST",
    );
    await page.getByTestId("button-purge-selected-trash").click();
    const previewRequest = await requestPromise;
    const dialog = page.getByTestId("dialog-confirm-purge-selected");
    await dialog.getByText(`Dependência atual ${number}`, { exact: true }).waitFor();
    assert.equal(previewRequests, number, "Reopening must request a fresh preview.");
    assert.deepEqual(previewRequest.postDataJSON().items, [
      { table: trashItem.table, id: trashItem.id },
    ]);
    return dialog;
  };

  let dialog = await openFreshPreview(1);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await assertSelectedTrashRecordRemains();
  assert.equal(purgeRequests, 0, "Closing the preview must not purge any records.");

  dialog = await openFreshPreview(2);
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await assertSelectedTrashRecordRemains();
  assert.equal(purgeRequests, 0, "Canceling the preview must not send a purge request.");

  dialog = await openFreshPreview(3);
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await assertSelectedTrashRecordRemains();
  assert.equal(previewRequests, 3, "Each reopening must recalculate the dependency preview.");
  assert.equal(purgeRequests, 0, "No canceled preview may send a purge request.");
  assert.deepEqual(pageErrors, [], "The browser should not report uncaught page errors.");

  console.log(
    "Canceling or closing the purge preview preserves the selected Trash record; every reopening fetches a fresh dependency preview.",
  );
  await context.close();
} finally {
  await browser?.close();
  await vite?.close();
}
