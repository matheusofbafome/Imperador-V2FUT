import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { createMultiUserManager } from "../../artifacts/api-server/src/v1/multi-user";
import { createRequestHandler } from "../../artifacts/api-server/src/v1/app";
import { createStore } from "../../artifacts/api-server/src/v1/store";

const root = process.env.IMPERADOR_E2E_ROOT;
if (!root)
  throw new Error("Run this test with scripts/test-chart-chunk-loading.mjs.");

const requireCockpit = createRequire(
  path.join(root, "artifacts/imperador-cockpit/package.json"),
);
const { chromium } = requireCockpit("@playwright/test");
const publicDir = path.join(root, "artifacts/imperador-cockpit/dist/public");
const tempDir = await mkdtemp(path.join(tmpdir(), "imperador-chart-e2e-"));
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
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let handler: ReturnType<typeof createRequestHandler> | undefined;
let baseUrl = "";

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function isChartChunkUrl(url: string): boolean {
  return /\/assets\/chart-[^/]+\.js$/.test(url);
}

function recordJavaScriptRequests(page: any): string[] {
  const requests: string[] = [];
  page.on("request", (request: any) => {
    const pathname = new URL(request.url()).pathname;
    if (/\.js$/.test(pathname)) requests.push(pathname);
  });
  return requests;
}

function chartChunks(requests: string[]): string[] {
  return requests.filter(isChartChunkUrl);
}

async function serveStatic(pathname: string, response: any) {
  const decoded = decodeURIComponent(pathname);
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const candidate = path.resolve(publicDir, relative);
  if (!candidate.startsWith(`${path.resolve(publicDir)}${path.sep}`)) {
    response.writeHead(403).end("Forbidden");
    return;
  }

  let filePath = candidate;
  try {
    if (!(await stat(filePath)).isFile()) throw new Error("Not a file");
  } catch {
    if (path.extname(decoded)) {
      response.writeHead(404).end("Not found");
      return;
    }
    filePath = path.join(publicDir, "index.html");
  }

  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      "content-type":
        contentTypes[path.extname(filePath)] ?? "application/octet-stream",
      "cache-control": filePath.endsWith(".html")
        ? "no-cache"
        : "public, max-age=31536000, immutable",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
}

async function registerAccount(page: any) {
  await page.goto(baseUrl);
  await page.getByTestId("input-register-name").fill("Conta E2E descartável");
  await page
    .getByTestId("input-register-email")
    .fill(`chart-e2e-${randomUUID()}@imperador.local`);
  await page
    .getByTestId("input-register-password")
    .fill("senha-temporaria-e2e");
  await page.getByTestId("button-register-submit").click();
  await page.getByTestId("link-nav-inicio").waitFor();
}

async function verifySvg(page: any, selector: string, label: string) {
  const svg = page.locator(selector);
  await svg.waitFor({ state: "visible" });
  assert.equal(
    await svg.evaluate((element: SVGSVGElement) => element.namespaceURI),
    "http://www.w3.org/2000/svg",
    `${label} did not render an SVG chart.`,
  );
}

