// Serve and exercise the archived V1.1 build without building the current app.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const archivePath = path.join(
  root,
  "docs/archives/imperador-v1.1-web-dist.tar.gz",
);
const cockpitRequire = createRequire(
  path.join(root, "artifacts/imperador-cockpit/package.json"),
);
const { chromium } = cockpitRequire("@playwright/test");
const chromiumPath =
  process.env.CHROMIUM_PATH ||
  process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
  "/repl/tools/bin/chromium";
const tempDir = await mkdtemp(path.join(tmpdir(), "imperador-v1.1-browser-"));
const server = createServer();
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const mainRoutes = [
  "/",
  "/projetos",
  "/tarefas",
  "/estudos",
  "/foco",
  "/financeiro",
  "/calendario",
  "/avisos",
  "/buscar",
  "/configuracoes",
  "/geral",
];
let browser;
let page;
let publicDir;
let origin;
const failures = [];
const runtimeErrors = [];

function runTar(args) {
  const result = spawnSync("tar", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `tar exited with ${result.status}`);
  }
}

async function findPublicDirectory(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  if (
    entries.some((entry) => entry.isFile() && entry.name === "index.html") &&
    directory.endsWith(`${path.sep}dist`)
  ) {
    return directory;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = await findPublicDirectory(path.join(directory, entry.name));
      if (found) return found;
    }
  }
  return undefined;
}

async function serveFile(request, response) {
  let decoded;
  try {
    decoded = decodeURIComponent(new URL(request.url, origin).pathname);
  } catch {
    response.writeHead(400).end("Invalid URL");
    return;
  }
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
      "cache-control": filePath.endsWith("index.html")
        ? "no-cache"
        : "public, max-age=31536000, immutable",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
}

try {
  const integrity = spawnSync(
    process.execPath,
    [path.join(root, "scripts/check-v1.1-archive-integrity.mjs")],
    { cwd: root, encoding: "utf8", stdio: "inherit" },
  );
  if (integrity.error) throw integrity.error;
  if (integrity.status !== 0) {
    throw new Error("V1.1 archive integrity check failed.");
  }

  runTar([
    "-xzf",
    archivePath,
    "-C",
    tempDir,
    "--no-same-owner",
    "--no-same-permissions",
  ]);
  publicDir = await findPublicDirectory(tempDir);
  assert(publicDir, "archive does not contain a dist/index.html");

  server.on("request", (request, response) => {
    void serveFile(request, response);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  origin = `http://127.0.0.1:${address.port}`;

  browser = await chromium.launch({
    executablePath: chromiumPath,
    headless: true,
  });
  const context = await browser.newContext();
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      const location = message.location().url;
      if (!location || location.startsWith(origin)) {
        runtimeErrors.push(message.text());
      }
    }
  });
  page.on("requestfailed", (request) => {
    if (request.url().startsWith(origin)) {
      failures.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`);
    }
  });
  page.on("response", (response) => {
    if (
      response.url().startsWith(origin) &&
      response.status() >= 400
    ) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) =>
    route.fulfill({ status: 204, body: "" }),
  );

  await page.goto(origin, { waitUntil: "networkidle" });
  await page.locator("#root").waitFor();
  assert(
    (await page.locator("#root").innerText()).trim().length > 0,
    "archived home page rendered no visible content",
  );
  const visited = ["/"];

  for (const route of mainRoutes.slice(1)) {
    const link = page.locator(`a[href="${route}"]`).first();
    if ((await link.count()) === 0) {
      // The archived "Geral" destination is a scope route, not a sidebar link.
      await page.goto(`${origin}${route}`, { waitUntil: "networkidle" });
    } else {
      await link.click();
      await page.waitForURL((url) => url.pathname === route);
    }
    await page.waitForTimeout(150);
    assert(
      (await page.locator("#root").innerText()).trim().length > 0,
      `route ${route} rendered no visible content`,
    );
    visited.push(route);
  }

  await page.waitForTimeout(300);
  assert.deepEqual(failures, [], `local requests failed:\n${failures.join("\n")}`);
  assert.deepEqual(
    runtimeErrors,
    [],
    `browser runtime errors:\n${runtimeErrors.join("\n")}`,
  );
  console.log(
    `V1.1 browser check passed: served the archived build without rebuilding, rendered the home page, and navigated ${visited.length} main routes.`,
  );
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => {
    if (!server.listening) return resolve();
    server.close(resolve);
  });
  await rm(tempDir, { recursive: true, force: true });
}
