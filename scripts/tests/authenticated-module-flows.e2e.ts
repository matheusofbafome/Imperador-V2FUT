import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { AddressInfo } from "node:net";
import { createMultiUserManager } from "../../artifacts/api-server/src/v1/multi-user";
import { createRequestHandler } from "../../artifacts/api-server/src/v1/app";
import { createStore } from "../../artifacts/api-server/src/v1/store";

const root = process.env.IMPERADOR_E2E_ROOT;
if (!root) throw new Error("Run this test with scripts/test-authenticated-module-flows.mjs.");

const requireCockpit = createRequire(
  path.join(root, "artifacts/imperador-cockpit/package.json"),
);
const { chromium } = requireCockpit("@playwright/test");
const viteModule = await import(
  pathToFileURL(requireCockpit.resolve("vite")).href
);
const tempDir = await mkdtemp(path.join(tmpdir(), "imperador-authenticated-e2e-"));
const store = await createStore({
  database: { kind: "pglite", dataDir: tempDir },
  atenaProvider: {
    configured: () => false,
    async complete() {
      throw new Error("External AI is disabled in this disposable test.");
    },
  },
});
const multiUser = await createMultiUserManager({
  primaryStore: store,
  baseDatabase: { kind: "pglite", dataDir: tempDir },
});
const server = createServer();
let frontend:
  | {
      middlewares: (req: unknown, res: unknown, next?: () => void) => void;
      close(): Promise<void>;
    }
  | undefined;
let handler: ReturnType<typeof createRequestHandler> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

function check(condition: unknown, message: string): asserts condition {
  assert.ok(condition, message);
}

async function checkNoOverflow(page: any, label: string) {
  const sizes = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(
    sizes.document <= sizes.viewport + 1 && sizes.body <= sizes.viewport + 1,
    `${label} overflowed horizontally: ${JSON.stringify(sizes)}`,
  );
}

async function choose(page: any, testId: string, option: string | RegExp) {
  await page.getByTestId(testId).click();
  await page.getByRole("option", { name: option }).click();
}

async function waitForDialogClose(page: any, label: string) {
  const dialog = page.getByRole("dialog");
  try {
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
  } catch (error) {
    console.error(`${label} dialog remained open:\n${await dialog.innerText()}`);
    throw error;
  }
}

async function openTestPage(page: any, route: string, heading: string) {
  await page.goto(`${baseUrl}${route}`);
  await page.getByRole("heading", { name: heading, exact: true }).waitFor();
}

let baseUrl = "";
const pageErrors: string[] = [];