async function verifyKeyboardChart(
  page: any,
  selector: string,
  label: string,
  expectedTooltipText: RegExp,
) {
  const chart = page.locator(selector);
  assert.equal(
    await chart.getAttribute("tabindex"),
    "0",
    `${label} chart is not reachable by keyboard.`,
  );
  assert.equal(
    await chart.getAttribute("role"),
    "application",
    `${label} chart does not expose keyboard chart navigation.`,
  );
  assert.ok(
    await chart.locator("title").textContent(),
    `${label} chart has no accessible title.`,
  );
  assert.ok(
    await chart.locator("desc").textContent(),
    `${label} chart has no keyboard instructions.`,
  );
  await chart.evaluate((element: SVGSVGElement) =>
    element.focus({ focusVisible: true }),
  );
  const outline = await chart.evaluate((element: SVGSVGElement) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  assert.notEqual(
    outline.style,
    "none",
    `${label} chart has no visible keyboard focus indicator.`,
  );
  assert.ok(outline.width > 0, `${label} focus indicator has no width.`);

  const tooltip = page.locator('[role="status"][aria-live="assertive"]');
  await tooltip.waitFor({ state: "visible" });
  const firstValue = (await tooltip.textContent()) ?? "";
  await chart.press("ArrowRight");
  await tooltip.waitFor({ state: "visible" });
  const nextValue = (await tooltip.textContent()) ?? "";
  assert.notEqual(
    nextValue,
    firstValue,
    `${label} ArrowRight did not advance to the next plotted value.`,
  );
  assert.match(
    nextValue,
    expectedTooltipText,
    `${label} keyboard navigation did not expose its tooltip values.`,
  );
}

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
  server.on("request", (request, response) => {
    if (request.url?.startsWith("/api/")) handler?.(request, response);
    else
      void serveStatic(new URL(request.url ?? "/", baseUrl).pathname, response);
  });

  browser = await chromium.launch({
    headless: true,
    ...(process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
  });
  const chartPage = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  chartPage.setDefaultTimeout(10_000);
  await chartPage.addInitScript(() =>
    localStorage.setItem("imperador.scope", "pessoal"),
  );
  const initialJavaScriptRequests = recordJavaScriptRequests(chartPage);
  await registerAccount(chartPage);
  await chartPage.getByTestId("button-open-planning").waitFor();
  const homeChartChunks = chartChunks(initialJavaScriptRequests);
  assert.deepEqual(
    homeChartChunks,
    [],
    `Início downloaded the Recharts chunk: ${homeChartChunks.join(", ")}`,
  );

  await chartPage.getByTestId("button-scope-geral").click();
  await chartPage
    .getByRole("heading", { name: "Modo Geral", exact: true })
    .waitFor();
  const generalChartChunks = chartChunks(initialJavaScriptRequests);
  assert.deepEqual(
    generalChartChunks,
    [],
    `Geral downloaded the Recharts chunk: ${generalChartChunks.join(", ")}`,
  );

  await chartPage.goto(`${baseUrl}/foco`);
  await chartPage
    .getByRole("heading", { name: "Foco e Lazer", exact: true })
    .waitFor();
  const emptyFocusState = chartPage.getByText(
    "Sem sessões de foco no período",
    { exact: true },
  );
  await emptyFocusState.waitFor({ state: "visible" });
  await chartPage.getByTestId("button-manual-record").click();
  await chartPage.getByTestId("input-record-minutes").fill("25");
  const focusChartRequest = chartPage.waitForRequest(
    (request: any) => isChartChunkUrl(new URL(request.url()).pathname),
    { timeout: 15_000 },
  );
  await chartPage.getByTestId("button-submit-record").click();
  await chartPage.getByRole("dialog").waitFor({ state: "hidden" });
  await emptyFocusState.waitFor({ state: "hidden" });
  const focusChunk = await focusChartRequest;
  await verifySvg(chartPage, "svg.recharts-surface", "Foco");
  await verifyKeyboardChart(
    chartPage,
    "svg.recharts-surface",
    "Foco",
    /Foco \(min\)/,
  );
  assert.ok(
    isChartChunkUrl(new URL(focusChunk.url()).pathname),
    "Foco did not request the chart chunk.",
  );
  assert.ok(
    initialJavaScriptRequests.some((url) =>
      /\/assets\/focus-daily-chart-[^/]+\.js$/.test(url),
    ),
    "Foco did not request its lazy chart module.",
  );

  const financeContext = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  await financeContext.addCookies(await chartPage.context().cookies(baseUrl));
  await financeContext.addInitScript(() =>
    localStorage.setItem("imperador.scope", "pessoal"),
  );
  const financePage = await financeContext.newPage();
  financePage.setDefaultTimeout(10_000);
  const financeJavaScriptRequests = recordJavaScriptRequests(financePage);
  await financePage.goto(`${baseUrl}/financeiro`);
  await financePage
    .getByRole("heading", { name: "Financeiro", exact: true })
    .waitFor();
  await financePage.getByTestId("button-new-account").click();
  await financePage.getByTestId("input-finance-name").fill("Conta de gráfico");
  await financePage.getByTestId("input-account-institution").fill("Banco E2E");
  await financePage.getByTestId("button-submit-finance").click();
  await financePage.getByRole("dialog").waitFor({ state: "hidden" });

  const cashflowChunkRequest = financePage.waitForRequest(
    (request: any) => isChartChunkUrl(new URL(request.url()).pathname),
    { timeout: 15_000 },
  );
  await financePage.getByTestId("tab-finance-cashflow").click();
  await financePage
    .getByTestId("finance-cashflow-chart")
    .locator("svg.recharts-surface")
    .waitFor({ state: "visible" });
  const financeChunk = await cashflowChunkRequest;
  await verifySvg(
    financePage,
    '[data-testid="finance-cashflow-chart"] svg.recharts-surface',
    "Financeiro",
  );
  const financeChart = financePage.locator(
    '[data-testid="finance-cashflow-chart"] svg.recharts-surface',
  );
  assert.equal(await financeChart.getAttribute("tabindex"), "0");
  assert.equal(await financeChart.getAttribute("role"), "application");
  assert.ok(await financeChart.locator("title").textContent());
  assert.ok(await financeChart.locator("desc").textContent());
  assert.ok(
    isChartChunkUrl(new URL(financeChunk.url()).pathname),
    "Financeiro did not request the chart chunk.",
  );
  assert.ok(
    financeJavaScriptRequests.some((url) =>
      /\/assets\/finance-cashflow-chart-[^/]+\.js$/.test(url),
    ),
    "Financeiro did not request its lazy chart module.",
  );
  assert.ok(
    chartChunks(financeJavaScriptRequests).length > 0,
    "Financeiro's chart chunk request was not recorded.",
  );

  await financePage.getByTestId("select-finance-currency").click();
  await financePage.getByRole("option", { name: "USD", exact: true }).click();
  const balanceStat = financePage.getByTestId("stat-balance");
  await balanceStat.getByText("Sem contas", { exact: true }).waitFor();
  assert.doesNotMatch(
    await balanceStat.innerText(),
    /(?:0[,.]00)/,
    "Financeiro displayed a zero balance instead of the no-accounts state.",
  );

  await financePage.goto(`${baseUrl}/projetos`);
  await financePage
    .getByRole("heading", { name: "Projetos", exact: true })
    .waitFor();
  await financePage.getByTestId("button-new-project").click();
  const projectName = `Projeto sem tarefas ${randomUUID()}`;
  await financePage.getByTestId("input-project-name").fill(projectName);
  await financePage.getByTestId("input-project-outcome").fill("Verificar estado vazio");
  await financePage.getByTestId("button-submit-project").click();
  const projectDrawer = financePage.getByTestId("drawer-project");
  await projectDrawer.waitFor();
  await financePage.getByTestId("text-project-name").getByText(projectName, { exact: true }).waitFor();
  const projectId = new URL(financePage.url()).searchParams.get("id");
  assert.ok(projectId, "Creating a project should open the new project.");

  const projectCard = financePage.getByTestId(`card-project-${projectId}`);
  await projectCard.getByText("Sem tarefas definidas", { exact: true }).waitFor();
  assert.doesNotMatch(
    await projectCard.innerText(),
    /%/,
    "A project without eligible tasks displayed a progress percentage.",
  );
  assert.equal(
    await projectCard.locator('[style*="width"]').count(),
    0,
    "A project without eligible tasks rendered a progress bar.",
  );
  const projectProgress = projectDrawer.getByTestId("text-project-progress");
  await projectProgress.getByText("Sem tarefas definidas", { exact: true }).waitFor();
  const progressSection = projectProgress.locator("..");
  assert.doesNotMatch(
    await progressSection.innerText(),
    /%/,
    "The project details displayed a progress percentage without eligible tasks.",
  );
  assert.equal(
    await progressSection.locator('[style*="width"]').count(),
    0,
    "The project details rendered a progress bar without eligible tasks.",
  );
  await financeContext.close();

  console.log(
    "Production browser checks passed: chart chunks remain deferred until needed; Financeiro shows Sem contas for USD; a project without eligible tasks shows Sem tarefas definidas without a percentage or progress bar.",
  );
} finally {
  await browser?.close().catch(() => undefined);
  if (server.listening)
    await new Promise<void>((resolve) => server.close(() => resolve()));
  handler?.dispose();
  await multiUser.close();
  await store.close();
  await rm(tempDir, { recursive: true, force: true });
}
