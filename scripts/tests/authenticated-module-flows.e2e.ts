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
import type {
  FinanceBook,
  FinanceCashflow,
} from "../../lib/imperador-contracts/src/finance";
import type { TreatmentQueue } from "../../lib/imperador-contracts/src/treatments";
import { exerciseVisibleCheckboxes } from "./checkbox-interactions";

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
let simulatedClockOffsetMs = 0;
let simulatedClockInstant: number | undefined;
const store = await createStore({
  database: { kind: "pglite", dataDir: tempDir },
  clock: () =>
    new Date(simulatedClockInstant ?? Date.now() + simulatedClockOffsetMs),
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
  await page
    .getByRole("option", { name: option, exact: typeof option === "string" })
    .click();
}

async function waitForCashflowResponse(
  page: any,
  label: string,
  matches: (url: URL) => boolean,
) {
  const observed: string[] = [];
  const response = await page
    .waitForResponse(
      (candidate: any) => {
        if (!candidate.url().includes("/api/v1/finance/cashflow")) return false;
        observed.push(candidate.url());
        return matches(new URL(candidate.url()));
      },
      { timeout: 8000 },
    )
    .catch((error: Error) => {
      throw new Error(
        `${label}: ${error.message}; cashflow responses seen: ${observed.join(" | ") || "none"}`,
      );
    });
  return { url: new URL(response.url()), body: await response.json() };
}

async function assertCashflowTooltip(
  page: any,
  accountName: string,
  seriesName: "Entradas" | "Saídas",
  expectedValue: string,
  accountData: {
    accountName: string;
    realizedInCents: number;
    realizedOutCents: number;
  },
) {
  const chart = page.getByTestId("finance-cashflow-chart");
  const bars = chart.locator(".recharts-rectangle");
  const tooltip = chart.locator(".recharts-tooltip-wrapper");
  const observations: string[] = [];
  assert.equal(
    accountData.accountName,
    accountName,
    `Cashflow API data did not contain ${accountName}: ${JSON.stringify(accountData)}`,
  );
  const expectedCents =
    seriesName === "Entradas"
      ? accountData.realizedInCents
      : accountData.realizedOutCents;
  assert.ok(
    expectedCents > 0,
    `Cashflow API returned no real ${seriesName.toLowerCase()} for ${accountName}; received ${JSON.stringify(accountData)}`,
  );

  const accountRow = page.locator("tr").filter({ hasText: accountName }).first();
  await accountRow.waitFor({ state: "visible" });
  const accountRowText = await accountRow.innerText();
  for (const [label, cents] of [
    ["Entradas", accountData.realizedInCents],
    ["Saídas", accountData.realizedOutCents],
  ] as const) {
    const expectedAmount = (cents / 100).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    assert.ok(
      accountRowText.includes(expectedAmount),
      `Cashflow row did not display the API's ${label.toLowerCase()} (${expectedAmount}) for ${accountName}. API data: ${JSON.stringify(accountData)}; row: ${accountRowText}`,
    );
  }
  const accountTick = chart
    .locator(".recharts-xAxis .recharts-cartesian-axis-tick-value")
    .filter({ hasText: accountName });

  try {
    await accountTick.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(
      () =>
        Array.from(
          document.querySelectorAll(
            '[data-testid="finance-cashflow-chart"] .recharts-rectangle',
          ),
        ).some((bar) => {
          const box = bar.getBoundingClientRect();
          return box.width > 0 && box.height > 0;
        }),
      undefined,
      { timeout: 10000 },
    );
  } catch {
    const diagnostics = await chart.evaluate((element: HTMLElement) => {
      const rects = Array.from(
        element.querySelectorAll<SVGRectElement>(".recharts-rectangle"),
      );
      const surface = element.querySelector("svg.recharts-surface");
      return {
        chartSize: {
          width: element.getBoundingClientRect().width,
          height: element.getBoundingClientRect().height,
        },
        svgSize: surface
          ? {
              width: surface.getBoundingClientRect().width,
              height: surface.getBoundingClientRect().height,
              viewBox: surface.getAttribute("viewBox"),
            }
          : null,
        barCount: rects.length,
        bars: rects.map((bar) => ({
          x: bar.getAttribute("x"),
          y: bar.getAttribute("y"),
          width: bar.getAttribute("width"),
          height: bar.getAttribute("height"),
          bounds: {
            width: bar.getBoundingClientRect().width,
            height: bar.getBoundingClientRect().height,
          },
        })),
        yAxisTicks: Array.from(
          element.querySelectorAll(
            ".recharts-yAxis .recharts-cartesian-axis-tick-value",
          ),
        ).map((tick) => tick.textContent),
        xAxisTicks: Array.from(
          element.querySelectorAll(
            ".recharts-xAxis .recharts-cartesian-axis-tick-value",
          ),
        ).map((tick) => tick.textContent),
      };
    });
    throw new Error(
      `Cashflow API returned ${JSON.stringify(accountData)} and the table displayed "${accountRowText}", but the ${accountName} chart did not render a visible ${seriesName.toLowerCase()} bar within 10 seconds. Chart diagnostics: ${JSON.stringify(diagnostics)}`,
    );
  }
  for (let index = 0; index < (await bars.count()); index += 1) {
    const bar = bars.nth(index);
    const box = await bar.boundingBox();
    if (!box) {
      observations.push(`Bar ${index} had no bounding box.`);
      continue;
    }
    if (box.width <= 0 || box.height <= 0) {
      observations.push(
        `Bar ${index} had no visible geometry: ${JSON.stringify(box)}.`,
      );
      continue;
    }
    await bar.hover();
    try {
      await tooltip.waitFor({ state: "visible", timeout: 1500 });
      const text = await tooltip.innerText();
      observations.push(text);
      if (
        text.includes(seriesName) &&
        new RegExp(expectedValue).test(text)
      )
        return;
    } catch {
      observations.push("No tooltip appeared.");
    }
  }
  assert.fail(
    `Cashflow chart tooltip did not show ${seriesName} ${expectedValue} for ${accountName}. Observed: ${JSON.stringify(observations)}; bars=${await bars.count()}; chart=${(await chart.innerText()).slice(0, 500)}`,
  );
}

async function assertKeyboardCashflowTooltip(page: any, accountName: string) {
  const chart = page
    .getByTestId("finance-cashflow-chart")
    .locator("svg.recharts-surface");
  await chart.evaluate((element: SVGSVGElement) =>
    element.focus({ focusVisible: true }),
  );
  await chart.press("ArrowRight");

  const tooltip = page
    .getByTestId("finance-cashflow-chart")
    .locator('[role="status"][aria-live="assertive"]');
  await tooltip.waitFor({ state: "visible" });
  const text = (await tooltip.textContent()) ?? "";
  assert.ok(text.includes(accountName), `Keyboard tooltip omitted ${accountName}.`);
  assert.ok(text.includes("Entradas"), "Keyboard tooltip omitted Entradas.");
  assert.ok(text.includes("Saídas"), "Keyboard tooltip omitted Saídas.");
}

async function assertCashflowHasNoNonzeroBars(
  page: any,
  accountData: {
    accountName: string;
    realizedInCents: number;
    realizedOutCents: number;
    transferInCents: number;
    transferOutCents: number;
  },
) {
  const accountName = accountData.accountName;
  assert.equal(
    accountData.realizedInCents,
    0,
    `${accountName} should have no realized incoming cashflow: ${JSON.stringify(accountData)}`,
  );
  assert.equal(
    accountData.realizedOutCents,
    0,
    `${accountName} should have no realized outgoing cashflow: ${JSON.stringify(accountData)}`,
  );
  assert.ok(
    accountData.transferInCents > 0 || accountData.transferOutCents > 0,
    `${accountName} has no transfer-only API data: ${JSON.stringify(accountData)}`,
  );
  const chart = page.getByTestId("finance-cashflow-chart");
  const accountTick = chart
    .locator(".recharts-xAxis .recharts-cartesian-axis-tick-value")
    .filter({ hasText: accountName });
  try {
    await chart.locator("svg.recharts-surface").waitFor({
      state: "visible",
      timeout: 10000,
    });
    await accountTick.waitFor({ state: "visible", timeout: 10000 });
  } catch {
    const diagnostics = await chart.evaluate((element: HTMLElement) => ({
      chartSize: {
        width: element.getBoundingClientRect().width,
        height: element.getBoundingClientRect().height,
      },
      svgSize: element
        .querySelector("svg.recharts-surface")
        ?.getBoundingClientRect()
        .toJSON() ?? null,
      xAxisTicks: Array.from(
        element.querySelectorAll(
          ".recharts-xAxis .recharts-cartesian-axis-tick-value",
        ),
      ).map((tick) => tick.textContent),
      bars: Array.from(
        element.querySelectorAll<SVGRectElement>(".recharts-rectangle"),
      ).map((bar) => ({
        width: bar.getBoundingClientRect().width,
        height: bar.getBoundingClientRect().height,
      })),
    }));
    throw new Error(
      `${accountName} had transfer-only API data (${JSON.stringify(accountData)}), but the chart did not finish rendering its axes. Chart diagnostics: ${JSON.stringify(diagnostics)}`,
    );
  }
  const nonzeroBars = await chart
    .locator(".recharts-rectangle")
    .evaluateAll((bars: SVGRectElement[]) =>
      bars.filter((bar) => {
        const box = bar.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      }).length,
    );
  assert.equal(
    nonzeroBars,
    0,
    `${accountName} showed a chart bar for a transfer-only balance.`,
  );
}

async function cashflowAxisTicks(page: any): Promise<string[]> {
  return page
    .getByTestId("finance-cashflow-chart")
    .locator(".recharts-yAxis .recharts-cartesian-axis-tick-value")
    .allTextContents();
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

async function assertEscapeReturnsPickerFocus(
  page: any,
  trigger: any,
  dialogName: string,
  parentDialog: any,
) {
  await trigger.focus();
  await page.keyboard.press("Enter");
  const pickerDialog = page.getByRole("dialog", { name: dialogName });
  await pickerDialog.waitFor();
  await pickerDialog.locator("button").first().focus();
  await page.keyboard.press("Escape");
  await pickerDialog.waitFor({ state: "hidden" });
  const triggerHandle = await trigger.elementHandle();
  await page.waitForFunction(
    (element: HTMLElement) => document.activeElement === element,
    triggerHandle,
    { timeout: 1500 },
  ).catch(() => undefined);
  const focusState = await trigger.evaluate((element: HTMLElement) => ({
    focused: document.activeElement === element,
    activeTag: document.activeElement?.tagName,
    activeLabel: document.activeElement?.getAttribute("aria-label"),
    activeTestId: document.activeElement?.getAttribute("data-testid"),
    activeText: document.activeElement?.textContent?.trim().slice(0, 80),
  }));
  check(
    focusState.focused,
    `Escape did not return focus to the ${dialogName} trigger: ${JSON.stringify(focusState)}`,
  );
  check(
    await parentDialog.isVisible(),
    `Escape closed the parent dialog while dismissing ${dialogName}.`,
  );
}

async function tabToLocator(
  page: any,
  locator: any,
  maxTabs: number,
  description: string,
) {
  for (let index = 0; index <= maxTabs; index += 1) {
    if (
      await locator.evaluate(
        (element: HTMLElement) => document.activeElement === element,
      )
    )
      return;
    await page.keyboard.press("Tab");
  }
  assert.fail(`Keyboard Tab could not reach ${description} within ${maxTabs} steps.`);
}

async function tabUntilActiveSelector(
  page: any,
  selector: string,
  maxTabs: number,
  description: string,
) {
  for (let index = 0; index <= maxTabs; index += 1) {
    if (
      await page.evaluate((target: string) =>
        document.activeElement?.matches(target),
      selector)
    )
      return;
    await page.keyboard.press("Tab");
  }
  assert.fail(`Keyboard Tab could not reach ${description} within ${maxTabs} steps.`);
}

async function waitForLocatorFocus(page: any, locator: any, description: string) {
  const element = await locator.elementHandle();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (
      await locator.evaluate(
        (target: HTMLElement) => document.activeElement === target,
      )
    )
      return;
    await page.waitForTimeout(25);
  }
  const focusState = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    label: document.activeElement?.getAttribute("aria-label"),
    text: document.activeElement?.textContent?.trim(),
  }));
  assert.fail(
    `The ${description} did not receive keyboard focus: ${JSON.stringify(focusState)}; target=${Boolean(element)}`,
  );
}

