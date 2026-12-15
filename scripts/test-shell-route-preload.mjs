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

  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    }),
  );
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

  const requestForRoute = (route) =>
    page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === `/src/pages/${route}.tsx`,
      { timeout: 5000 },
    );

  const projectsLink = page.getByTestId("link-nav-projetos");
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

  await context.close();
  console.log(
    "Shell route preload verified for pointerdown, hover, and focus; pointerdown precedes link activation.",
  );
} finally {
  await browser?.close();
  await vite?.close();
}