try {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const port = (server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
  handler = createRequestHandler(
    { store, multiUser, webOrigin: baseUrl },
    { localPort: () => port },
  );
  server.on("request", (req, res) => {
    if (req.url?.startsWith("/api/")) handler?.(req, res);
    else if (frontend) frontend.middlewares(req, res);
    else {
      res.writeHead(503);
      res.end("Preparing isolated test app.");
    }
  });

  const cockpit = path.join(root, "artifacts/imperador-cockpit");
  const oldPort = process.env.PORT;
  const oldBasePath = process.env.BASE_PATH;
  const oldReplId = process.env.REPL_ID;
  process.env.PORT = String(port);
  process.env.BASE_PATH = "/";
  delete process.env.REPL_ID;
  try {
    frontend = await viteModule.createServer({
      root: cockpit,
      configFile: path.join(cockpit, "vite.config.ts"),
      envDir: false,
      server: {
        middlewareMode: true,
        host: "127.0.0.1",
        allowedHosts: ["127.0.0.1", "localhost"],
        hmr: { server },
        fs: { allow: [root] },
      },
    });
  } finally {
    if (oldPort === undefined) delete process.env.PORT;
    else process.env.PORT = oldPort;
    if (oldBasePath === undefined) delete process.env.BASE_PATH;
    else process.env.BASE_PATH = oldBasePath;
    if (oldReplId === undefined) delete process.env.REPL_ID;
    else process.env.REPL_ID = oldReplId;
  }

  browser = await chromium.launch({ headless: true });
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  desktop.on("pageerror", (error: Error) => pageErrors.push(error.message));
  await desktop.addInitScript(() => localStorage.setItem("imperador.scope", "pessoal"));
  await desktop.goto(baseUrl);
  await desktop.getByTestId("input-register-name").fill("Conta E2E descartável");
  await desktop.getByTestId("input-register-email").fill(
    `e2e-${randomUUID()}@imperador.local`,
  );
  await desktop.getByTestId("input-register-password").fill("senha-temporaria-e2e");
  await desktop.getByTestId("button-register-submit").click();
  await desktop.getByTestId("link-nav-inicio").waitFor();

  // Estudos: matéria, cronograma e bloco planejado.
  await openTestPage(desktop, "/estudos", "Estudos");
  await checkNoOverflow(desktop, "Estudos desktop");
  await desktop.getByTestId("button-new-subject").click();
  await desktop.getByTestId("input-subject-name").fill("Matéria E2E");
  await desktop.getByTestId("button-submit-subject").click();
  await desktop.getByTestId("button-new-curriculum").click();
  const curriculumDialog = desktop.getByRole("dialog");
  await curriculumDialog.getByLabel(/Título do cronograma/).fill("Cronograma E2E");
  await curriculumDialog
    .getByLabel(/Aulas e assuntos/)
    .fill("Atividade E2E\nAtividade futura E2E");
  await desktop.getByTestId("button-submit-curriculum").click();
  const activityRow = desktop
    .locator('[data-testid^="row-activity-"]')
    .filter({ hasText: "Atividade E2E" })
    .first();
  await activityRow.waitFor();
  const activityTestId = await activityRow.getAttribute("data-testid");
  check(activityTestId, "The activity row has no stable test identifier.");
  const activityId = activityTestId.replace("row-activity-", "");
  await activityRow.getByRole("button", { name: "Agendar + Tarefa" }).click();
  await desktop.getByTestId("button-submit-lesson").click();
  await desktop.getByTestId(`button-replan-activity-${activityId}`).click();
  await desktop.getByTestId("input-replan-minutes").fill("60");
  await desktop.getByTestId("button-preview-study-replan").click();
  await desktop.getByTestId("study-replan-preview").waitFor();
  await desktop.getByTestId("button-confirm-study-replan").click();

  // Registra resultado parcial e conclui uma revisão FSRS.
  await activityRow.getByRole("button", { name: "Parcial" }).click();
  const activityResult = desktop.getByRole("dialog");
  const resultFields = activityResult.locator("textarea");
  await resultFields.nth(0).fill("Conceitos estudados");
  await resultFields.nth(1).fill("Exercícios pendentes");
  await desktop.getByTestId("button-confirm-study-result").click();
  await activityRow.getByRole("button", { name: "Criar revisão" }).click();
  const reviewDialog = desktop.getByRole("dialog");
  await reviewDialog.getByLabel("Título").fill("Revisão E2E");
  await reviewDialog.getByLabel("Pergunta").fill("Pergunta de teste?");
  await reviewDialog.getByLabel("Resposta").fill("Resposta de teste.");
  await reviewDialog.getByRole("button", { name: "Criar cartão" }).click();
  await desktop.getByTestId("tab-reviews").click();
  const reviewRow = desktop
    .locator('[data-testid^="row-review-"]')
    .filter({ hasText: "Revisão E2E" });
  await reviewRow.getByRole("button", { name: "Revisar agora" }).click();
  await desktop.getByRole("button", { name: "Conferir resposta" }).click();
  await desktop.getByRole("button", { name: "Bom" }).click();
  await desktop.getByRole("heading", { name: "Estudos", exact: true }).waitFor();

  await openTestPage(desktop, "/atividade", "Atividade");
  await desktop.getByRole("button", { name: "Revisão e metas" }).click();
  await desktop.getByRole("heading", { name: "Revisão semanal e metas" }).waitFor();
  await checkNoOverflow(desktop, "Revisão semanal desktop");

  // Financeiro: conta, categoria, obrigação, baixa, orçamento, recorrência e prévia.
  await openTestPage(desktop, "/financeiro", "Financeiro");
  await checkNoOverflow(desktop, "Financeiro desktop");
  await desktop.getByTestId("button-new-account").click();
  await desktop.getByTestId("input-finance-name").fill("Conta E2E");
  await desktop.getByTestId("input-account-institution").fill("Banco E2E");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Account");
  await desktop.getByTestId("button-new-category").click();
  await desktop.getByTestId("input-finance-name").fill("Despesas E2E");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Category");
  await desktop.getByTestId("button-new-obligation").click();
  await desktop.getByTestId("input-obligation-description").fill("Obrigação E2E");
  await desktop.getByTestId("input-obligation-amount").fill("125,50");
  await choose(desktop, "select-obligation-category", "Despesas E2E");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Obligation");
  const obligationRow = desktop
    .locator('[data-testid^="row-obligation-"]')
    .filter({ hasText: "Obrigação E2E" });
  await obligationRow.waitFor();
  const obligationTestId = await obligationRow.getAttribute("data-testid");
  check(obligationTestId, "The obligation row has no stable test identifier.");
  const obligationId = obligationTestId.replace("row-obligation-", "");
  await desktop.getByTestId(`button-settle-${obligationId}`).click();
  await choose(desktop, "select-settle-account", "Conta E2E");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Settlement");
  await obligationRow.getByText("Quitada").waitFor();
  const budget = desktop.locator('[data-testid^="budget-"]').filter({
    hasText: "Despesas E2E",
  });
  await budget.getByRole("button", { name: "Definir limite" }).click();
  const budgetDialog = desktop.getByRole("dialog");
  await budgetDialog.getByLabel(/Valor planejado/).fill("500,00");
  await budgetDialog.getByRole("button", { name: "Salvar orçamento" }).click();
  await budget.getByText("500,00").waitFor();
  await desktop.getByTestId("tab-finance-cashflow").click();
  await desktop.locator("svg.recharts-surface").first().waitFor();

  await desktop.getByTestId("tab-finance-series").click();
  await desktop.getByRole("button", { name: "Nova recorrência / parcelamento" }).click();
  const seriesDialog = desktop.getByRole("dialog");
  await seriesDialog.getByLabel("Descrição").fill("Recorrência E2E");
  await seriesDialog.locator("input").nth(1).fill("25,00");
  await seriesDialog.locator("input[type=number]").fill("2");
  const seriesSelects = seriesDialog.locator('button[aria-haspopup="listbox"]');
  await seriesSelects.nth(3).click();
  await desktop.getByRole("option", { name: "Despesas E2E" }).click();
  await seriesDialog.getByRole("button", { name: "Conferir parcelas" }).click();
  await seriesDialog.getByRole("button", { name: "Confirmar série" }).click();
  await desktop.getByText("Recorrência E2E", { exact: true }).waitFor();

  await desktop.getByTestId("tab-finance-imports").click();
  await choose(desktop, "select-import-account", "Conta E2E");
  await desktop.getByLabel("Nome do arquivo").fill("extrato-e2e.csv");
  await desktop.getByTestId("input-finance-import-text").fill(
    "data;descricao;valor\n14/12/2026;Movimento E2E;-12,34",
  );
  await desktop.getByTestId("button-preview-finance-import").click();
  await desktop.getByTestId("finance-import-preview").waitFor();
  await checkNoOverflow(desktop, "Prévia de importação desktop");

  // Foco: todos os modos, início/pausa/retomada/encerramento e gráfico semanal.
  await openTestPage(desktop, "/foco", "Foco e Lazer");
  await checkNoOverflow(desktop, "Foco desktop");
  await desktop.getByTestId("button-activity-study").click();
  await choose(desktop, "select-focus-subject", "Matéria E2E");
  await choose(desktop, "select-focus-study-topic", /Atividade E2E/);
  await desktop.getByTestId("button-start-study").click();
  await desktop.waitForTimeout(1100);
  await desktop.getByTestId("button-study-pause-resume").click();
  await desktop.getByTestId("button-study-pause-resume").click();
  await desktop.waitForTimeout(1100);
  await desktop.getByTestId("button-study-finish").click();
  await desktop.getByTestId("button-save-study-result").click();
  await waitForDialogClose(desktop, "Study timer result");
  try {
    await desktop.getByTestId("button-activity-task").waitFor({ timeout: 5000 });
  } catch (error) {
    console.error(`Focus screen after study timer:\n${(await desktop.locator("body").innerText()).slice(0, 2500)}`);
    throw error;
  }
  await desktop.getByTestId("button-activity-task").click();
  await choose(desktop, "select-focus-task", /Atividade E2E/);
  await desktop.getByTestId("button-start-execution").click();
  await desktop.waitForTimeout(1100);
  await desktop.getByTestId("button-to-interruption").click();
  await desktop.getByTestId("button-to-focus").click();
  await desktop.waitForTimeout(1100);
  await desktop.getByTestId("button-finish-focus").click();
  await desktop.getByTestId("button-activity-free").waitFor();
  for (const mode of ["free", "leisure"] as const) {
    try {
      await desktop.getByTestId(`button-activity-${mode}`).click({ timeout: 5000 });
    } catch (error) {
      console.error(`Focus mode "${mode}" unavailable:\n${(await desktop.locator("body").innerText()).slice(0, 2500)}`);
      throw error;
    }
    await desktop.getByTestId("button-start-execution").click();
    await desktop.waitForTimeout(1100);
    await desktop.getByTestId("button-to-interruption").click();
    await desktop.getByTestId("button-to-focus").click();
    await desktop.waitForTimeout(1100);
    await desktop.getByTestId("button-finish-focus").click();
    if (mode === "free")
      await desktop.getByTestId("button-activity-leisure").waitFor();
  }
  await desktop.getByTestId("button-activity-free").waitFor();
  await desktop.getByTestId("stat-focus-week").waitFor();
  await desktop.locator("svg.recharts-surface").first().waitFor();

  // iPad landscape touch viewport: validate module layout and live timer controls.
  const ipadContext = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  await ipadContext.addCookies(await desktop.context().cookies(baseUrl));
  const ipad = await ipadContext.newPage();
  ipad.on("pageerror", (error: Error) => pageErrors.push(error.message));
  await ipad.addInitScript(() => localStorage.setItem("imperador.scope", "pessoal"));
  for (const [route, heading] of [
    ["/estudos", "Estudos"],
    ["/financeiro", "Financeiro"],
    ["/foco", "Foco e Lazer"],
    ["/atividade", "Atividade"],
  ] as const) {
    await openTestPage(ipad, route, heading);
    await checkNoOverflow(ipad, `${heading} iPad`);
  }
  await openTestPage(ipad, "/foco", "Foco e Lazer");
  try {
    await ipad.getByTestId("button-activity-free").click({ timeout: 5000 });
  } catch (error) {
    console.error(`iPad Focus initial state:\n${(await ipad.locator("body").innerText()).slice(0, 2500)}`);
    throw error;
  }
  await ipad.getByTestId("button-start-execution").click();
  await ipad.waitForTimeout(1100);
  try {
    await ipad.getByTestId("button-to-interruption").click({ timeout: 5000 });
  } catch (error) {
    console.error(`iPad Focus timer after start:\n${(await ipad.locator("body").innerText()).slice(0, 2500)}`);
    throw error;
  }
  await ipad.getByTestId("button-to-focus").click();
  await ipad.waitForTimeout(1100);
  await ipad.getByTestId("button-finish-focus").click();
  await ipad.getByTestId("button-activity-free").waitFor();
  await ipad.getByTestId("stat-focus-week").waitFor();
  await ipad.locator("svg.recharts-surface").first().waitFor();
  await checkNoOverflow(ipad, "Foco iPad após cronômetro e gráfico");

  assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
  console.log(
    "Authenticated desktop and iPad flows passed for Studies, weekly review, Finance, and Focus.",
  );
} finally {
  await browser?.close().catch(() => undefined);
  await frontend?.close().catch(() => undefined);
  if (server.listening)
    await new Promise<void>((resolve) => server.close(() => resolve()));
  handler?.dispose();
  await multiUser.close();
  await store.close();
  await rm(tempDir, { recursive: true, force: true });
}