async function openTestPage(page: any, route: string, heading: string) {
  await page.goto(`${baseUrl}${route}`);
  await page.getByRole("heading", { name: heading, exact: true }).waitFor();
}

async function readStudySession(page: any, sessionId: string) {
  return page.evaluate(async (id: string) => {
    const response = await fetch(
      `/api/v1/study/sessions/${encodeURIComponent(id)}?scope=pessoal`,
    );
    if (!response.ok)
      throw new Error(`Could not read study session (${response.status}).`);
    return response.json();
  }, sessionId);
}

function clockSeconds(value: string) {
  return value
    .split(":")
    .map(Number)
    .reduce((total, part) => total * 60 + part, 0);
}

function dateInTimeZone(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(instant));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function nextLocalMidnight(timeZone: string) {
  const firstMinute = Math.ceil(Date.now() / 60_000) * 60_000;
  const currentDate = dateInTimeZone(firstMinute, timeZone);
  for (let minute = 1; minute <= 26 * 60; minute += 1) {
    const instant = firstMinute + minute * 60_000;
    if (dateInTimeZone(instant, timeZone) !== currentDate) return instant;
  }
  throw new Error(`Could not find the next local midnight in ${timeZone}.`);
}

let baseUrl = "";
const pageErrors: string[] = [];
const taskValidationOnlyDone = Symbol("task-validation-only-done");
const treatmentOnlyDone = Symbol("treatment-only-done");
const kanbanCountOnlyDone = Symbol("kanban-count-only-done");

