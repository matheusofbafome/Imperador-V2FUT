import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cockpitDir = path.join(root, "artifacts/imperador-cockpit");
const requireCockpit = createRequire(path.join(cockpitDir, "package.json"));
const { createServer: createViteServer } = requireCockpit("vite");
const { chromium } = requireCockpit("@playwright/test");
const fixtureDir = path.join(cockpitDir, `focus-test-${process.pid}`);
const fixtureHtml = path.join(fixtureDir, "index.html");
const fixtureSource = path.join(fixtureDir, "main.tsx");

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

const fixture = `import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@workspace/imperador-design-system/components/ui/dialog";
import { MonthPicker } from "/src/components/ui/date-picker";
import "/src/index.css";

function App() {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("2026-06");
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open month editor</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          onEscapeKeyDown={(event) => {
            if (document.querySelector("[data-floating-popover]")) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (event.target instanceof HTMLElement && event.target.closest("[data-floating-popover]")) {
              event.preventDefault();
            }
          }}
          onFocusOutside={(event) => {
            if (event.target instanceof HTMLElement && event.target.closest("[data-floating-popover]")) {
              event.preventDefault();
            }
          }}
        >
          <DialogTitle>Month editor</DialogTitle>
          <label>
            Month
            <MonthPicker value={month} onChange={setMonth} testId="month-trigger" />
          </label>
          <output data-testid="month-value">{month}</output>
        </DialogContent>
      </Dialog>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
`;

let vite;
let browser;
try {
  await mkdir(fixtureDir, { recursive: true });
  await writeFile(
    fixtureHtml,
    '<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/focus-test-' +
      process.pid +
      '/main.tsx"></script></body></html>',
  );
  await writeFile(fixtureSource, fixture);

  const port = await unusedPort();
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
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`http://127.0.0.1:${port}/focus-test-${process.pid}/`);

  const trigger = page.getByTestId("month-trigger");
  const monthValue = page.getByTestId("month-value");
  const popover = page.getByRole("dialog", { name: "Selecionar mês" });

  await page.getByRole("button", { name: "Open month editor" }).click();
  await trigger.click();
  await popover.waitFor({ state: "visible" });
  await popover.locator('button[aria-pressed="false"]').first().click();
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="month-trigger"]');
    return button?.getAttribute("aria-expanded") === "false" &&
      document.activeElement === button;
  });
  assert.equal(await monthValue.textContent(), "2026-01");
  console.log("Month selection closes the popover and restores trigger focus in a dialog.");

  await trigger.click();
  await popover.waitFor({ state: "visible" });
  await popover.getByRole("button", { name: "Limpar" }).click();
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="month-trigger"]');
    const value = document.querySelector('[data-testid="month-value"]');
    return button?.getAttribute("aria-expanded") === "false" &&
      document.activeElement === button &&
      value?.textContent === "";
  });
  assert.equal(await monthValue.textContent(), "");
  console.log("Clearing the month closes the popover and restores trigger focus in a dialog.");
} finally {
  await browser?.close();
  await vite?.close();
  await rm(fixtureDir, { recursive: true, force: true });
}
