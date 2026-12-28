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
const fixtureDir = path.join(cockpitDir, `picker-target-test-${process.pid}`);

const fixture = `import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Select } from "/src/components/ui/dark-select";
import { DatePicker, MonthPicker } from "/src/components/ui/date-picker";
import { TimePicker } from "/src/components/ui/time-picker";
import "/src/index.css";

function App() {
  const [date, setDate] = useState("2026-06-15");
  const [month, setMonth] = useState("2026-06");
  const [time, setTime] = useState("09:00");
  const [choice, setChoice] = useState("one");
  const options = [
    { value: "one", label: "Um" },
    { value: "two", label: "Dois" },
    { value: "three", label: "Três" },
  ];

  return (
    <main style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 24, padding: 32, maxWidth: 1080 }}>
      <label>Data compacta
        <DatePicker compact value={date} onChange={setDate} testId="date-compact" />
      </label>
      <label>Data
        <DatePicker value={date} onChange={setDate} testId="date-regular" />
      </label>
      <label>Mês
        <MonthPicker value={month} onChange={setMonth} testId="month-trigger" />
      </label>
      <label>Horário compacto
        <TimePicker compact value={time} onChange={setTime} testId="time-compact" />
      </label>
      <label>Horário
        <TimePicker value={time} onChange={setTime} testId="time-regular" />
      </label>
      <label>Seleção compacta
        <Select compact value={choice} onChange={setChoice} options={options} testId="select-compact" />
      </label>
      <label>Seleção
        <Select value={choice} onChange={setChoice} options={options} testId="select-regular" />
      </label>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
`;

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

async function assertHitTarget(locator, label) {
  const box = await locator.boundingBox();
  assert.ok(box, `${label} should be visible`);
  assert.ok(
    box.width >= 40 && box.height >= 40,
    `${label} should be at least 40x40px, got ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`,
  );
}

async function activate(locator, touch) {
  if (touch) await locator.tap();
  else await locator.click();
}

async function verifyPickerTargets(page, touch, viewportName) {
  const targetLocators = [
    ["Compact date trigger", page.getByTestId("date-compact")],
    ["Date trigger", page.getByTestId("date-regular")],
    ["Month trigger", page.getByTestId("month-trigger")],
    ["Compact time trigger", page.getByTestId("time-compact")],
    ["Time trigger", page.getByTestId("time-regular")],
    ["Compact select trigger", page.getByTestId("select-compact")],
    ["Select trigger", page.getByTestId("select-regular")],
    ["Date clear action", page.getByRole("button", { name: "Limpar data" }).first()],
    ["Time clear action", page.getByRole("button", { name: "Limpar horário" }).first()],
    [
      "Month clear action",
      page.getByRole("button", { name: "Limpar mês", exact: true }),
    ],
  ];
  for (const [label, locator] of targetLocators) {
    await assertHitTarget(locator, label);
  }

  const monthTrigger = page.getByTestId("month-trigger");
  await activate(monthTrigger, touch);
  const monthPopover = page.getByRole("dialog", { name: "Selecionar mês" });
  await monthPopover.waitFor({ state: "visible" });
  const months = monthPopover.locator('button[aria-pressed]');
  assert.equal(await months.count(), 12);
  for (let index = 0; index < (await months.count()); index += 1) {
    await assertHitTarget(months.nth(index), `Month option ${index + 1}`);
  }
  await assertHitTarget(monthPopover.getByRole("button", { name: "Ano anterior" }), "Previous year");
  await assertHitTarget(monthPopover.getByRole("button", { name: "Próximo ano" }), "Next year");
  await assertHitTarget(monthPopover.getByRole("button", { name: "Limpar" }), "Month clear action");
  await page.keyboard.press("Escape");
  await monthPopover.waitFor({ state: "hidden" });

  const dateTrigger = page.getByTestId("date-regular");
  await activate(dateTrigger, touch);
  const datePopover = page.getByRole("dialog", { name: "Selecionar data" });
  await datePopover.waitFor({ state: "visible" });
  const days = datePopover.locator("button[data-day]");
  assert.ok((await days.count()) >= 28, "The calendar should render its day targets.");
  await assertHitTarget(days.first(), "Calendar day");
  await assertHitTarget(datePopover.getByRole("button", { name: "Hoje" }), "Today action");
  await assertHitTarget(datePopover.getByRole("button", { name: "Limpar" }), "Date clear action");
  await activate(days.nth(14), touch);
  await datePopover.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "date-regular",
  );

  const timeTrigger = page.getByTestId("time-regular");
  await activate(timeTrigger, touch);
  const timePopover = page.getByRole("dialog", { name: "Selecionar horário" });
  await timePopover.waitFor({ state: "visible" });
  const presets = timePopover
    .locator("button[aria-pressed]")
    .filter({ hasText: ":" });
  assert.equal(await presets.count(), 5);
  for (let index = 0; index < (await presets.count()); index += 1) {
    await assertHitTarget(presets.nth(index), `Time preset ${index + 1}`);
  }
  await assertHitTarget(
    timePopover.getByRole("group", { name: "Selecionar hora" }).getByRole("button").first(),
    "Hour option",
  );
  await assertHitTarget(
    timePopover.getByRole("group", { name: "Selecionar minutos" }).getByRole("button").first(),
    "Minute option",
  );
  await activate(presets.first(), touch);
  await timePopover.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "time-regular",
  );

  const selectTrigger = page.getByTestId("select-regular");
  if (touch) {
    await activate(selectTrigger, true);
  } else {
    await selectTrigger.focus();
    await page.keyboard.press("Enter");
  }
  const listbox = page.getByRole("listbox");
  await listbox.waitFor({ state: "visible" });
  const options = listbox.getByRole("option");
  assert.equal(await options.count(), 3);
  for (let index = 0; index < (await options.count()); index += 1) {
    await assertHitTarget(options.nth(index), `Select option ${index + 1}`);
  }
  if (touch) {
    await activate(options.nth(1), true);
  } else {
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
  }
  await listbox.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "select-regular",
  );

  console.log(
    `Picker targets and selection behavior passed at ${viewportName} (${touch ? "touch" : "mouse and keyboard"}).`,
  );
}

let vite;
let browser;
try {
  await mkdir(fixtureDir, { recursive: true });
  await writeFile(
    path.join(fixtureDir, "index.html"),
    '<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/picker-target-test-' +
      process.pid +
      '/main.tsx"></script></body></html>',
  );
  await writeFile(path.join(fixtureDir, "main.tsx"), fixture);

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

  for (const viewport of [
    { name: "desktop", width: 1280, height: 900, touch: false },
    { name: "iPad", width: 1024, height: 768, touch: true },
  ]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      hasTouch: viewport.touch,
      deviceScaleFactor: viewport.touch ? 2 : 1,
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      await page.goto(`http://127.0.0.1:${port}/picker-target-test-${process.pid}/`);
      await verifyPickerTargets(page, viewport.touch, viewport.name);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await vite?.close();
  await rm(fixtureDir, { recursive: true, force: true });
}