async function testTaskFormPreservesCheckboxes(page: any) {
  await openTestPage(page, "/tarefas", "Tarefas");
  await page.getByTestId("button-new-task").click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Editor completo" }).click();
  await page.getByRole("button", { name: "Adicionar item" }).click();
  await exerciseVisibleCheckboxes(page, "Nova tarefa desktop", "keyboard", 3);

  const taskDialog = page
    .getByRole("dialog")
    .filter({ has: page.getByTestId("button-submit-task") });
  await assertEscapeReturnsPickerFocus(
    page,
    taskDialog
      .getByText("Data planejada", { exact: true })
      .locator("..")
      .locator('button[aria-haspopup="dialog"]'),
    "Selecionar data",
    taskDialog,
  );
  await assertEscapeReturnsPickerFocus(
    page,
    taskDialog
      .getByText("Horário planejado", { exact: true })
      .locator("..")
      .locator('button[aria-haspopup="dialog"]'),
    "Selecionar horário",
    taskDialog,
  );

  const plannedDate = taskDialog
    .getByText("Data planejada", { exact: true })
    .locator("..")
    .locator('button[aria-haspopup="dialog"]');
  await plannedDate.focus();
  await page.keyboard.press("Enter");
  const dateDialog = page.getByRole("dialog", { name: "Selecionar data" });
  await dateDialog.waitFor();
  const previousMonth = dateDialog.locator("button.rdp-button_previous");
  check(
    (await previousMonth.count()) === 1,
    `Calendar previous-month navigation was not found: ${(await dateDialog.innerText()).slice(0, 500)}`,
  );
  const dateFocusState = await page.evaluate(() => ({
    activeTag: document.activeElement?.tagName,
    activeLabel: document.activeElement?.getAttribute("aria-label"),
    activeText: document.activeElement?.textContent?.trim(),
    activeTestId: document.activeElement?.getAttribute("data-testid"),
  }));
  check(
    await previousMonth.evaluate(
      (element: HTMLElement) => document.activeElement === element,
    ),
    `The date picker did not focus its first navigation control: ${JSON.stringify(dateFocusState)}`,
  );
  const monthCaption = dateDialog.locator(".rdp-caption_label");
  const initialCalendarMonth = await monthCaption.innerText();
  await page.keyboard.press("Enter");
  const priorMonthCaption = await monthCaption.innerText();
  check(
    priorMonthCaption !== initialCalendarMonth,
    `Enter did not navigate to the previous calendar month: ${initialCalendarMonth} -> ${priorMonthCaption}`,
  );
  const nextMonth = dateDialog.locator("button.rdp-button_next");
  await tabToLocator(page, nextMonth, 4, "next-month navigation");
  await page.keyboard.press("Enter");
  const restoredMonthCaption = await monthCaption.innerText();
  check(
    restoredMonthCaption === initialCalendarMonth,
    `Enter did not navigate to the next calendar month: ${initialCalendarMonth} -> ${restoredMonthCaption}`,
  );
  await tabUntilActiveSelector(
    page,
    '[data-slot="calendar"] button[data-day]',
    4,
    "a calendar date",
  );
  await page.keyboard.press("Enter");
  await dateDialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    (element: HTMLElement) => document.activeElement === element,
    await plannedDate.elementHandle(),
  );
  check(
    !((await plannedDate.innerText()).includes("dd/mm/aaaa")),
    "Selecting a calendar date did not update the date field.",
  );

  await plannedDate.focus();
  await page.keyboard.press("Enter");
  await dateDialog.waitFor();
  const todayAction = dateDialog.getByRole("button", { name: "Hoje", exact: true });
  await tabToLocator(page, todayAction, 8, "the Today date action");
  await page.keyboard.press("Enter");
  await dateDialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    (element: HTMLElement) => document.activeElement === element,
    await plannedDate.elementHandle(),
  );
  check(
    !((await plannedDate.innerText()).includes("dd/mm/aaaa")),
    "The Today action did not update the date field.",
  );

  await plannedDate.focus();
  await page.keyboard.press("Enter");
  await dateDialog.waitFor();
  const clearDateAction = dateDialog.getByRole("button", { name: "Limpar", exact: true });
  await tabToLocator(page, clearDateAction, 10, "the clear-date action");
  await page.keyboard.press("Enter");
  await dateDialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    (element: HTMLElement) => document.activeElement === element,
    await plannedDate.elementHandle(),
  );
  check(
    (await plannedDate.innerText()).includes("dd/mm/aaaa"),
    "The clear-date action did not clear the field.",
  );

  const plannedTime = taskDialog
    .getByText("Horário planejado", { exact: true })
    .locator("..")
    .locator('button[aria-haspopup="dialog"]');
  await plannedTime.focus();
  await page.keyboard.press("Enter");
  const timeDialog = page.getByRole("dialog", { name: "Selecionar horário" });
  await timeDialog.waitFor();
  const firstTimePreset = timeDialog.getByRole("button", { name: "08:00", exact: true });
  await waitForLocatorFocus(page, firstTimePreset, "time picker's first preset");
  await tabToLocator(
    page,
    timeDialog.getByRole("button", { name: "14:00", exact: true }),
    8,
    "the 14:00 time preset",
  );
  await page.keyboard.press("Enter");
  await timeDialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    (element: HTMLElement) => document.activeElement === element,
    await plannedTime.elementHandle(),
  );
  check(
    (await plannedTime.innerText()).includes("14:00"),
    "Selecting a time preset did not update the time field.",
  );

  await plannedTime.focus();
  await page.keyboard.press("Enter");
  await timeDialog.waitFor();
  const fourteenHours = timeDialog.getByRole("button", { name: "14 horas", exact: true });
  await tabToLocator(page, fourteenHours, 35, "the 14-hour option");
  await page.keyboard.press("Enter");
  check(
    (await plannedTime.innerText()).includes("14:00"),
    "Selecting an hour did not update the time field.",
  );
  const twentyFiveMinutes = timeDialog.getByRole("button", { name: "25 minutos", exact: true });
  await tabToLocator(page, twentyFiveMinutes, 20, "the 25-minute option");
  await page.keyboard.press("Enter");
  await timeDialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    (element: HTMLElement) => document.activeElement === element,
    await plannedTime.elementHandle(),
  );
  check(
    (await plannedTime.innerText()).includes("14:25"),
    "Selecting minutes did not update the time field.",
  );

  await plannedTime.focus();
  await page.keyboard.press("Tab");
  const clearTimeButton = taskDialog.getByRole("button", {
    name: "Limpar horário",
    exact: true,
  });
  await clearTimeButton.evaluate((element: HTMLElement) => {
    if (document.activeElement !== element)
      throw new Error("Keyboard Tab did not reach the clear-time control.");
  });
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (element: HTMLElement) => document.activeElement === element,
    await plannedTime.elementHandle(),
  );
  check(
    (await plannedTime.innerText()).includes("hh:mm"),
    "Clearing the time did not update the field.",
  );

  const validatedTaskTitle = "Tarefa E2E com caixas preservadas";
  await taskDialog.getByTestId("input-task-title").fill(validatedTaskTitle);
  const inboxCheckbox = taskDialog.getByRole("checkbox", {
    name: "Criar na Entrada (Inbox) para processar depois",
  });
  if ((await inboxCheckbox.getAttribute("aria-checked")) !== "false")
    await inboxCheckbox.click();
  const requiredChecklistCheckbox = taskDialog.getByRole("checkbox", {
    name: "Obrigatório para concluir",
  });
  if ((await requiredChecklistCheckbox.getAttribute("aria-checked")) !== "true")
    await requiredChecklistCheckbox.click();
  await taskDialog.getByLabel("Item 1").fill("Etapa obrigatória E2E");
  await taskDialog
    .getByText("Natureza do prazo", { exact: true })
    .locator("..")
    .locator('button[aria-haspopup="listbox"]')
    .click();
  await page.getByRole("option", { name: "Prazo externo", exact: true }).click();
  await taskDialog.getByTestId("button-submit-task").click();
  await taskDialog
    .getByRole("alert")
    .filter({ hasText: "Informe a origem do prazo externo." })
    .waitFor();
  assert.equal(
    await inboxCheckbox.getAttribute("aria-checked"),
    "false",
    "The inbox checkbox selection was lost after validation failed.",
  );
  assert.equal(
    await requiredChecklistCheckbox.getAttribute("aria-checked"),
    "true",
    "The required-checklist checkbox selection was lost after validation failed.",
  );
  assert.equal(
    await taskDialog.getByTestId("input-task-title").inputValue(),
    validatedTaskTitle,
    "The task title was lost after validation failed.",
  );

  await taskDialog.getByLabel("Origem do prazo externo").fill("Contrato E2E");
  await taskDialog.getByTestId("button-submit-task").click();
  await taskDialog.waitFor({ state: "hidden" });
  await page
    .getByRole("heading", { name: validatedTaskTitle, exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: `Fechar tarefa ${validatedTaskTitle}` })
    .click();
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

  browser = await chromium.launch({
    headless: true,
    ...(process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
  });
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

  if (process.env.IMPERADOR_E2E_TASK_FORM_ONLY === "1") {
    await testTaskFormPreservesCheckboxes(desktop);
    assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
    console.log("Task form validation preserved checkbox choices and allowed resubmission.");
    throw taskValidationOnlyDone;
  }

  if (process.env.IMPERADOR_E2E_KANBAN_COUNT_ONLY === "1") {
    const createTask = async (title: string, inbox = false) => {
      const created = await store.execute(store.owner.id, {
        command: {
          type: "task.create",
          scope: "pessoal",
          projectId: null,
          title,
          inbox,
        },
        operationId: randomUUID(),
      });
      return created.receipt.entityId;
    };
    const taskIds = {
      inbox: await createTask("E2E Kanban entrada", true),
      open: await createTask("E2E Kanban a fazer"),
      in_progress: await createTask("E2E Kanban em andamento"),
      waiting: await createTask("E2E Kanban aguardando"),
      completed: await createTask("E2E Kanban concluída"),
      cancelled: await createTask("E2E Kanban cancelada"),
      archived: await createTask("E2E Kanban arquivada"),
    };
    const currentTask = async (id: string) => {
      const state = await store.getState(store.owner.id, "pessoal");
      const task = state.tasks.find((item) => item.id === id);
      assert.ok(task, `Disposable Kanban task ${id} was not created.`);
      return task;
    };
    const changeStatus = async (
      id: string,
      status: "in_progress" | "waiting" | "cancelled",
    ) => {
      const task = await currentTask(id);
      await store.execute(store.owner.id, {
        command: {
          type: "task.state",
          scope: "pessoal",
          taskId: id,
          expectedVersion: task.version,
          status,
          waitingReason: status === "waiting" ? "E2E" : "",
        },
        operationId: randomUUID(),
      });
    };

    await changeStatus(taskIds.in_progress, "in_progress");
    await changeStatus(taskIds.waiting, "waiting");
    await changeStatus(taskIds.cancelled, "cancelled");
    const completedTask = await currentTask(taskIds.completed);
    await store.execute(store.owner.id, {
      command: {
        type: "task.progress",
        scope: "pessoal",
        taskId: taskIds.completed,
        expectedVersion: completedTask.version,
        kind: "complete",
        note: "",
      },
      operationId: randomUUID(),
    });
    const archivedTask = await currentTask(taskIds.archived);
    await store.execute(store.owner.id, {
      command: {
        type: "task.archive",
        scope: "pessoal",
        taskId: taskIds.archived,
        expectedVersion: archivedTask.version,
      },
      operationId: randomUUID(),
    });

    const filterCases = [
      { id: "filter-status-open-all", visible: ["inbox", "open", "in_progress", "waiting"] },
      { id: "filter-status-inbox", visible: ["inbox"] },
      { id: "filter-status-open", visible: ["open"] },
      { id: "filter-status-in_progress", visible: ["in_progress"] },
      { id: "filter-status-waiting", visible: ["waiting"] },
      { id: "filter-status-completed", visible: [] },
      { id: "filter-status-cancelled", visible: [] },
      { id: "filter-status-archived", visible: [] },
    ] as const;
    const statusToColumn: Record<string, string> = {
      inbox: "inbox",
      open: "open",
      in_progress: "in_progress",
      waiting: "waiting",
    };
    await desktop.goto(`${baseUrl}/tarefas`);
    await desktop.getByTestId("filter-status-open-all").waitFor();
    for (const filterCase of filterCases) {
      await desktop.getByTestId(filterCase.id).click();
      await desktop.getByTestId("tab-kanban").click();

      const countText = await desktop
        .getByTestId("text-task-filtered-count")
        .innerText();
      const count = Number(countText.match(/^\d+/)?.[0]);
      assert.ok(Number.isFinite(count), `Could not parse Kanban count: ${countText}`);
      const cards = desktop.locator('[data-testid^="card-task-"]');
      const cardCount = await cards.count();
      assert.equal(
        count,
        cardCount,
        `Kanban counter (${count}) did not match visible cards (${cardCount}) for ${filterCase.id}.`,
      );
      assert.equal(
        cardCount,
        filterCase.visible.length,
        `Unexpected visible Kanban cards for ${filterCase.id}.`,
      );
      if (filterCase.visible.length > 0) {
        const columns = desktop.locator('[data-testid^="column-"]');
        assert.equal(await columns.count(), 4, "Kanban should render all four columns.");
        for (const status of ["inbox", "open", "in_progress", "waiting"]) {
          const expected = filterCase.visible.filter((item) => item === status).length;
          assert.equal(
            await desktop.getByTestId(`column-${status}`).locator('[data-testid^="card-task-"]').count(),
            expected,
            `Wrong card count in the ${statusToColumn[status]} column for ${filterCase.id}.`,
          );
        }
      }
      await desktop.getByTestId("tab-list").click();
    }
    assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
    console.log(
      "Authenticated Kanban count matched visible cards across all four columns and status filters.",
    );
    throw kanbanCountOnlyDone;
  }

  if (process.env.IMPERADOR_E2E_TREATMENT_ONLY === "1") {
    const seedQueue = (await store.queryOwnerData(store.owner.id, "pessoal", {
      view: "treatmentQueue",
    })) as TreatmentQueue;
    const executionTask = await store.execute(store.owner.id, {
      command: {
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "E2E execução planejada hoje",
        plannedDate: seedQueue.date,
        dueDate: null,
        priority: "normal",
      },
      operationId: randomUUID(),
    });
    const deferredTask = await store.execute(store.owner.id, {
      command: {
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "E2E revisão com adiamento",
        plannedDate: null,
        dueDate: seedQueue.date,
        priority: "normal",
      },
      operationId: randomUUID(),
    });
    const keepTask = await store.execute(store.owner.id, {
      command: {
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "E2E manter plano",
        plannedDate: null,
        dueDate: seedQueue.date,
        priority: "normal",
      },
      operationId: randomUUID(),
    });
    await desktop.goto(`${baseUrl}/tratamento?id=${executionTask.receipt.entityId}`);
    await desktop
      .getByRole("heading", { name: "Tratamento diário", exact: true })
      .waitFor();
    await desktop.getByTestId("filter-treatment-execution").click();
    check(
      (await desktop.getByText("Planejada para hoje; execute pelo fluxo da tarefa").count()) > 0,
      "Desktop did not show the task planned for today as execution.",
    );
    await checkNoOverflow(desktop, "Tratamento desktop");

    await desktop.goto(`${baseUrl}/tratamento?id=${deferredTask.receipt.entityId}`);
    await desktop.getByTestId("input-treatment-deferred-date").waitFor();
    await desktop.getByTestId("input-treatment-deferred-date").click();
    const deferredDateDialog = desktop.getByRole("dialog", { name: "Selecionar data" });
    await deferredDateDialog.waitFor();
    const pickerDate = await desktop.evaluate(() => {
      const date = new Date();
      date.setDate(date.getDate() + 2);
      return { iso: date.toISOString().slice(0, 10), local: date.toLocaleDateString() };
    });
    await deferredDateDialog.locator(`[data-day="${pickerDate.local}"]`).click();
    await desktop
      .getByRole("checkbox", { name: "Revisei a situação atual desta tarefa." })
      .click();
    const deferButton = desktop.getByTestId("button-treatment-defer");
    check(await deferButton.isEnabled(), "Deferral stayed disabled after choosing a future date and confirming.");
    await deferButton.click();
    await desktop.getByText(/Adiada até/).first().waitFor();
    await desktop.reload();
    await desktop.getByText(/Adiada até/).first().waitFor();
    const deferredAfterSave = (await store.queryOwnerData(
      store.owner.id,
      "pessoal",
      { view: "treatmentQueue" },
    )) as TreatmentQueue;
    const savedDeferredItem = deferredAfterSave.items.find(
      (item) => item.task.id === deferredTask.receipt.entityId,
    );
    check(savedDeferredItem?.deferred, "The saved deferral did not persist after reload.");
    check(savedDeferredItem.deferredUntil > seedQueue.date, "The deferral date is not in the future.");
    check(savedDeferredItem.task.status === "open", "Deferral changed the task status.");
    check(savedDeferredItem.task.dueDate === seedQueue.date, "Deferral changed the task deadline.");

    await desktop.goto(`${baseUrl}/tratamento?id=${keepTask.receipt.entityId}`);
    await desktop
      .getByRole("checkbox", { name: "Revisei a situação atual desta tarefa." })
      .click();
    await desktop.getByTestId("button-treatment-keep-and-advance").click();
    await desktop.getByText("Decidida hoje", { exact: true }).waitFor();
    const keptQueue = (await store.queryOwnerData(
      store.owner.id,
      "pessoal",
      { view: "treatmentQueue" },
    )) as TreatmentQueue;
    const keptItem = keptQueue.items.find(
      (item) => item.task.id === keepTask.receipt.entityId,
    );
    check(keptItem?.decidedToday, "Keep-plan did not save a daily decision.");
    check(keptItem.task.status === "open", "Keep-plan changed the task status.");
    check(keptItem.task.dueDate === seedQueue.date, "Keep-plan changed the task deadline.");

    const ipadContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    await ipadContext.addCookies(await desktop.context().cookies(baseUrl));
    const ipad = await ipadContext.newPage();
    ipad.on("pageerror", (error: Error) => pageErrors.push(error.message));
    await ipad.addInitScript(() => localStorage.setItem("imperador.scope", "pessoal"));
    await ipad.goto(`${baseUrl}/tratamento?id=${executionTask.receipt.entityId}`);
    await ipad.getByTestId("filter-treatment-execution").waitFor();
    await ipad.getByTestId("filter-treatment-execution").click();
    await ipad.getByText("Planejada para hoje; execute pelo fluxo da tarefa").waitFor();
    await checkNoOverflow(ipad, "Tratamento iPad");
    await ipad.goto(`${baseUrl}/tratamento?id=${deferredTask.receipt.entityId}`);
    await ipad.getByTestId("input-treatment-deferred-date").waitFor();
    await ipad.getByText(/Adiada até/).first().waitFor();
    await checkNoOverflow(ipad, "Retorno adiado iPad");
    await ipadContext.close();

    assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
    console.log("Daily treatment passed on desktop and iPad: execution, keep-plan, deferral, reload, and no task mutation.");
    throw treatmentOnlyDone;
  }

  // Estudos: matéria, cronograma e bloco planejado.
  await openTestPage(desktop, "/estudos", "Estudos");
  await checkNoOverflow(desktop, "Estudos desktop");
  await desktop.getByTestId("button-new-subject").click();
  await desktop.getByTestId("input-subject-name").fill("Matéria E2E");
  await desktop.getByTestId("button-submit-subject").click();
  const studySubject = (await store.getState(store.owner.id, "pessoal")).subjects.find(
    (subject) => subject.name === "Matéria E2E",
  );
  check(studySubject, "The study subject for the midnight test was not found.");
  const settingsBeforeMidnightTest = (await store.queryOwnerData(
    store.owner.id,
    "pessoal",
    { view: "settings" },
  )) as {
    displayName: string;
    timeZone: string;
    hideFinanceValues: boolean;
    version: number;
  };
  const previousClockOffset = simulatedClockOffsetMs;
  let settingsVersion = settingsBeforeMidnightTest.version;
  for (const timeZone of ["America/New_York", "Asia/Tokyo"]) {
    await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "settings.update",
        scope: "pessoal",
        expectedVersion: settingsVersion,
        displayName: settingsBeforeMidnightTest.displayName,
        timeZone,
        hideFinanceValues: settingsBeforeMidnightTest.hideFinanceValues,
      },
    });
    settingsVersion += 1;
    assert.equal(
      (await store.getEffectiveTimeZone(store.owner.id)).effective,
      timeZone,
      `The study calendar test did not use the configured ${timeZone} time zone.`,
    );

    const midnight = nextLocalMidnight(timeZone);
    const startedAt = midnight - 10 * 60_000;
    const firstDay = dateInTimeZone(startedAt, timeZone);
    const secondDay = dateInTimeZone(midnight + 1, timeZone);
    simulatedClockInstant = startedAt;
    const started = await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "studySession.start",
        scope: "pessoal",
        subjectId: studySubject.id,
        taskId: null,
        blockId: null,
        referenceId: null,
        topic: "Sessão de virada",
      },
    });
    const sessionId = started.receipt.entityId;

    simulatedClockInstant = midnight;
    await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "studySession.heartbeat",
        scope: "pessoal",
        id: sessionId,
        expectedVersion: 1,
      },
    });
    simulatedClockInstant = midnight + 10 * 60_000;
    await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "studySession.finish",
        scope: "pessoal",
        id: sessionId,
        expectedVersion: 2,
        note: "",
      },
    });
    simulatedClockInstant = undefined;
    const completed = await readStudySession(desktop, sessionId);
    assert.equal(completed.effectiveSeconds, 20 * 60);

    const calendar = await store.getCalendar(
      store.owner.id,
      "pessoal",
      firstDay,
      secondDay,
    );
    const sessionDays = calendar.items
      .filter((item) => item.sourceType === "study_session" && item.sourceId === sessionId)
      .sort((a, b) => a.date.localeCompare(b.date));
    assert.deepEqual(
      sessionDays.map((item) => ({ date: item.date, minutes: item.minutes })),
      [
        { date: firstDay, minutes: 10 },
        { date: secondDay, minutes: 10 },
      ],
      `The completed session was not split at local midnight in ${timeZone}.`,
    );
    assert.equal(
      sessionDays.reduce((total, item) => total + (item.minutes ?? 0), 0),
      Math.round(completed.effectiveSeconds / 60),
      `Daily calendar totals changed the completed session's duration in ${timeZone}.`,
    );
  }
  simulatedClockInstant = undefined;
  simulatedClockOffsetMs = previousClockOffset;
  await store.execute(store.owner.id, {
    operationId: randomUUID(),
    command: {
      type: "settings.update",
      scope: "pessoal",
      expectedVersion: settingsVersion,
      displayName: settingsBeforeMidnightTest.displayName,
      timeZone: settingsBeforeMidnightTest.timeZone,
      hideFinanceValues: settingsBeforeMidnightTest.hideFinanceValues,
    },
  });
  await desktop.getByTestId("button-new-curriculum").click();
  const curriculumDialog = desktop.getByRole("dialog");
  await curriculumDialog.getByLabel(/Título do cronograma/).fill("Cronograma E2E");
  await curriculumDialog
    .getByLabel(/Aulas e assuntos/)
    .fill("Atividade E2E\nAtividade futura E2E");
  await desktop.getByTestId("button-submit-curriculum").click();
  await desktop.getByTestId("tab-advanced").click();
  await desktop.getByRole("button", { name: "Nova trilha" }).click();
  await exerciseVisibleCheckboxes(desktop, "Trilhas de estudos desktop", "keyboard");
  await desktop.getByRole("button", { name: "Cancelar" }).last().click();
  await desktop.getByTestId("tab-schedules").click();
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
  await exerciseVisibleCheckboxes(desktop, "Resultado do estudo desktop", "keyboard");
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
  await exerciseVisibleCheckboxes(desktop, "Revisão semanal desktop", "keyboard");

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
  await choose(desktop, "select-settle-account", "Conta E2E · BRL");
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

  await desktop.getByTestId("button-new-category").click();
  await desktop.getByTestId("input-finance-name").fill("Receitas E2E");
  await choose(desktop, "select-category-nature", "Receita");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Income category");

  await desktop.getByTestId("button-new-account").click();
  await desktop.getByTestId("input-finance-name").fill("Conta E2E secundária");
  await desktop.getByTestId("input-account-institution").fill("Banco E2E");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Second account");

  await desktop.getByTestId("button-new-obligation").click();
  await desktop.getByTestId("button-direction-receive").click();
  await desktop.getByTestId("input-obligation-description").fill("Receita E2E");
  await desktop.getByTestId("input-obligation-amount").fill("75,25");
  await choose(desktop, "select-obligation-category", "Receitas E2E");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Income obligation");
  const incomeRow = desktop
    .locator('[data-testid^="row-obligation-"]')
    .filter({ hasText: "Receita E2E" });
  await incomeRow.waitFor();
  const incomeTestId = await incomeRow.getAttribute("data-testid");
  check(incomeTestId, "The income obligation has no stable test identifier.");
  const incomeId = incomeTestId.replace("row-obligation-", "");
  await desktop.getByTestId(`button-settle-${incomeId}`).click();
  await choose(desktop, "select-settle-account", "Conta E2E secundária · BRL");
  await desktop.getByTestId("button-submit-finance").click();
  await waitForDialogClose(desktop, "Income settlement");

  const initialCashflow = (await store.queryFinance(store.owner.id, "pessoal", {
    view: "cashflow",
    currency: "BRL",
  })) as FinanceCashflow;
  const financeBook = (await store.queryFinance(store.owner.id, "pessoal", {
    view: "book",
  })) as FinanceBook;
  const expenseCategory = financeBook.categories.find(
    (category) => category.name === "Despesas E2E",
  );
  const incomeCategory = financeBook.categories.find(
    (category) => category.name === "Receitas E2E",
  );
  check(expenseCategory, "The disposable expense category was not found.");
  check(incomeCategory, "The disposable income category was not found.");
  const reversalAccount = await store.execute(store.owner.id, {
    command: {
      type: "financeAccount.create",
      scope: "pessoal",
      name: "Estorno E2E",
      institution: "Teste descartável",
      nickname: "",
      kind: "checking",
      currency: "BRL",
      openingCents: 0,
      openingDate: initialCashflow.today,
    },
    operationId: randomUUID(),
  });
  const settledExpense = await store.execute(store.owner.id, {
    command: {
      type: "financeObligation.create",
      scope: "pessoal",
      direction: "pay",
      description: "Despesa de estorno E2E",
      amountCents: 4321,
      currency: "BRL",
      dueDate: initialCashflow.today,
      competence: null,
      categoryId: expenseCategory.id,
      projectIds: [],
    },
    operationId: randomUUID(),
  });
  const settledIncome = await store.execute(store.owner.id, {
    command: {
      type: "financeObligation.create",
      scope: "pessoal",
      direction: "receive",
      description: "Receita preservada E2E",
      amountCents: 7525,
      currency: "BRL",
      dueDate: initialCashflow.today,
      competence: null,
      categoryId: incomeCategory.id,
      projectIds: [],
    },
    operationId: randomUUID(),
  });
  const expenseSettlement = await store.execute(store.owner.id, {
    command: {
      type: "financeSettlement.record",
      scope: "pessoal",
      obligationId: settledExpense.receipt.entityId,
      accountId: reversalAccount.receipt.entityId,
      date: initialCashflow.today,
      amountCents: 4321,
      expectedVersion: 1,
    },
    operationId: randomUUID(),
  });
  await store.execute(store.owner.id, {
    command: {
      type: "financeSettlement.record",
      scope: "pessoal",
      obligationId: settledIncome.receipt.entityId,
      accountId: reversalAccount.receipt.entityId,
      date: initialCashflow.today,
      amountCents: 7525,
      expectedVersion: 1,
    },
    operationId: randomUUID(),
  });
  const beforeReversal = (await store.queryFinance(store.owner.id, "pessoal", {
    view: "cashflow",
    currency: "BRL",
    accountId: reversalAccount.receipt.entityId,
  })) as FinanceCashflow;
  assert.equal(beforeReversal.accounts[0].realizedInCents, 7525);
  assert.equal(beforeReversal.accounts[0].realizedOutCents, 4321);
  await store.execute(store.owner.id, {
    command: {
      type: "financeMovement.reverse",
      scope: "pessoal",
      movementId: expenseSettlement.receipt.entityId,
      date: initialCashflow.today,
      reason: "Teste descartável do total realizado",
    },
    operationId: randomUUID(),
  });
  const afterReversal = (await store.queryFinance(store.owner.id, "pessoal", {
    view: "cashflow",
    currency: "BRL",
    accountId: reversalAccount.receipt.entityId,
  })) as FinanceCashflow;
  assert.equal(afterReversal.accounts[0].realizedInCents, 7525);
  assert.equal(afterReversal.accounts[0].realizedOutCents, 0);

  const transferSource = await store.execute(store.owner.id, {
    command: {
      type: "financeAccount.create",
      scope: "pessoal",
      name: "Transferência E2E origem",
      institution: "Teste descartável",
      nickname: "",
      kind: "checking",
      currency: "BRL",
      openingCents: 0,
      openingDate: initialCashflow.today,
    },
    operationId: randomUUID(),
  });
  const transferDestination = await store.execute(store.owner.id, {
    command: {
      type: "financeAccount.create",
      scope: "pessoal",
      name: "Transferência E2E destino",
      institution: "Teste descartável",
      nickname: "",
      kind: "checking",
      currency: "BRL",
      openingCents: 0,
      openingDate: initialCashflow.today,
    },
    operationId: randomUUID(),
  });
  await store.execute(store.owner.id, {
    command: {
      type: "financeTransfer.record",
      scope: "pessoal",
      fromAccountId: transferSource.receipt.entityId,
      toAccountId: transferDestination.receipt.entityId,
      date: initialCashflow.today,
      amountCents: 4321,
      description: "Transferência E2E descartável",
    },
    operationId: randomUUID(),
  });

  await desktop.reload();
  await desktop.getByRole("heading", { name: "Financeiro", exact: true }).waitFor();
  await desktop.getByTestId("tab-finance-cashflow").click();
  await desktop.getByTestId("finance-cashflow-chart").waitFor();

  const accountFilter = desktop
    .getByText("Conta do fluxo", { exact: true })
    .locator("..")
    .locator('button[aria-haspopup="listbox"]');
  const firstAccountResponse = waitForCashflowResponse(
    desktop,
    "first account filter",
    (url) => url.searchParams.get("accountId") !== null,
  );
  await accountFilter.click();
  await desktop.getByRole("option", { name: "Conta E2E", exact: true }).click();
  const firstAccount = await firstAccountResponse;
  assert.equal(firstAccount.body.accounts.length, 1);
  assert.equal(firstAccount.body.accounts[0].accountName, "Conta E2E");
  assert.equal(firstAccount.body.accounts[0].realizedInCents, 0);
  assert.equal(firstAccount.body.accounts[0].realizedOutCents, 12550);
  await assertCashflowTooltip(
    desktop,
    "Conta E2E",
    "Saídas",
    "125[,.]5",
    firstAccount.body.accounts[0],
  );

  const secondAccountResponse = waitForCashflowResponse(
    desktop,
    "second account filter",
    (url) => url.searchParams.get("accountId") !== null,
  );
  await accountFilter.click();
  await desktop
    .getByRole("option", { name: "Conta E2E secundária", exact: true })
    .click();
  const secondAccount = await secondAccountResponse;
  assert.equal(secondAccount.body.accounts.length, 1);
  assert.equal(secondAccount.body.accounts[0].accountName, "Conta E2E secundária");
  assert.equal(secondAccount.body.accounts[0].realizedInCents, 7525);
  assert.equal(secondAccount.body.accounts[0].realizedOutCents, 0);
  await assertCashflowTooltip(
    desktop,
    "Conta E2E secundária",
    "Entradas",
    "75[,.]25",
    secondAccount.body.accounts[0],
  );
  await assertKeyboardCashflowTooltip(desktop, "Conta E2E secundária");
  const currentMonthTicks = await cashflowAxisTicks(desktop);

  const picker = desktop.getByTestId("select-finance-month");
  await picker.click();
  const cashflowMonthDialog = desktop.getByRole("dialog", {
    name: "Selecionar mês",
  });
  const selectedMonth = cashflowMonthDialog.locator(
    'button[aria-pressed="true"]',
  );
  const selectedLabel = await selectedMonth.getAttribute("aria-label");
  check(selectedLabel, "The month picker has no selected month label.");
  const currentYear = Number(selectedLabel.match(/\d{4}$/)?.[0]);
  const monthIndex = await selectedMonth.evaluate((element: HTMLElement) =>
    Array.from(element.parentElement!.querySelectorAll("button")).indexOf(
      element,
    ),
  );
  const previousYearMonth = `${currentYear - 1}-${String(monthIndex + 1).padStart(2, "0")}`;
  const previousMonthResponse = waitForCashflowResponse(
    desktop,
    "previous month filter",
    (url) => url.searchParams.get("month") === previousYearMonth,
  );
  await cashflowMonthDialog
    .getByRole("button", { name: "Ano anterior" })
    .click();
  await cashflowMonthDialog
    .locator(".grid.grid-cols-3 button")
    .nth(monthIndex)
    .click();
  const previousMonth = await previousMonthResponse;
  assert.equal(previousMonth.url.searchParams.get("accountId"), secondAccount.url.searchParams.get("accountId"));
  assert.equal(previousMonth.body.accounts.length, 1);
  assert.equal(previousMonth.body.accounts[0].realizedInCents, 0);
  assert.equal(previousMonth.body.accounts[0].realizedOutCents, 0);
  await desktop.waitForFunction(
    (currentTicks: string[]) => {
      const ticks = Array.from(
        document.querySelectorAll(
          '[data-testid="finance-cashflow-chart"] .recharts-yAxis .recharts-cartesian-axis-tick-value',
        ),
      ).map((tick) => tick.textContent ?? "");
      return JSON.stringify(ticks) !== JSON.stringify(currentTicks);
    },
    currentMonthTicks,
  );
  const previousMonthTicks = await cashflowAxisTicks(desktop);
  assert.notDeepEqual(previousMonthTicks, currentMonthTicks);

  await picker.click();
  const restoreMonthDialog = desktop.getByRole("dialog", {
    name: "Selecionar mês",
  });
  await restoreMonthDialog.getByRole("button", { name: "Próximo ano" }).click();
  await restoreMonthDialog.locator(".grid.grid-cols-3 button").nth(monthIndex).click();
  await desktop.waitForFunction(
    (expectedTicks: string[]) => {
      const ticks = Array.from(
        document.querySelectorAll(
          '[data-testid="finance-cashflow-chart"] .recharts-yAxis .recharts-cartesian-axis-tick-value',
        ),
      ).map((tick) => tick.textContent ?? "");
      return JSON.stringify(ticks) === JSON.stringify(expectedTicks);
    },
    currentMonthTicks,
  );

  const transferSourceResponse = waitForCashflowResponse(
    desktop,
    "transfer source account filter",
    (url) => url.searchParams.get("accountId") === transferSource.receipt.entityId,
  );
  await accountFilter.click();
  await desktop
    .getByRole("option", { name: "Transferência E2E origem", exact: true })
    .click();
  const transferSourceCashflow = await transferSourceResponse;
  assert.equal(transferSourceCashflow.body.accounts.length, 1);
  assert.equal(transferSourceCashflow.body.accounts[0].realizedInCents, 0);
  assert.equal(transferSourceCashflow.body.accounts[0].realizedOutCents, 0);
  assert.equal(transferSourceCashflow.body.accounts[0].transferInCents, 0);
  assert.equal(transferSourceCashflow.body.accounts[0].transferOutCents, 4321);
  await assertCashflowHasNoNonzeroBars(
    desktop,
    transferSourceCashflow.body.accounts[0],
  );

  const transferDestinationResponse = waitForCashflowResponse(
    desktop,
    "transfer destination account filter",
    (url) => url.searchParams.get("accountId") === transferDestination.receipt.entityId,
  );
  await accountFilter.click();
  await desktop
    .getByRole("option", { name: "Transferência E2E destino", exact: true })
    .click();
  const transferDestinationCashflow = await transferDestinationResponse;
  assert.equal(transferDestinationCashflow.body.accounts.length, 1);
  assert.equal(transferDestinationCashflow.body.accounts[0].realizedInCents, 0);
  assert.equal(transferDestinationCashflow.body.accounts[0].realizedOutCents, 0);
  assert.equal(transferDestinationCashflow.body.accounts[0].transferInCents, 4321);
  assert.equal(transferDestinationCashflow.body.accounts[0].transferOutCents, 0);
  await assertCashflowHasNoNonzeroBars(
    desktop,
    transferDestinationCashflow.body.accounts[0],
  );

  const reversalAccountResponse = waitForCashflowResponse(
    desktop,
    "reversed movement account filter",
    (url) =>
      url.searchParams.get("accountId") === reversalAccount.receipt.entityId,
  );
  await accountFilter.click();
  await desktop.getByRole("option", { name: "Estorno E2E", exact: true }).click();
  const reversalAccountCashflow = await reversalAccountResponse;
  assert.equal(reversalAccountCashflow.body.accounts.length, 1);
  assert.equal(reversalAccountCashflow.body.accounts[0].realizedInCents, 7525);
  assert.equal(reversalAccountCashflow.body.accounts[0].realizedOutCents, 0);
  await assertCashflowTooltip(
    desktop,
    "Estorno E2E",
    "Entradas",
    "75[,.]25",
    reversalAccountCashflow.body.accounts[0],
  );

  await accountFilter.click();
  await desktop
    .getByRole("option", { name: "Conta E2E secundária", exact: true })
    .click();
  await desktop
    .getByTestId("finance-cashflow-chart")
    .getByText("Conta E2E secundária", { exact: true })
    .waitFor();

  await choose(desktop, "select-finance-currency", "USD");
  await desktop.getByTestId("finance-cashflow-chart").waitFor({
    state: "detached",
  });
  await desktop.getByText("Sem conta nesta moeda", { exact: true }).waitFor();

  await choose(desktop, "select-finance-currency", "BRL");
  const restoredChart = desktop.getByTestId("finance-cashflow-chart");
  await restoredChart.waitFor();
  await restoredChart.getByText("Conta E2E secundária", { exact: true }).waitFor();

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
  await choose(desktop, "select-import-account", "Conta E2E · BRL");
  await desktop.getByLabel("Nome do arquivo").fill("extrato-e2e.csv");
  await desktop.getByTestId("input-finance-import-text").fill(
    "data;descricao;valor\n14/12/2026;Movimento E2E;-12,34",
  );
  await desktop.getByTestId("finance-import-mapping").locator("summary").click();
  await exerciseVisibleCheckboxes(desktop, "Mapeamento de importação desktop", "keyboard", 2);
  await desktop.getByTestId("button-preview-finance-import").click();
  await desktop.getByTestId("finance-import-preview").waitFor();
  await checkNoOverflow(desktop, "Prévia de importação desktop");
  await exerciseVisibleCheckboxes(desktop, "Importação financeira desktop", "keyboard", 1);

  // Foco: todos os modos, início/pausa/retomada/encerramento e gráfico semanal.
  await openTestPage(desktop, "/foco", "Foco e Lazer");
  await checkNoOverflow(desktop, "Foco desktop");
  await desktop.getByTestId("button-activity-study").click();
  await choose(desktop, "select-focus-subject", "Matéria E2E");
  await choose(desktop, "select-focus-study-topic", /Atividade E2E/);
  await desktop.getByTestId("button-start-study").click();
  await desktop.waitForTimeout(2200);
  const liveStudy = await desktop.evaluate(async () => {
    const response = await fetch("/api/v1/focus/active?scope=pessoal");
    if (!response.ok) throw new Error("Could not read active focus state.");
    const active = await response.json();
    if (!active.study?.id) throw new Error("Study timer was not active.");
    return active.study;
  });
  // Simulate a suspended tab by advancing server time without delivering a pulse.
  simulatedClockOffsetMs += 5 * 60_000;
  const clockBeforeReload = clockSeconds(
    await desktop.getByTestId("text-study-clock").innerText(),
  );
  await desktop.reload();
  await desktop.getByRole("heading", { name: "Foco e Lazer", exact: true }).waitFor();
  await desktop.getByTestId("button-study-pause-resume").waitFor();
  const restoredStudy = await readStudySession(desktop, liveStudy.id);
  assert.equal(restoredStudy.status, "active", "Reload lost the active study session.");
  const clockAfterReload = clockSeconds(
    await desktop.getByTestId("text-study-clock").innerText(),
  );
  assert.ok(
    clockAfterReload >= clockBeforeReload,
    `Study time went backwards after reload (${clockBeforeReload} -> ${clockAfterReload}).`,
  );
  assert.ok(
    clockAfterReload >= clockBeforeReload + 5 * 60 - 1,
    `A legitimate hidden-tab interval was not counted (${clockBeforeReload} -> ${clockAfterReload}).`,
  );

  await desktop.context().setOffline(true);
  await desktop.waitForTimeout(1800);
  const activeRefresh = desktop.waitForResponse(
    (response: any) =>
      response.url().includes("/api/v1/focus/active?scope=pessoal") &&
      response.ok(),
    { timeout: 8000 },
  );
  await desktop.context().setOffline(false);
  await activeRefresh;
  const clockAfterReconnect = clockSeconds(
    await desktop.getByTestId("text-study-clock").innerText(),
  );
  assert.ok(
    clockAfterReconnect >= clockAfterReload,
    "Study time disappeared after reconnecting.",
  );
  await desktop.getByTestId("button-study-pause-resume").click();
  await desktop.getByRole("button", { name: "Retomar" }).waitFor();
  const pausedStudy = await readStudySession(desktop, liveStudy.id);
  assert.equal(pausedStudy.status, "paused", "The session did not pause after reconnect.");
  assert.equal(
    pausedStudy.measuredSeconds,
    Math.floor(
      (Date.parse(pausedStudy.pausedAt) - Date.parse(pausedStudy.startedAt)) /
        1000,
    ),
    "Study time before and during the hidden-tab interval was lost or duplicated.",
  );
  await desktop.getByTestId("button-study-pause-resume").click();
  const studyToggle = desktop.getByTestId("button-study-pause-resume");
  await studyToggle.waitFor();
  assert.match(await studyToggle.innerText(), /Pausar/);
  await desktop.waitForTimeout(1600);
  const beforeLongGap = await readStudySession(desktop, liveStudy.id);
  simulatedClockOffsetMs += 21 * 60_000;
  await store.execute(store.owner.id, {
    operationId: randomUUID(),
    command: {
      type: "studySession.heartbeat",
      scope: "pessoal",
      id: liveStudy.id,
      expectedVersion: beforeLongGap.version,
    },
  });
  await desktop.reload();
  await desktop.getByRole("heading", { name: "Foco e Lazer", exact: true }).waitFor();
  await desktop.getByText("Intervalo a confirmar", { exact: true }).waitFor();
  const uncertainStudy = await readStudySession(desktop, liveStudy.id);
  assert.equal(
    uncertainStudy.status,
    "recovery_required",
    "A genuinely long gap did not require recovery.",
  );
  await desktop.getByLabel("Segundos confirmados").fill("30");
  await desktop.getByRole("button", { name: "Confirmar tempo" }).click();
  await desktop.getByRole("button", { name: "Retomar" }).waitFor();
  const confirmedStudy = await readStudySession(desktop, liveStudy.id);
  assert.equal(confirmedStudy.status, "paused");
  assert.equal(confirmedStudy.confirmedSeconds, 30);
  await desktop.getByTestId("button-study-pause-resume").click();
  await desktop.getByTestId("button-study-pause-resume").waitFor();
  const clockAfterResume = clockSeconds(
    await desktop.getByTestId("text-study-clock").innerText(),
  );
  assert.ok(
    clockAfterResume > clockAfterReconnect,
    "Study time did not resume after the network interruption.",
  );
  await desktop.getByTestId("button-study-finish").click();
  const focusResultDialog = desktop.getByRole("dialog");
  const focusResultSelect = focusResultDialog.locator('button[aria-haspopup="listbox"]').first();
  await focusResultSelect.click();
  await desktop.getByRole("option", { name: "Atividade realizada" }).click();
  await exerciseVisibleCheckboxes(desktop, "Resultado do Foco desktop", "keyboard");
  await focusResultSelect.click();
  await desktop.getByRole("option", { name: "Somente encerrar o tempo" }).click();
  await desktop.getByTestId("button-save-study-result").click();
  await waitForDialogClose(desktop, "Study timer result");
  const finishedStudy = await readStudySession(desktop, liveStudy.id);
  assert.equal(finishedStudy.status, "completed");
  assert.equal(
    finishedStudy.effectiveSeconds,
    finishedStudy.measuredSeconds + finishedStudy.confirmedSeconds,
    "Study time was counted more than once or disappeared.",
  );
  assert.equal(
    finishedStudy.confirmedSeconds,
    30,
    "The uncertain interval must include only the time explicitly confirmed.",
  );
  const wallSeconds = Math.floor(
    (Date.parse(finishedStudy.finishedAt) - Date.parse(finishedStudy.startedAt)) /
      1000,
  );
  assert.ok(
    finishedStudy.effectiveSeconds <= wallSeconds + 1,
    `Study time exceeded the elapsed session (${finishedStudy.effectiveSeconds}s vs ${wallSeconds}s).`,
  );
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

  // Tarefas, calendário, configurações e desenvolvimento de projeto.
  await testTaskFormPreservesCheckboxes(desktop);

  await openTestPage(desktop, "/calendario", "Calendário");
  await desktop.getByTestId("button-new-event").click();
  const eventDialog = desktop.getByRole("dialog");
  await eventDialog.waitFor();
  await exerciseVisibleCheckboxes(desktop, "Novo compromisso desktop", "keyboard");
  await eventDialog.getByTestId("input-event-title").fill("Compromisso E2E");
  await eventDialog.getByRole("button", { name: "Conferir alteração" }).click();
  await eventDialog.getByRole("button", { name: "Atualizar prévia" }).waitFor();
  await exerciseVisibleCheckboxes(desktop, "Prévia de calendário desktop", "keyboard");
  await eventDialog.getByRole("button", { name: "Cancelar" }).last().click();

  await openTestPage(desktop, "/configuracoes", "Configurações");
  await desktop.getByTestId("checkbox-hide-finance").waitFor();
  await exerciseVisibleCheckboxes(desktop, "Preferências desktop", "keyboard");
  await desktop.getByTestId("settings-admin").locator("button").first().click();
  await exerciseVisibleCheckboxes(desktop, "Administração desktop", "keyboard", 2);

  await openTestPage(desktop, "/estudos", "Estudos");
  await desktop.getByTestId("tab-subjects").click();
  const deleteSubjectButton = desktop.locator('[data-testid^="button-delete-subject-"]').first();
  if ((await deleteSubjectButton.count()) > 0) {
    await deleteSubjectButton.click();
    await desktop.getByRole("dialog").waitFor();
    await exerciseVisibleCheckboxes(desktop, "Impacto da exclusão em Estudos desktop", "keyboard");
    await desktop.keyboard.press("Escape");
  }

  const developmentProject = await store.execute(store.owner.id, {
    command: {
      type: "project.create",
      scope: "pessoal",
      name: "Projeto E2E para caixas de seleção",
      outcome: "Validar controles acessíveis",
      details: {
        description: "",
        criteria: "",
        lifecycle: "planned",
        targetPrecision: "none",
        targetValue: null,
      },
    },
    operationId: randomUUID(),
  });
  const developmentProjectId = developmentProject.receipt.entityId;
  const today = new Date().toISOString().slice(0, 10);
  for (const title of ["Etapa E2E Alfa", "Etapa E2E Beta"]) {
    await store.execute(store.owner.id, {
      command: {
        type: "task.create",
        scope: "pessoal",
        projectId: developmentProjectId,
        title,
        dueDate: today,
        priority: "normal",
      },
      operationId: randomUUID(),
    });
  }
  const planningTask = await store.execute(store.owner.id, {
    command: {
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Tarefa E2E para replanejamento",
      dueDate: today,
      priority: "normal",
    },
    operationId: randomUUID(),
  });
  await desktop.goto(`${baseUrl}/projetos/${developmentProjectId}/desenvolvimento`);
  await desktop
    .getByRole("heading", { name: "Projeto E2E para caixas de seleção", exact: true })
    .waitFor();
  await desktop.getByRole("button", { name: "Contexto MCP" }).click();
  await exerciseVisibleCheckboxes(desktop, "Contexto MCP do projeto desktop", "keyboard");
  await desktop.getByRole("button", { name: "Revisar acesso técnico" }).click();
  await desktop.getByRole("dialog").waitFor();
  await exerciseVisibleCheckboxes(desktop, "Acesso técnico do projeto desktop", "keyboard", 2);
  await desktop.keyboard.press("Escape");

  const longProjectName =
    "Sistema Imperador — desenvolvimento integrado e autorização de estudos";
  const longProject = await store.execute(store.owner.id, {
    command: {
      type: "project.create",
      scope: "pessoal",
      name: longProjectName,
      outcome: "Validar quebra de linha do título no card",
      details: {
        description: "",
        criteria: "",
        lifecycle: "active",
        targetPrecision: "none",
        targetValue: null,
      },
    },
    operationId: randomUUID(),
  });
  await desktop.goto(`${baseUrl}/projetos`);
  await desktop.getByRole("heading", { name: "Projetos", exact: true }).waitFor();
  const longProjectCard = desktop.getByTestId(
    `card-project-${longProject.receipt.entityId}`,
  );
  await longProjectCard.waitFor();
  const cardTitleLayout = await longProjectCard.evaluate((card, expectedName) => {
    const title = Array.from(card.querySelectorAll("span")).find(
      (element) => element.textContent?.trim() === expectedName,
    );
    const status = Array.from(card.querySelectorAll("*")).find(
      (element) => element.textContent?.trim() === "Ativo",
    );
    if (!title || !status)
      return {
        text: card.innerText,
        spans: Array.from(card.querySelectorAll("span")).map((element) =>
          element.textContent?.trim(),
        ),
      };
    const range = document.createRange();
    range.selectNodeContents(title);
    const titleRects = Array.from(range.getClientRects());
    const statusRect = status.getBoundingClientRect();
    return {
      whiteSpace: getComputedStyle(title).whiteSpace,
      overlapsStatus: titleRects.some(
        (rect) =>
          rect.top < statusRect.bottom &&
          rect.bottom > statusRect.top &&
          rect.right > statusRect.left &&
          rect.left < statusRect.right,
      ),
    };
  }, longProjectName);
  check(
    cardTitleLayout?.whiteSpace === "normal" &&
      !cardTitleLayout.overlapsStatus,
    `Long project title overlaps its status badge: ${JSON.stringify(cardTitleLayout)}`,
  );
  await desktop.getByTestId("button-new-project").click();
  const createProjectDialog = desktop.getByRole("dialog", { name: "Criar projeto" });
  await createProjectDialog.getByRole("button", { name: "Editor completo" }).click();
  await choose(desktop, "select-project-target-precision", "Mês / Ano");
  const monthTrigger = desktop.getByTestId("input-project-target");
  await monthTrigger.focus();
  await desktop.keyboard.press("Enter");
  const monthDialog = desktop.getByRole("dialog", { name: "Selecionar mês" });
  await monthDialog.waitFor();
  await desktop.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Ano anterior",
  );
  const initialYear = Number(await monthDialog.locator("strong").innerText());
  await desktop.keyboard.press("Space");
  check(
    Number(await monthDialog.locator("strong").innerText()) === initialYear - 1,
    "Space did not navigate to the previous year.",
  );
  await desktop.keyboard.press("Tab");
  check(
    await desktop.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Próximo ano",
    "Keyboard focus did not reach next-year navigation.",
  );
  await desktop.keyboard.press("Enter");
  check(
    Number(await monthDialog.locator("strong").innerText()) === initialYear,
    "Enter did not navigate to the next year.",
  );
  await desktop.keyboard.press("Tab");
  const reachableMonths: string[] = [];
  for (let index = 0; index < 12; index += 1) {
    const label = await desktop.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
    check(label.length > 0, `Month ${index + 1} had no accessible name.`);
    reachableMonths.push(label);
    if (index < 11) await desktop.keyboard.press("Tab");
  }
  check(
    new Set(reachableMonths).size === 12,
    `Keyboard navigation did not reach all 12 distinct months: ${reachableMonths.join(", ")}`,
  );
  await desktop.keyboard.press("Escape");
  await monthDialog.waitFor({ state: "hidden" });
  await desktop.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "input-project-target",
  );
  check(
    await desktop.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "input-project-target",
    "Escape did not return focus to the month trigger inside the project dialog.",
  );
  check(
    await createProjectDialog.isVisible(),
    "Escape closed the project dialog while dismissing the month picker.",
  );
  await desktop.keyboard.press("Enter");
  await monthDialog.waitFor();
  await desktop.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Ano anterior",
  );
  await desktop.keyboard.press("Tab");
  await desktop.keyboard.press("Tab");
  for (let index = 0; index < 4; index += 1) await desktop.keyboard.press("Tab");
  const monthToSelect = await desktop.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
  await desktop.keyboard.press("Space");
  await monthDialog.waitFor({ state: "hidden" });
  check(
    await desktop.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "input-project-target",
    "Selecting a month did not return focus to its trigger.",
  );
  const expectedMonth = monthToSelect.replace(
    /^([a-z]{3}) (\d{4})$/,
    (_, month: string, year: string) =>
      `${month[0].toUpperCase()}${month.slice(1)}/${year}`,
  );
  check(
    (await monthTrigger.innerText()).includes(expectedMonth),
    `Space did not select the focused month (${monthToSelect}).`,
  );
  await desktop.keyboard.press("Enter");
  await monthDialog.waitFor();
  await desktop.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Ano anterior",
  );
  await desktop.keyboard.press("Tab");
  await desktop.keyboard.press("Tab");
  for (let index = 0; index < 12; index += 1) await desktop.keyboard.press("Tab");
  check(
    await desktop.evaluate(() => document.activeElement?.textContent?.trim()) === "Limpar",
    "Keyboard navigation did not reach the clear-month action.",
  );
  await desktop.keyboard.press("Enter");
  await monthDialog.waitFor({ state: "hidden" });
  const focusAfterClear = await desktop.evaluate(() => ({
    testId: document.activeElement?.getAttribute("data-testid"),
    label: document.activeElement?.getAttribute("aria-label"),
    text: document.activeElement?.textContent?.trim(),
    tag: document.activeElement?.tagName,
  }));
  check(
    focusAfterClear.testId === "input-project-target",
    `Clearing a month did not return focus to its trigger: ${JSON.stringify(focusAfterClear)}`,
  );
  check(
    (await monthTrigger.innerText()).includes("mm/aaaa"),
    "Enter did not clear the selected month.",
  );
  await createProjectDialog.getByRole("button", { name: "Cancelar" }).click();
  await desktop.getByTestId(`card-project-${developmentProjectId}`).click();
  await desktop.getByTestId("menu-project-actions").locator("summary").click();
  await desktop.getByRole("button", { name: "Salvar modelo" }).click();
  await desktop.getByRole("dialog").getByRole("button", { name: "Salvar modelo" }).click();
  await desktop.getByTestId("button-close-drawer").click();
  await desktop.getByTestId("button-project-templates").click();
  await desktop.getByRole("dialog").getByRole("button", { name: "Editar modelo" }).first().click();
  const desktopTemplateTasks = desktop.getByRole("dialog").locator("details");
  for (let index = 0; index < (await desktopTemplateTasks.count()); index += 1) {
    await desktopTemplateTasks.nth(index).locator("summary").click();
  }
  await exerciseVisibleCheckboxes(desktop, "Editor de modelo desktop", "keyboard", 2);
  await desktop.keyboard.press("Escape");

  await desktop.goto(`${baseUrl}/tratamento?id=${planningTask.receipt.entityId}`);
  await desktop
    .getByRole("heading", { name: "Tratamento diário", exact: true })
    .waitFor();
  await desktop.getByTestId("filter-treatment-execution").waitFor();
  await desktop.getByTestId("filter-treatment-returns").waitFor();
  await desktop.getByTestId("input-treatment-deferred-date").waitFor();
  await desktop.getByTestId("button-treatment-defer").waitFor();
  await desktop.getByTestId("filter-treatment-execution").click();
  check(
    (await desktop.getByTestId("filter-treatment-execution").getAttribute("aria-pressed")) === "true",
    "Desktop treatment execution filter did not activate.",
  );
  await desktop.getByTestId("filter-treatment-decide").click();
  await checkNoOverflow(desktop, "Tratamento desktop");
  await desktop.getByTestId("button-treatment-open-queue").click();
  await desktop
    .getByRole("button")
    .filter({ hasText: "Tarefa E2E para replanejamento" })
    .first()
    .click();
  await desktop.getByTestId("treatment-pending-details").click();
  await desktop.getByTestId("input-treatment-new-checklist").waitFor();
  await desktop.getByText("Obrigatória", { exact: true }).waitFor();
  await exerciseVisibleCheckboxes(desktop, "Checklist de tratamento desktop", "keyboard", 0);

  await desktop.goto(baseUrl);
  await desktop.getByTestId("button-open-planning").waitFor();
  await desktop.getByTestId("button-open-planning").click();
  const planningDialog = desktop.getByRole("dialog");
  await planningDialog.getByRole("button", { name: "Replanejar tarefas" }).click();
  await exerciseVisibleCheckboxes(desktop, "Replanejamento desktop", "keyboard");
  await planningDialog.getByRole("button", { name: "Fechar", exact: true }).click();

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
    await exerciseVisibleCheckboxes(ipad, `${heading} iPad`, "touch", 0);
  }
  await openTestPage(ipad, "/estudos", "Estudos");
  await ipad.getByTestId("tab-advanced").click();
  await ipad.getByRole("button", { name: "Nova trilha" }).click();
  await exerciseVisibleCheckboxes(ipad, "Trilhas de estudos iPad", "touch");
  await ipad.getByRole("button", { name: "Cancelar" }).last().click();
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
  await ipad.getByTestId("button-activity-study").click();
  await choose(ipad, "select-focus-subject", "Matéria E2E");
  await choose(ipad, "select-focus-study-topic", /Atividade E2E/);
  await ipad.getByTestId("button-start-study").click();
  await ipad.waitForTimeout(1100);
  await ipad.getByTestId("button-study-finish").click();
  const ipadStudyResultDialog = ipad.getByRole("dialog");
  const ipadStudyResultSelect = ipadStudyResultDialog.locator('button[aria-haspopup="listbox"]').first();
  await ipadStudyResultSelect.click();
  await ipad.getByRole("option", { name: "Atividade realizada" }).click();
  await exerciseVisibleCheckboxes(ipad, "Resultado do Foco iPad", "touch");
  await ipadStudyResultSelect.click();
  await ipad.getByRole("option", { name: "Somente encerrar o tempo" }).click();
  await ipad.getByTestId("button-save-study-result").click();
  await waitForDialogClose(ipad, "iPad study timer result");

  await openTestPage(ipad, "/projetos/" + developmentProjectId + "/desenvolvimento", "Projeto E2E para caixas de seleção");
  await ipad.getByRole("button", { name: "Contexto MCP" }).click();
  await exerciseVisibleCheckboxes(ipad, "Contexto MCP do projeto iPad", "touch");
  await ipad.getByRole("button", { name: "Revisar acesso técnico" }).click();
  await exerciseVisibleCheckboxes(ipad, "Acesso técnico do projeto iPad", "touch", 2);
  await ipad.keyboard.press("Escape");

  await openTestPage(ipad, "/projetos", "Projetos");
  await ipad.getByTestId("button-project-templates").click();
  await ipad.getByRole("dialog").getByRole("button", { name: "Editar modelo" }).first().click();
  const ipadTemplateTasks = ipad.getByRole("dialog").locator("details");
  for (let index = 0; index < (await ipadTemplateTasks.count()); index += 1) {
    await ipadTemplateTasks.nth(index).locator("summary").click();
  }
  await exerciseVisibleCheckboxes(ipad, "Editor de modelo iPad", "touch", 2);
  await ipad.keyboard.press("Escape");

  await openTestPage(ipad, "/financeiro", "Financeiro");
  await ipad.getByTestId("tab-finance-imports").click();
  await choose(ipad, "select-import-account", "Conta E2E · BRL");
  await ipad.getByLabel("Nome do arquivo").fill("extrato-ipad-e2e.csv");
  await ipad.getByTestId("input-finance-import-text").fill(
    "data;descricao;valor\n14/12/2026;Movimento iPad E2E;-12,34",
  );
  await ipad.getByTestId("finance-import-mapping").locator("summary").click();
  await exerciseVisibleCheckboxes(ipad, "Mapeamento de importação iPad", "touch", 2);

  await ipad.goto(`${baseUrl}/tratamento?id=${planningTask.receipt.entityId}`);
  await ipad
    .getByRole("heading", { name: "Tratamento diário", exact: true })
    .waitFor();
  await ipad.getByTestId("filter-treatment-execution").waitFor();
  await ipad.getByTestId("filter-treatment-returns").waitFor();
  await ipad.getByTestId("input-treatment-deferred-date").waitFor();
  await ipad.getByTestId("button-treatment-defer").waitFor();
  await ipad.getByTestId("filter-treatment-execution").click();
  check(
    (await ipad.getByTestId("filter-treatment-execution").getAttribute("aria-pressed")) === "true",
    "iPad treatment execution filter did not activate.",
  );
  await ipad.getByTestId("filter-treatment-decide").click();
  await checkNoOverflow(ipad, "Tratamento diário iPad");
  await ipad.getByTestId("button-treatment-open-queue").click();
  await ipad
    .getByRole("button")
    .filter({ hasText: "Tarefa E2E para replanejamento" })
    .first()
    .click();
  await ipad.getByTestId("treatment-pending-details").click();
  await ipad.getByTestId("input-treatment-new-checklist").waitFor();
  await ipad.getByText("Obrigatória", { exact: true }).waitFor();
  await exerciseVisibleCheckboxes(ipad, "Checklist de tratamento iPad", "touch", 0);

  await ipad.goto(baseUrl);
  await ipad.getByTestId("button-open-planning").waitFor();
  await ipad.getByTestId("button-open-planning").click();
  const ipadPlanningDialog = ipad.getByRole("dialog");
  await ipadPlanningDialog.getByRole("button", { name: "Replanejar tarefas" }).click();
  await exerciseVisibleCheckboxes(ipad, "Replanejamento iPad", "touch");
  await ipadPlanningDialog.getByRole("button", { name: "Fechar", exact: true }).click();

  await openTestPage(ipad, "/tarefas", "Tarefas");
  await ipad.getByTestId("button-new-task").click();
  await ipad.getByRole("button", { name: "Editor completo" }).click();
  await ipad.getByRole("button", { name: "Adicionar item" }).click();
  await exerciseVisibleCheckboxes(ipad, "Nova tarefa iPad", "touch", 2);
  await ipad.getByRole("button", { name: "Cancelar" }).last().click();
  await openTestPage(ipad, "/calendario", "Calendário");
  await ipad.getByTestId("button-new-event").click();
  const ipadEventDialog = ipad.getByRole("dialog");
  await exerciseVisibleCheckboxes(ipad, "Novo compromisso iPad", "touch");
  await ipadEventDialog.getByTestId("input-event-title").fill("Compromisso iPad E2E");
  await ipadEventDialog.getByRole("button", { name: "Conferir alteração" }).click();
  await ipadEventDialog.getByRole("button", { name: "Atualizar prévia" }).waitFor();
  await exerciseVisibleCheckboxes(ipad, "Prévia de calendário iPad", "touch");
  await ipadEventDialog.getByRole("button", { name: "Cancelar" }).last().click();
  await openTestPage(ipad, "/configuracoes", "Configurações");
  await ipad.getByTestId("checkbox-hide-finance").waitFor();
  await exerciseVisibleCheckboxes(ipad, "Preferências iPad", "touch");
  await ipad.getByTestId("settings-admin").locator("button").first().click();
  await exerciseVisibleCheckboxes(ipad, "Administração iPad", "touch", 2);

  assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
  console.log(
    "Authenticated desktop and iPad flows passed, including checkbox mouse, keyboard, and touch checks.",
  );
} catch (error) {
  if (
    error !== taskValidationOnlyDone &&
    error !== treatmentOnlyDone &&
    error !== kanbanCountOnlyDone
  )
    throw error;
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
