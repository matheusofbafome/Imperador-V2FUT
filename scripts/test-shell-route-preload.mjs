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
let vite;
let browser;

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
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  let noticesImportAttempts = 0;

  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    }),
  );
  await page.route("**/src/pages/notices.tsx", async (route) => {
    noticesImportAttempts += 1;
    if (noticesImportAttempts === 1) {
      await route.fulfill({
        status: 503,
        contentType: "text/javascript",
        body: "throw new Error('Simulated preload import failure');",
      });
      return;
    }
    await route.continue();
  });
  await page.route("**/api/accounts/status", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  await page.route("**/api/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        owner: { id: "preload-test", name: "Teste" },
        csrfToken: "test-token",
        mode: "local",
      }),
    }),
  );
  await page.goto(origin);
  await page.getByTestId("link-nav-projetos").waitFor();
  const projectsLink = page.getByTestId("link-nav-projetos");
  assert.equal(
    await projectsLink.getAttribute("aria-label"),
    "Projetos",
    "navigation links should retain an accessible name",
  );
  await page.getByTestId("button-toggle-sidebar").click();
  assert.ok(
    await projectsLink.evaluate((link) => link.getBoundingClientRect().height >= 40),
    "collapsed navigation targets should remain at least 40px tall",
  );
  assert.equal(
    await projectsLink.getAttribute("aria-label"),
    "Projetos",
    "collapsed navigation links should keep their accessible name",
  );
  await page.getByTestId("button-toggle-sidebar").click();
  await page.evaluate(() => {
    window.__routePreloadUnhandledRejections = [];
    window.addEventListener("unhandledrejection", (event) => {
      window.__routePreloadUnhandledRejections.push(String(event.reason));
    });
  });

  const requestForRoute = (route) =>
    page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === `/src/pages/${route}.tsx`,
      { timeout: 5000 },
    );

  const projectsPreload = requestForRoute("projects");
  await projectsLink.dispatchEvent("pointerdown", {
    pointerType: "touch",
    button: 0,
  });
  await projectsPreload;
  assert.equal(
    new URL(page.url()).pathname,
    "/",
    "pointerdown should preload the destination without activating the link",
  );

  const tasksPreload = requestForRoute("tasks");
  await page.getByTestId("link-nav-tarefas").hover();
  await tasksPreload;
  assert.equal(
    new URL(page.url()).pathname,
    "/",
    "hover should preload the destination without navigating",
  );

  const calendarPreload = requestForRoute("calendar");
  await page.getByTestId("link-nav-calendario").focus();
  await calendarPreload;
  assert.equal(
    new URL(page.url()).pathname,
    "/",
    "focus should preload the destination without navigating",
  );

  await projectsLink.click();
  await page.waitForURL(`${origin}/projetos`);
  assert.equal(
    new URL(page.url()).pathname,
    "/projetos",
    "the menu link should activate after the pointerdown preload",
  );

  const noticesLink = page.getByTestId("link-nav-avisos");
  const failedNoticesPreload = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/src/pages/notices.tsx" &&
      response.status() === 503,
    { timeout: 5000 },
  );
  await noticesLink.dispatchEvent("pointerdown", {
    pointerType: "touch",
    button: 0,
  });
  await failedNoticesPreload;
  assert.equal(
    noticesImportAttempts,
    1,
    "the first notices import should fail during preloading",
  );

  await noticesLink.click();
  await page.waitForURL(`${origin}/avisos`);
  await page.waitForFunction(
    () =>
      Boolean(
        document.querySelector('[data-testid="text-page-title"]') ||
          document.querySelector('[data-testid="status-error-boundary"]'),
      ),
    { timeout: 10_000 },
  );
  const preloadRejections =
    await page.evaluate(() => window.__routePreloadUnhandledRejections);
  assert.deepEqual(
    preloadRejections,
    [],
    "a failed optional preload should not create an unhandled rejection",
  );
  assert.ok(
    noticesImportAttempts >= 1,
    "the navigation click should still attempt to load the route",
  );

  await context.close();
  console.log(
    "Shell route preload verified for pointerdown, hover, focus, and recovery after a failed optional import.",
  );
} finally {
  await browser?.close();
  await vite?.close();
}
