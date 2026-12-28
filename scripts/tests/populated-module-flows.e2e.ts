import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { AddressInfo } from "node:net";
import { createMultiUserManager } from "../../artifacts/api-server/src/v1/multi-user";
import { createRequestHandler } from "../../artifacts/api-server/src/v1/app";
import { createStore } from "../../artifacts/api-server/src/v1/store";
import { exerciseVisibleCheckboxes } from "./checkbox-interactions";

const root = process.env.IMPERADOR_E2E_ROOT;
if (!root) throw new Error("Run this test with scripts/test-populated-module-flows.mjs.");

const tokenDocument = JSON.parse(
  await readFile(
    path.join(root, "artifacts/imperador-design-system/tokens.json"),
    "utf8",
  ),
) as {
  typography: {
    textStyles: Record<
      string,
      { $value?: { fontSize?: string } }
    >;
  };
};
const typographyLimits = Object.fromEntries(
  Object.entries(tokenDocument.typography.textStyles)
    .filter(([, token]) => token.$value?.fontSize)
    .map(([name, token]) => [
      name,
      Number.parseFloat(token.$value!.fontSize!) * 16,
    ]),
);

const requireCockpit = createRequire(
  path.join(root, "artifacts/imperador-cockpit/package.json"),
);
const { chromium } = requireCockpit("@playwright/test");
const viteModule = await import(
  pathToFileURL(requireCockpit.resolve("vite")).href
);
const tempDir = await mkdtemp(path.join(tmpdir(), "imperador-populated-flows-"));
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
let baseUrl = "";
const pageErrors: string[] = [];
const layoutScreenshotDir = process.env.IMPERADOR_LAYOUT_SCREENSHOT_DIR;
const layoutTheme = process.env.IMPERADOR_LAYOUT_THEME === "light"
  ? "light"
  : "dark";
const layoutOnlyDone = Symbol("layout-only-checks-complete");

function check(condition: unknown, message: string): asserts condition {
  assert.ok(condition, message);
}

async function checkNoOverflow(page: any, label: string) {
  const sizes = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    offenders: Array.from(document.querySelectorAll<HTMLElement>("body *"))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: typeof element.className === "string" ? element.className : "",
          text: (element.innerText ?? element.getAttribute("aria-label") ?? "")
            .trim()
            .slice(0, 80),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        };
      })
      .filter((element) => element.right > document.documentElement.clientWidth + 1)
      .slice(0, 8),
  }));
  assert.ok(
    sizes.document <= sizes.viewport + 1 && sizes.body <= sizes.viewport + 1,
    `${label} overflowed horizontally: ${JSON.stringify(sizes)}`,
  );
}

async function assertKeyboardFocusVisible(page: any, label: string) {
  const target = page
    .locator(
      "#main-content button:visible:not(:disabled), #main-content a:visible, #main-content input:visible:not(:disabled)",
    )
    .first();
  await target.waitFor({ state: "visible" });
  await target.focus();
  await page.keyboard.press("Tab");
  const focus = await page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) return null;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      isVisible: element.matches(":focus-visible"),
      hasIndicator:
        (style.outlineStyle !== "none" && style.outlineWidth !== "0px") ||
        style.boxShadow !== "none",
      left: rect.left,
      right: rect.right,
      viewport: document.documentElement.clientWidth,
      text: element.innerText?.trim() || element.getAttribute("aria-label") || "",
    };
  });
  assert.ok(focus, `${label}: keyboard focus left the document.`);
  assert.ok(
    focus.isVisible && focus.hasIndicator,
    `${label}: the keyboard-focused control has no visible focus indicator (${JSON.stringify(focus)}).`,
  );
  assert.ok(
    focus.left >= -1 && focus.right <= focus.viewport + 1,
    `${label}: the keyboard-focused control is clipped horizontally (${JSON.stringify(focus)}).`,
  );
}

async function assertModalPopoverGeometry(
  page: any,
  dialog: any,
  trigger: any,
  label: string,
  screenshotName?: string,
) {
  const popover = page.locator("[data-floating-popover]");
  await popover.waitFor({ state: "visible" });
  const pop = await popover.boundingBox();
  const body = await dialog.locator("[data-modal-scroll-body]").boundingBox();
  const footer = await dialog.locator("[data-modal-footer]").boundingBox();
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  }));
  assert.ok(pop && body && footer, `${label}: modal geometry is unavailable.`);
  assert.ok(
    pop.x >= body.x - 1 &&
      pop.x + pop.width <= body.x + body.width + 1 &&
      pop.y >= body.y - 1 &&
      pop.y + pop.height <= body.y + body.height + 1,
    `${label}: popover escaped the usable modal body (${JSON.stringify({ pop, body })}).`,
  );
  assert.ok(
    pop.x >= -1 &&
      pop.x + pop.width <= viewport.width + 1 &&
      pop.y >= -1 &&
      pop.y + pop.height <= viewport.height + 1 &&
      pop.y + pop.height <= footer.y + 1,
    `${label}: popover overlaps the footer or viewport edge (${JSON.stringify({ pop, footer, viewport })}).`,
  );
  if (screenshotName) await captureViewport(page, screenshotName);
  await page.waitForFunction(
    () => !!document.activeElement?.closest("[data-floating-popover]"),
    undefined,
    { timeout: 1_000 },
  );
  const focusInsidePopover = await page.evaluate(() =>
    !!document.activeElement?.closest("[data-floating-popover]"),
  );
  assert.ok(
    focusInsidePopover,
    `${label}: focus did not enter the popover.`,
  );

  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "detached" });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  const focusReturned = await trigger.evaluate(
    (element: HTMLElement) => document.activeElement === element,
  );
  assert.ok(focusReturned, `${label}: Escape did not return focus to its trigger.`);
}

async function assertCockpitTypography(page: any, label: string) {
  const samples = await page.evaluate((limits: Record<string, number>) => {
    const main = document.querySelector<HTMLElement>("#main-content");
    const title = main?.querySelector<HTMLElement>(
      '[data-testid="text-page-title"], [data-testid="text-greeting"]',
    );
    const titleGroup = title?.parentElement;
    const kicker = titleGroup?.querySelector<HTMLElement>(":scope > div");
    const body = titleGroup?.querySelector<HTMLElement>(":scope > p");
    const describe = (element: HTMLElement | null | undefined) => {
      if (!element) return null;
      return {
        tag: element.tagName.toLowerCase(),
        text: (element.innerText ?? element.textContent ?? "").trim().slice(0, 100),
        fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        className: element.className,
      };
    };
    const isVisible = (element: HTMLElement) => {
      const style = getComputedStyle(element);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number.parseFloat(style.opacity) > 0 &&
        element.getClientRects().length > 0
      );
    };
    const headings = Array.from(
      main?.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6") ?? [],
    )
      .filter(isVisible)
      .map((element) => ({
        ...describe(element)!,
        level: Number(element.tagName.slice(1)),
      }));
    const metadata = Array.from(
      main?.querySelectorAll<HTMLElement>(
        ".text-micro, .text-label, .text-meta, .text-control",
      ) ?? [],
    )
      .filter(isVisible)
      .map((element) => ({
        ...describe(element)!,
        token: ["micro", "label", "meta", "control"].find((name) =>
          element.classList.contains(`text-${name}`),
        ),
      }));
    const metrics = Array.from(
      main?.querySelectorAll<HTMLElement>('[data-testid^="stat-"]') ?? [],
    )
      .filter(isVisible)
      .map((element) => describe(element)!);
    const oversizedLocalText = Array.from(
      main?.querySelectorAll<HTMLElement>("*") ?? [],
    )
      .filter((element) => {
        if (!isVisible(element)) return false;
        if (
          element.closest(
            '[data-testid="text-focus-clock"], [data-testid="text-study-clock"]',
          )
        ) {
          return false;
        }
        const directText = Array.from(element.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent?.trim() ?? "")
          .filter(Boolean)
          .join(" ");
        return (
          directText.length > 0 &&
          Number.parseFloat(getComputedStyle(element).fontSize) >
            limits["page-title"] + 0.5
        );
      })
      .map((element) => describe(element)!);

    return {
      title: describe(title),
      kicker: describe(kicker),
      body: describe(body),
      headings,
      metadata,
      metrics,
      oversizedLocalText,
    };
  }, typographyLimits);

  assert.ok(samples.title, `${label}: page title is missing.`);
  assert.ok(
    samples.title.className.split(/\s+/).includes("text-page-title"),
    `${label}: page title must use the semantic page-title token: ${JSON.stringify(samples.title)}`,
  );
  assert.ok(
    Math.abs(samples.title.fontSize - typographyLimits["page-title"]) <= 0.5,
    `${label}: page title does not match the page-title token: ${JSON.stringify(samples.title)}`,
  );
  assert.ok(samples.kicker, `${label}: page metadata kicker is missing.`);
  assert.ok(
    samples.kicker.className.split(/\s+/).includes("text-label"),
    `${label}: page metadata must use the semantic label token: ${JSON.stringify(samples.kicker)}`,
  );
  assert.ok(
    Math.abs(samples.kicker.fontSize - typographyLimits.label) <= 0.5,
    `${label}: page metadata does not match the label token: ${JSON.stringify(samples.kicker)}`,
  );
  assert.ok(samples.body, `${label}: page body text is missing.`);
  assert.ok(
    samples.body.className.split(/\s+/).includes("text-body"),
    `${label}: page body must use the semantic body token: ${JSON.stringify(samples.body)}`,
  );
  assert.ok(
    Math.abs(samples.body.fontSize - typographyLimits.body) <= 0.5,
    `${label}: page body does not match the body token: ${JSON.stringify(samples.body)}`,
  );

  for (const heading of samples.headings) {
    const maxSize =
      heading.level === 1
        ? typographyLimits["page-title"]
        : typographyLimits.heading;
    assert.ok(
      heading.fontSize <= maxSize + 0.5,
      `${label}: h${heading.level} exceeds its design-system size limit: ${JSON.stringify(heading)}`,
    );
  }
  for (const item of samples.metadata) {
    const token = item.token;
    if (!token) continue;
    assert.ok(
      item.fontSize <= typographyLimits[token] + 0.5,
      `${label}: metadata exceeds its ${token} token: ${JSON.stringify(item)}`,
    );
  }
  for (const metric of samples.metrics) {
    assert.ok(
      metric.fontSize <= typographyLimits.heading + 0.5,
      `${label}: metric exceeds the heading token: ${JSON.stringify(metric)}`,
    );
    const usesSemanticTextToken = [
      "micro",
      "label",
      "meta",
      "control",
      "body",
      "heading",
      "page-title",
    ].some((token) => metric.className.split(/\s+/).includes(`text-${token}`));
    assert.ok(
      metric.fontSize <= typographyLimits.body + 0.5 || usesSemanticTextToken,
      `${label}: oversized metric bypasses semantic text tokens: ${JSON.stringify(metric)}`,
    );
  }
  assert.deepEqual(
    samples.oversizedLocalText,
    [],
    `${label}: oversized local text bypasses the design-system hierarchy.`,
  );
  return samples.metrics.length;
}

async function captureLayout(page: any, name: string) {
  if (!layoutScreenshotDir) return;
  await mkdir(layoutScreenshotDir, { recursive: true });
  await page.screenshot({
    path: path.join(layoutScreenshotDir, `${name}.png`),
    fullPage: true,
  });
}

async function captureViewport(page: any, name: string) {
  if (!layoutScreenshotDir) return;
  await mkdir(layoutScreenshotDir, { recursive: true });
  await page.screenshot({
    path: path.join(layoutScreenshotDir, `${name}.png`),
  });
}

async function assertKpiGrid(page: any, expectedColumns: number, label: string) {
  const geometry = await page
    .getByRole("region", { name: "Indicadores do dia" })
    .evaluate((grid: HTMLElement) => {
      const cards = Array.from(grid.children).map((card) => {
        const box = card.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      });
      return {
        columns: getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/)
          .length,
        cards,
      };
    });
  assert.equal(geometry.cards.length, 4, `${label}: expected four KPI cards.`);
  assert.equal(
    geometry.columns,
    expectedColumns,
    `${label}: unexpected KPI column count: ${JSON.stringify(geometry)}`,
  );
  assert.ok(
    Math.max(...geometry.cards.map((card: any) => card.height)) -
      Math.min(...geometry.cards.map((card: any) => card.height)) <=
      1,
    `${label}: KPI cards have unequal heights: ${JSON.stringify(geometry.cards)}`,
  );
  assert.equal(
    new Set(geometry.cards.map((card: any) => Math.round(card.y))).size,
    Math.ceil(4 / expectedColumns),
    `${label}: KPI rows are not balanced: ${JSON.stringify(geometry.cards)}`,
  );
}

async function inspectLayout(
  page: any,
  testId: string,
  label: string,
) {
  const geometry = await page.getByTestId(testId).evaluate((layout: HTMLElement) => {
    const children = Array.from(layout.children).map((child) => {
      const box = child.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    });
    return {
      columns: getComputedStyle(layout).gridTemplateColumns.trim().split(/\s+/)
        .length,
      children,
    };
  });
  const [primary, inspector] = geometry.children;
  assert.ok(primary && inspector, `${label}: content or inspector is missing.`);
  assert.ok(
    primary.width >= 320 && inspector.width >= 320,
    `${label}: content or inspector is too narrow: ${JSON.stringify(geometry)}`,
  );
  assert.ok(
    inspector.y >= primary.y + primary.height - 1 ||
      inspector.x >= primary.x + primary.width - 1,
    `${label}: inspector overlaps content: ${JSON.stringify(geometry)}`,
  );
  return geometry;
}

async function assertFocusStats(page: any, label: string) {
  const grid = page
    .getByTestId("focus-inspector")
    .locator("div.grid.grid-cols-2")
    .first();
  const geometry = await grid.evaluate((element: HTMLElement) => {
    const cards = Array.from(element.children).map((card) => {
      const box = card.getBoundingClientRect();
      return { width: box.width, height: box.height };
    });
    return {
      columns: getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/)
        .length,
      cards,
    };
  });
  assert.equal(geometry.cards.length, 4, `${label}: expected four focus statistics.`);
  assert.equal(geometry.columns, 2, `${label}: focus statistics must use two columns.`);
  for (const dimension of ["width", "height"] as const) {
    const values = geometry.cards.map((card: any) => card[dimension]);
    assert.ok(
      Math.max(...values) - Math.min(...values) <= 1,
      `${label}: focus statistics have unequal ${dimension}: ${JSON.stringify(geometry.cards)}`,
    );
  }
}

async function waitForFocusChart(page: any, label: string) {
  await page.getByText("Foco por dia", { exact: true }).scrollIntoViewIfNeeded();
  await page.waitForFunction(
    () =>
      Array.from(
        document.querySelectorAll(
          '[data-testid="focus-inspector"] .recharts-rectangle',
        ),
      ).some((bar) => {
        const box = bar.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      }),
    undefined,
    { timeout: 8000 },
  ).catch(async (error: Error) => {
    const chartState = await page.evaluate(async () => {
      const chart = document.querySelector('[data-testid="focus-inspector"] [data-chart]');
      const svg = chart?.querySelector("svg");
      const response = await fetch("/api/v1/focus/report?scope=pessoal");
      const report = response.ok ? await response.json() : null;
      return {
        chartText: chart?.textContent?.trim().slice(0, 160),
        chartWidth: chart?.getBoundingClientRect().width,
        chartHeight: chart?.getBoundingClientRect().height,
        svgWidth: svg?.getBoundingClientRect().width,
        svgHeight: svg?.getBoundingClientRect().height,
        svgMarkup: svg?.innerHTML.slice(0, 1000),
        reportDays: report?.days,
        rectangles: Array.from(chart?.querySelectorAll(".recharts-rectangle") ?? []).map((bar) => {
          const box = bar.getBoundingClientRect();
          return { width: box.width, height: box.height };
        }),
      };
    });
    throw new Error(
      `${label}: focus chart did not draw bars: ${error.message}; ${JSON.stringify(chartState)}`,
    );
  });
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function assertCalendarScroll(
  page: any,
  label: string,
  shouldScroll: boolean,
) {
  const scroll = page.getByTestId("calendar-grid-scroll");
  const mode = await page.getByTestId("button-mode-month").getAttribute("data-active");
  const calendarMode = mode === "true" ? "mensal" : "semanal";
  const hint = page.getByTestId("calendar-scroll-hint");
  check(await hint.isVisible(), `${label}: the calendar scroll hint is not visible.`);
  const scrollSemantics = await scroll.evaluate((element: HTMLElement) => {
    const descriptionId = element.getAttribute("aria-describedby");
    const description = descriptionId
      ? document.getElementById(descriptionId)
      : null;
    return {
      role: element.getAttribute("role"),
      label: element.getAttribute("aria-label"),
      describedByHint: description === document.querySelector('[data-testid="calendar-scroll-hint"]'),
      hintComesBeforeRegion: Boolean(
        description &&
          (description.compareDocumentPosition(element) &
            Node.DOCUMENT_POSITION_FOLLOWING),
      ),
      tabIndex: element.tabIndex,
    };
  });
  assert.equal(scrollSemantics.role, "region", `${label}: the calendar grid needs a named region.`);
  assert.equal(
    scrollSemantics.label,
    `Calendário ${calendarMode}, grade com rolagem horizontal`,
    `${label}: the calendar region name does not explain its mode and scrolling behavior.`,
  );
  assert.equal(
    scrollSemantics.describedByHint,
    true,
    `${label}: the scroll instruction is not associated with the calendar region.`,
  );
  assert.equal(
    scrollSemantics.hintComesBeforeRegion,
    true,
    `${label}: the scroll instruction must precede the calendar in reading order.`,
  );
  assert.equal(scrollSemantics.tabIndex, 0, `${label}: the calendar region is not keyboard focusable.`);
  const controls = [
    page.getByTestId("button-new-event"),
    page.getByTestId("button-prev"),
    page.getByTestId("button-next"),
    page.getByTestId("button-today"),
  ];
  for (const control of controls) {
    check(await control.isVisible(), `${label}: a calendar control is hidden.`);
  }
  const dimensions = await scroll.evaluate((element: HTMLElement) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    overflowX: getComputedStyle(element).overflowX,
  }));
  assert.equal(dimensions.overflowX, "auto", `${label}: horizontal scrolling is not enabled.`);
  assert.equal(
    dimensions.scrollWidth > dimensions.clientWidth,
    shouldScroll,
    `${label}: unexpected calendar scroll dimensions: ${JSON.stringify(dimensions)}`,
  );
  await checkNoOverflow(page, `${label} document`);
  if (shouldScroll) {
    await scroll.evaluate((element: HTMLElement) => {
      element.scrollLeft = 0;
      element.focus();
    });
    await page.keyboard.press("ArrowRight");
    const keyboardScrollLeft = await scroll.evaluate(
      (element: HTMLElement) => element.scrollLeft,
    );
    assert.ok(
      keyboardScrollLeft > 0,
      `${label}: the focused calendar region did not scroll with the keyboard.`,
    );

    await scroll.evaluate((element: HTMLElement) => {
      element.scrollLeft = 0;
    });
    const lastDayCreateButton = scroll
      .locator('[data-testid^="cell-day-"]')
      .last()
      .getByRole("button")
      .first();
    const lastDayCreateLabel = await lastDayCreateButton.getAttribute("aria-label");
    for (let i = 0; i < 100; i += 1) {
      const focusedLastDay = await lastDayCreateButton.evaluate(
        (element: HTMLElement) => document.activeElement === element,
      );
      if (focusedLastDay) break;
      await page.keyboard.press("Tab");
    }
    check(
      await lastDayCreateButton.evaluate(
        (element: HTMLElement) => document.activeElement === element,
      ),
      `${label}: keyboard tab navigation did not reach the final day control (${lastDayCreateLabel}).`,
    );
    const keyboardReachedLastDay = await lastDayCreateButton.evaluate(
      (element: HTMLElement) => {
        const region = element.closest('[data-testid="calendar-grid-scroll"]');
        const elementBounds = element.getBoundingClientRect();
        const regionBounds = region?.getBoundingClientRect();
        return Boolean(
          regionBounds &&
            elementBounds.left >= regionBounds.left - 1 &&
            elementBounds.right <= regionBounds.right + 1,
        );
      },
    );
    check(
      keyboardReachedLastDay,
      `${label}: tabbing to the final day did not bring it into view.`,
    );

    const supportsTouch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    if (supportsTouch) {
      await scroll.evaluate((element: HTMLElement) => {
        element.scrollLeft = 0;
        element.scrollIntoView({ block: "center" });
      });
      const bounds = await scroll.boundingBox();
      check(bounds, `${label}: the calendar region has no touch target.`);
      const touch = await page.context().newCDPSession(page);
      const startX = bounds.x + bounds.width - 16;
      const endX = bounds.x + 16;
      const y = bounds.y + Math.min(bounds.height / 2, 120);
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: startX, y, id: 1 }],
      });
      for (let step = 1; step <= 4; step += 1) {
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: startX + ((endX - startX) * step) / 4, y, id: 1 },
          ],
        });
      }
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      const touchScrollLeft = await scroll.evaluate(
        (element: HTMLElement) => element.scrollLeft,
      );
      assert.ok(
        touchScrollLeft > 0,
        `${label}: a horizontal touch gesture did not scroll the calendar.`,
      );
      await touch.detach();
    }
  }
  if (!shouldScroll) return;

  await scroll.evaluate((element: HTMLElement) => {
    element.scrollLeft = element.scrollWidth;
  });
  const [lastCell, scrollBounds] = await Promise.all([
    page.locator('[data-testid^="cell-day-"]').last().boundingBox(),
    scroll.boundingBox(),
  ]);
  assert.ok(
    lastCell &&
      scrollBounds &&
      lastCell.x >= scrollBounds.x - 1 &&
      lastCell.x + lastCell.width <= scrollBounds.x + scrollBounds.width + 1,
    `${label}: the last day is not reachable by horizontal scrolling.`,
  );
  for (const control of controls) {
    check(
      await control.isVisible(),
      `${label}: a calendar control became hidden while the grid was scrolled.`,
    );
  }
  await scroll.evaluate((element: HTMLElement) => {
    element.scrollLeft = 0;
  });
}

async function openTestPage(page: any, route: string, heading: string) {
  await page.goto(`${baseUrl}${route}`);
  await page.getByRole("heading", { name: heading, exact: true }).waitFor();
}

async function execute(command: Record<string, unknown>) {
  return store.execute(store.owner.id, {
    command,
    operationId: randomUUID(),
  });
}

async function seedRecords() {
  const today = new Date().toISOString().slice(0, 10);
  const longTail =
    "com descrição extensa para validar a quebra de linha e a leitura completa";
  const projectName = `FluxoE2E Projeto ${longTail}`;
  const taskTitle = `FluxoE2E Tarefa ${longTail}`;
  const followupTitle = `FluxoE2E Acompanhamento ${longTail}`;
  const project = await execute({
    type: "project.create",
    scope: "pessoal",
    name: projectName,
    outcome: `Resultado do projeto FluxoE2E ${longTail}`,
    details: {
      description: `Descrição pesquisável do projeto FluxoE2E ${longTail}`,
      criteria: "",
      lifecycle: "planned",
      targetPrecision: "none",
      targetValue: null,
    },
  });
  const projectId = project.receipt.entityId;
  const task = await execute({
    type: "task.create",
    scope: "pessoal",
    projectId,
    title: taskTitle,
    dueDate: today,
    priority: "normal",
  });
  const followup = await execute({
    type: "followup.create",
    scope: "pessoal",
    title: followupTitle,
    projectId,
    intervalDays: 7,
    nextCheckDate: today,
    externalDueDate: null,
    responsible: "Equipe E2E",
    contact: "",
    nextStep: `Próxima etapa FluxoE2E ${longTail}`,
  });
  const snoozeTask = await execute({
    type: "task.create",
    scope: "pessoal",
    projectId: null,
    title: "AvisoE2E tarefa para adiar",
    dueDate: today,
  });
  const dismissTask = await execute({
    type: "task.create",
    scope: "pessoal",
    projectId: null,
    title: "AvisoE2E tarefa para dispensar",
    dueDate: today,
  });
  await store.generateNotices(new Date());

  return {
    projectId,
    projectName,
    taskId: task.receipt.entityId,
    taskTitle,
    followupId: followup.receipt.entityId,
    followupTitle,
    snoozeTaskId: snoozeTask.receipt.entityId,
    dismissTaskId: dismissTask.receipt.entityId,
    today,
  };
}

async function seedScopedSearchRecords() {
  const marker = `IsolamentoEscopo${randomUUID().replace(/-/g, "")}`;
  const today = new Date().toISOString().slice(0, 10);
  const records = {} as Record<
    "pessoal" | "profissional",
    { projectId: string; taskId: string; followupId: string }
  >;

  for (const scope of ["pessoal", "profissional"] as const) {
    const project = await execute({
      type: "project.create",
      scope,
      name: `${marker} ${scope} projeto`,
      outcome: `${marker} resultado ${scope}`,
    });
    const projectId = project.receipt.entityId;
    const task = await execute({
      type: "task.create",
      scope,
      projectId,
      title: `${marker} ${scope} tarefa`,
      dueDate: today,
      priority: "normal",
    });
    const followup = await execute({
      type: "followup.create",
      scope,
      title: `${marker} ${scope} acompanhamento`,
      projectId,
      intervalDays: 7,
      nextCheckDate: today,
      externalDueDate: null,
      responsible: "Equipe E2E",
      contact: "",
      nextStep: `${marker} próxima etapa ${scope}`,
    });
    records[scope] = {
      projectId,
      taskId: task.receipt.entityId,
      followupId: followup.receipt.entityId,
    };
  }

  return { marker, records };
}

async function assertScopedSearchResults(
  page: any,
  visible: { projectId: string; taskId: string; followupId: string },
  hidden: { projectId: string; taskId: string; followupId: string },
  scopeLabel: string,
) {
  for (const id of Object.values(visible)) {
    await page.getByTestId(`link-result-${id}`).waitFor({ state: "visible" });
  }
  for (const id of Object.values(hidden)) {
    assert.equal(
      await page.getByTestId(`link-result-${id}`).count(),
      0,
      `${scopeLabel} search exposed a result from the other scope (${id}).`,
    );
  }
  assert.equal(
    await page.locator('[data-testid^="link-result-"]').count(),
    3,
    `${scopeLabel} search should show only its matching project, task, and follow-up.`,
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
  await desktop.addInitScript((theme: string) => {
    localStorage.setItem("imperador.scope", "pessoal");
    localStorage.setItem("imperador.theme", theme);
  }, layoutTheme);
  const accountEmail = `populated-e2e-${randomUUID()}@imperador.local`;
  const accountPassword = "senha-temporaria-e2e";
  await desktop.goto(baseUrl);
  await desktop.getByTestId("input-register-name").fill("Conta de teste descartável");
  await desktop.getByTestId("input-register-email").fill(accountEmail);
  await desktop.getByTestId("input-register-password").fill(accountPassword);
  await desktop.getByTestId("button-register-submit").click();
  await desktop.getByTestId("link-nav-inicio").waitFor();

  const data = await seedRecords();
  const desktopVisualRoutes = [
    ["/", "home", "Inicio"],
    ["/projetos", "projects", "Projetos"],
    ["/projetos/" + data.projectId + "/desenvolvimento", "project-development", data.projectName],
    ["/tarefas", "tasks", "Tarefas"],
    ["/geral", "general", "Modo Geral"],
    ["/tratamento", "treatments", "Tratamento diário"],
    ["/calendario", "calendar", "Calendário"],
    ["/estudos", "studies", "Estudos"],
    ["/financeiro", "finance", "Financeiro"],
    ["/foco", "focus", "Foco e Lazer"],
    ["/atena", "atena", "Atena"],
    ["/avisos", "notices", "Avisos"],
    ["/atividade", "activity", "Atividade"],
    ["/buscar?q=FluxoE2E", "search", "Buscar"],
    ["/configuracoes", "settings", "Configurações"],
  ] as const;
  let typographyMetricSamples = 0;
  for (const [route, slug, heading] of desktopVisualRoutes) {
    if (route === "/") {
      await desktop.goto(baseUrl);
      await desktop.getByTestId("text-greeting").waitFor();
      await desktop.getByTestId("stat-projects").waitFor();
    } else {
      await openTestPage(desktop, route, heading);
    }
    await checkNoOverflow(desktop, `${heading} desktop ${layoutTheme}`);
    typographyMetricSamples += await assertCockpitTypography(
      desktop,
      `${heading} desktop ${layoutTheme}`,
    );
    await captureViewport(desktop, `desktop-${layoutTheme}-${slug}`);
  }
  assert.ok(
    typographyMetricSamples > 0,
    "The Cockpit route check did not inspect any representative metrics.",
  );

  if (process.env.IMPERADOR_LAYOUT_ONLY === "1") {
    if (
      process.env.IMPERADOR_LAYOUT_MATRIX === "1" ||
      process.env.IMPERADOR_LAYOUT_MATRIX === "smoke"
    ) {
      const smokeMatrix = process.env.IMPERADOR_LAYOUT_MATRIX === "smoke";
      const matrixViewports = smokeMatrix
        ? [{ width: 1366, height: 768 }] as const
        : [
        { width: 1366, height: 768 },
        { width: 1440, height: 900 },
        { width: 1920, height: 1080 },
        { width: 2560, height: 1305 },
      ] as const;
      const matrixThemes = smokeMatrix ? ["dark"] as const : ["dark", "light"] as const;
      const sidebarStates = smokeMatrix
        ? ["open"] as const
        : ["open", "collapsed"] as const;
      const cookies = await desktop.context().cookies(baseUrl);

      for (const theme of matrixThemes) {
        for (const viewport of matrixViewports) {
          for (const sidebar of sidebarStates) {
            const context = await browser.newContext({ viewport });
            await context.addCookies(cookies);
            const matrixPage = await context.newPage();
            matrixPage.on("pageerror", (error: Error) =>
              pageErrors.push(error.message),
            );
            await matrixPage.addInitScript(
              ({ theme: initialTheme, sidebar: initialSidebar }) => {
                localStorage.setItem("imperador.scope", "pessoal");
                localStorage.setItem("imperador.theme", initialTheme);
                localStorage.setItem(
                  "imperador.sidebar.collapsed",
                  initialSidebar === "collapsed" ? "1" : "0",
                );
              },
              { theme, sidebar },
            );

            for (const [route, slug, heading] of desktopVisualRoutes) {
              if (route === "/") {
                await matrixPage.goto(baseUrl);
                await matrixPage.getByTestId("text-greeting").waitFor();
              } else {
                await openTestPage(matrixPage, route, heading);
              }
              const label = `${heading} ${viewport.width}x${viewport.height} ${theme} sidebar-${sidebar}`;
              await checkNoOverflow(matrixPage, label);
              await assertCockpitTypography(matrixPage, label);
              if (slug === "home" || slug === "tasks" || slug === "calendar") {
                await captureViewport(
                  matrixPage,
                  `matrix-${slug}-${viewport.width}x${viewport.height}-${theme}-${sidebar}`,
                );
              }
            }

            if (
              theme === "dark" &&
              viewport.width === 1366 &&
              sidebar === "open"
            ) {
              await openTestPage(matrixPage, "/tarefas", "Tarefas");
              await matrixPage.getByTestId("button-new-task").click();
              const taskDialog = matrixPage
                .getByRole("dialog")
                .filter({ has: matrixPage.getByTestId("input-task-title") });
              await taskDialog.getByRole("button", { name: "Editor completo" }).click();
              const taskTitle = "Rascunho temporário de layout";
              await taskDialog.getByTestId("input-task-title").fill(taskTitle);
              const plannedTime = taskDialog
                .locator("label")
                .filter({ hasText: "Horário planejado" })
                .getByRole("button");
              await plannedTime.click();
              await assertModalPopoverGeometry(
                matrixPage,
                taskDialog,
                plannedTime,
                "Task editor time picker",
                "p0-task-time-picker",
              );
              assert.equal(
                await taskDialog.getByTestId("input-task-title").inputValue(),
                taskTitle,
                "Closing the task time picker changed the unsaved draft.",
              );
              await taskDialog.getByRole("button", { name: "Cancelar" }).click();

              await openTestPage(matrixPage, "/calendario", "Calendário");
              await matrixPage.getByTestId("button-new-event").click();
              const eventDialog = matrixPage
                .getByRole("dialog")
                .filter({ has: matrixPage.getByTestId("input-event-title") });
              await eventDialog
                .getByTestId("input-event-title")
                .fill("Compromisso temporário de layout");
              const reviewAction = eventDialog.getByRole("button", {
                name: "Conferir alteração",
                exact: true,
              });
              await reviewAction.waitFor({ state: "visible" });
              const reviewActionBox = await reviewAction.boundingBox();
              const eventFooterBox = await eventDialog
                .locator("[data-modal-footer]")
                .boundingBox();
              assert.ok(
                reviewActionBox &&
                  eventFooterBox &&
                  reviewActionBox.y >= eventFooterBox.y - 1 &&
                  reviewActionBox.y + reviewActionBox.height <=
                    viewport.height + 1,
                "Calendar review action is not visible inside the modal footer.",
              );
              await captureViewport(matrixPage, "p0-calendar-review-footer");
              const eventTime = eventDialog.getByTestId("input-event-start");
              await eventTime.click();
              await assertModalPopoverGeometry(
                matrixPage,
                eventDialog,
                eventTime,
                "Calendar event time picker",
                "p0-calendar-time-picker",
              );
              await eventDialog.getByRole("button", { name: "Cancelar" }).click();

              await openTestPage(matrixPage, "/tarefas", "Tarefas");
              await matrixPage.getByTestId("tab-followups").click();
              await matrixPage
                .getByTestId("input-search-followups")
                .fill("busca sem resultado para UI");
              await matrixPage.getByTestId("status-empty").waitFor();
              assert.equal(
                await matrixPage
                  .getByRole("button", {
                    name: "Novo acompanhamento",
                    exact: true,
                  })
                  .count(),
                1,
                "The empty follow-up view should show one create action.",
              );
            }

            await context.close();
            console.log(
              `Layout matrix passed: ${viewport.width}x${viewport.height}, ${theme}, sidebar ${sidebar}, ${desktopVisualRoutes.length} routes.`,
            );
          }
        }
      }

      assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
      console.log(
        `Desktop matrix passed: ${desktopVisualRoutes.length} routes × ${matrixViewports.length} viewports × ${matrixThemes.length} themes × ${sidebarStates.length} sidebar states. Real browser zoom was not measured.`,
      );
      throw layoutOnlyDone;
    }

    await execute({
      type: "focus.record",
      scope: "pessoal",
      activity: "free",
      taskId: null,
      label: "Sessão de foco para validar tablet",
      date: data.today,
      minutes: 25,
      note: "",
    });

    await desktop.goto(baseUrl);
    await desktop.getByTestId("stat-projects").waitFor();
    await assertKpiGrid(desktop, 4, "Home desktop");
    const desktopHome = await inspectLayout(
      desktop,
      "home-main-layout",
      "Home desktop",
    );
    assert.equal(desktopHome.columns, 2, "Home desktop should keep the inspector beside the main content.");
    await checkNoOverflow(desktop, "Home desktop");
    await captureLayout(desktop, "desktop-home");

    await openTestPage(desktop, "/foco", "Foco e Lazer");
    await desktop.getByTestId("stat-focus-week").waitFor();
    await desktop.locator("svg.recharts-surface").first().waitFor();
    await waitForFocusChart(desktop, "Focus desktop");
    await assertFocusStats(desktop, "Focus desktop");
    const desktopFocus = await inspectLayout(
      desktop,
      "focus-main-layout",
      "Focus desktop",
    );
    assert.equal(desktopFocus.columns, 2, "Desktop focus should place its inspector beside the timer.");
    await checkNoOverflow(desktop, "Focus desktop");
    await captureLayout(desktop, "desktop-focus");

    await openTestPage(desktop, "/calendario", "Calendário");
    await desktop.locator('[data-testid="cal-kind-tag"]').first().waitFor();
    await assertCalendarScroll(desktop, "Calendar desktop", false);
    await desktop.getByTestId("button-mode-month").click();
    await assertCalendarScroll(desktop, "Calendar month desktop", false);
    await desktop.getByTestId("button-mode-week").click();
    await captureLayout(desktop, "desktop-calendar");

    const ipadContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    await ipadContext.addCookies(await desktop.context().cookies(baseUrl));
    const ipad = await ipadContext.newPage();
    ipad.on("pageerror", (error: Error) => pageErrors.push(error.message));
    await ipad.addInitScript((theme: string) => {
      localStorage.setItem("imperador.scope", "pessoal");
      localStorage.setItem("imperador.theme", theme);
    }, layoutTheme);
    await ipad.goto(baseUrl);
    await ipad.getByTestId("stat-projects").waitFor();
    await assertKpiGrid(ipad, 2, "Home iPad landscape");
    const ipadLandscapeHome = await inspectLayout(
      ipad,
      "home-main-layout",
      "Home iPad landscape",
    );
    assert.equal(
      ipadLandscapeHome.columns,
      2,
      "iPad landscape should keep the home inspector beside the main content.",
    );
    await checkNoOverflow(ipad, "Home iPad landscape");
    console.log(`iPad landscape home geometry: ${JSON.stringify(ipadLandscapeHome)}`);
    await captureLayout(ipad, "ipad-landscape-home");

    await openTestPage(ipad, "/foco", "Foco e Lazer");
    await ipad.locator("svg.recharts-surface").first().waitFor();
    await waitForFocusChart(ipad, "Focus iPad landscape");
    await assertFocusStats(ipad, "Focus iPad landscape");
    const ipadLandscapeFocus = await inspectLayout(
      ipad,
      "focus-main-layout",
      "Focus iPad landscape",
    );
    assert.equal(
      ipadLandscapeFocus.columns,
      2,
      "iPad landscape has enough width to keep the focus inspector beside the timer.",
    );
    await checkNoOverflow(ipad, "Focus iPad landscape");
    console.log(`iPad landscape focus geometry: ${JSON.stringify(ipadLandscapeFocus)}`);
    await captureLayout(ipad, "ipad-landscape-focus");

    await openTestPage(ipad, "/calendario", "Calendário");
    await ipad.locator('[data-testid="cal-kind-tag"]').first().waitFor();
    await assertCalendarScroll(ipad, "Calendar iPad landscape", false);
    await ipad.getByTestId("button-mode-month").click();
    await assertCalendarScroll(ipad, "Calendar month iPad landscape", false);
    await captureLayout(ipad, "ipad-landscape-calendar");
    for (const [route, slug, heading] of desktopVisualRoutes) {
      if (route === "/") {
        await ipad.goto(baseUrl);
        await ipad.getByTestId("text-greeting").waitFor();
      } else {
        await openTestPage(ipad, route, heading);
      }
      await checkNoOverflow(ipad, `${heading} iPad landscape ${layoutTheme}`);
      await assertCockpitTypography(
        ipad,
        `${heading} iPad landscape ${layoutTheme}`,
      );
      await captureViewport(ipad, `ipad-landscape-${layoutTheme}-${slug}`);
    }
    await ipadContext.close();

    const portraitContext = await browser.newContext({
      viewport: { width: 834, height: 1194 },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    await portraitContext.addCookies(await desktop.context().cookies(baseUrl));
    const portrait = await portraitContext.newPage();
    portrait.on("pageerror", (error: Error) => pageErrors.push(error.message));
    await portrait.addInitScript((theme: string) => {
      localStorage.setItem("imperador.scope", "pessoal");
      localStorage.setItem("imperador.theme", theme);
    }, layoutTheme);
    await portrait.goto(baseUrl);
    await portrait.getByTestId("stat-projects").waitFor();
    await assertKpiGrid(portrait, 2, "Home iPad portrait");
    const ipadPortraitHome = await inspectLayout(
      portrait,
      "home-main-layout",
      "Home iPad portrait",
    );
    assert.equal(
      ipadPortraitHome.columns,
      1,
      "iPad portrait should stack the home inspector below the main content.",
    );
    await checkNoOverflow(portrait, "Home iPad portrait");
    console.log(`iPad portrait home geometry: ${JSON.stringify(ipadPortraitHome)}`);
    await captureLayout(portrait, "ipad-portrait-home");

    await openTestPage(portrait, "/foco", "Foco e Lazer");
    await portrait.locator("svg.recharts-surface").first().waitFor();
    await waitForFocusChart(portrait, "Focus iPad portrait");
    await assertFocusStats(portrait, "Focus iPad portrait");
    const ipadPortraitFocus = await inspectLayout(
      portrait,
      "focus-main-layout",
      "Focus iPad portrait",
    );
    assert.equal(
      ipadPortraitFocus.columns,
      1,
      "iPad portrait should stack the focus inspector below the timer.",
    );
    await checkNoOverflow(portrait, "Focus iPad portrait");
    console.log(`iPad portrait focus geometry: ${JSON.stringify(ipadPortraitFocus)}`);
    await captureLayout(portrait, "ipad-portrait-focus");

    await openTestPage(portrait, "/calendario", "Calendário");
    await portrait.locator('[data-testid="cal-kind-tag"]').first().waitFor();
    await assertCalendarScroll(portrait, "Calendar iPad portrait", true);
    await portrait.getByTestId("button-mode-month").click();
    const monthScrollDimensions = await portrait
      .getByTestId("calendar-grid-scroll")
      .evaluate((element: HTMLElement) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));
    await assertCalendarScroll(
      portrait,
      "Calendar month iPad portrait",
      monthScrollDimensions.scrollWidth > monthScrollDimensions.clientWidth,
    );
    await captureLayout(portrait, "ipad-portrait-calendar");
    await portraitContext.close();

    // These narrower viewports are layout stress cases, not browser zoom.
    // Real browser zoom is not available in this headless Playwright setup.
    for (const [orientation, viewport] of [
      ["landscape", { width: 512, height: 384 }],
      ["portrait", { width: 417, height: 597 }],
    ] as const) {
      const zoomContext = await browser.newContext({
        viewport,
        deviceScaleFactor: 2,
        hasTouch: true,
      });
      await zoomContext.addCookies(await desktop.context().cookies(baseUrl));
      const zoomPage = await zoomContext.newPage();
      zoomPage.on("pageerror", (error: Error) => pageErrors.push(error.message));
      await zoomPage.addInitScript((theme: string) => {
        localStorage.setItem("imperador.scope", "pessoal");
        localStorage.setItem("imperador.theme", theme);
      }, layoutTheme);
      for (const [route, slug, heading] of desktopVisualRoutes) {
        if (route === "/") {
          await zoomPage.goto(baseUrl);
          await zoomPage.getByTestId("text-greeting").waitFor();
        } else {
          await openTestPage(zoomPage, route, heading);
        }
        await checkNoOverflow(
          zoomPage,
          `${heading} narrow ${orientation} viewport ${layoutTheme}`,
        );
        await assertCockpitTypography(
          zoomPage,
          `${heading} narrow ${orientation} viewport ${layoutTheme}`,
        );
        if (slug === "tasks" || slug === "finance") {
          await assertKeyboardFocusVisible(
            zoomPage,
            `${heading} narrow ${orientation} viewport`,
          );
        }
      }
      await zoomContext.close();
    }

    assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
    console.log(
      "Authenticated desktop, tablet, and narrow-layout stress checks passed. Real browser zoom was not measured.",
    );
    throw layoutOnlyDone;
  }

  // Busca: cartões preenchidos, badges, texto longo e navegação para cada tipo.
  await openTestPage(desktop, `/buscar?q=FluxoE2E`, "Buscar");
  await desktop.getByTestId(`link-result-${data.projectId}`).waitFor();
  const taskSearchCard = desktop.getByTestId(`link-result-${data.taskId}`);
  await taskSearchCard.waitFor({ state: "attached" });
  await taskSearchCard.scrollIntoViewIfNeeded();
  check(await taskSearchCard.isVisible(), "The task search card is not visible.");
  await desktop.getByTestId(`link-result-${data.followupId}`).waitFor();
  for (const [id, badge, title] of [
    [data.projectId, "Projeto", data.projectName],
    [data.taskId, "Tarefa", data.taskTitle],
    [data.followupId, "Acompanhamento", data.followupTitle],
  ]) {
    const result = desktop.getByTestId(`link-result-${id}`);
    await result.getByText(badge, { exact: true }).waitFor();
    check((await result.innerText()).includes(title), `Search card omitted ${badge} text.`);
    const dimensions = await result.evaluate((el: HTMLElement) => ({
      client: el.clientWidth,
      scroll: el.scrollWidth,
    }));
    assert.ok(
      dimensions.scroll <= dimensions.client + 1,
      `${badge} search card clips its content: ${JSON.stringify(dimensions)}`,
    );
  }
  await checkNoOverflow(desktop, "Search desktop");
  await desktop.getByTestId(`link-result-${data.projectId}`).click();
  await desktop.waitForURL(new RegExp(`/projetos\\?id=${data.projectId}`));
  await desktop.getByTestId("text-project-name").waitFor();
  assert.equal(
    await desktop.getByTestId("text-project-name").innerText(),
    data.projectName,
  );
  await openTestPage(desktop, "/buscar?q=FluxoE2E", "Buscar");
  await desktop.getByTestId(`link-result-${data.taskId}`).click();
  await desktop.waitForURL(new RegExp(`/tarefas\\?id=${data.taskId}`));
  const selectedTaskTitle = desktop.getByTestId("input-task-title");
  await selectedTaskTitle.waitFor();
  assert.equal(await selectedTaskTitle.inputValue(), data.taskTitle);
  await openTestPage(desktop, "/buscar?q=FluxoE2E", "Buscar");
  await desktop.getByTestId(`link-result-${data.followupId}`).click();
  await desktop.waitForURL(/\/tarefas\?view=followups/);
  await desktop.getByTestId("tab-followups").waitFor();
  await desktop.getByText(data.followupTitle, { exact: true }).waitFor();

  // Busca deve manter projetos, tarefas e acompanhamentos isolados ao alternar o âmbito.
  const scopedSearch = await seedScopedSearchRecords();
  const personalSearchRecords = scopedSearch.records.pessoal;
  const professionalSearchRecords = scopedSearch.records.profissional;
  await openTestPage(
    desktop,
    `/buscar?q=${encodeURIComponent(scopedSearch.marker)}`,
    "Buscar",
  );
  await assertScopedSearchResults(
    desktop,
    personalSearchRecords,
    professionalSearchRecords,
    "Pessoal",
  );

  const professionalScopeButton = desktop.getByTestId("button-scope-profissional");
  await professionalScopeButton.click();
  await desktop.waitForFunction(
    (button: HTMLElement) => button.getAttribute("aria-pressed") === "true",
    await professionalScopeButton.elementHandle(),
  );
  await assertScopedSearchResults(
    desktop,
    professionalSearchRecords,
    personalSearchRecords,
    "Profissional",
  );

  const personalScopeButton = desktop.getByTestId("button-scope-pessoal");
  await personalScopeButton.click();
  await desktop.waitForFunction(
    (button: HTMLElement) => button.getAttribute("aria-pressed") === "true",
    await personalScopeButton.elementHandle(),
  );
  await assertScopedSearchResults(
    desktop,
    personalSearchRecords,
    professionalSearchRecords,
    "Pessoal after switching back",
  );

  // Avisos: adiar e dispensar avisos reais gerados a partir dos prazos das tarefas.
  const notices = await store.queryNotices(store.owner.id, "pessoal", {
    status: "active",
  });
  const snoozeNotice = notices.items.find((item) => item.sourceId === data.snoozeTaskId);
  const dismissNotice = notices.items.find((item) => item.sourceId === data.dismissTaskId);
  check(snoozeNotice, "The generated snooze notice was not found.");
  check(dismissNotice, "The generated dismiss notice was not found.");
  await openTestPage(desktop, "/avisos", "Avisos");
  await exerciseVisibleCheckboxes(desktop, "Avisos desktop", "keyboard", 1);
  const noticeFilter = desktop.getByTestId("checkbox-mute-task_due");
  const initialFilterState = await noticeFilter.getAttribute("aria-checked");
  check(
    initialFilterState === "true" || initialFilterState === "false",
    "The task-deadline notice filter has no boolean checked state.",
  );
  const changedFilterState = initialFilterState === "true" ? "false" : "true";
  try {
    await noticeFilter.click();
    await desktop.waitForFunction(
      ({ node, value }: { node: HTMLElement; value: string }) =>
        node.getAttribute("aria-checked") === value,
      { node: await noticeFilter.elementHandle(), value: changedFilterState },
    );
    await desktop.getByTestId("button-save-notice-settings").click();
    await desktop
      .getByText("Preferências de aviso salvas.", { exact: true })
      .waitFor();

    await desktop.reload();
    await desktop.getByRole("heading", { name: "Avisos", exact: true }).waitFor();
    const reloadedNoticeFilter = desktop.getByTestId("checkbox-mute-task_due");
    await reloadedNoticeFilter.waitFor();
    await desktop.waitForFunction(
      ({ node, value }: { node: HTMLElement; value: string }) =>
        node.getAttribute("aria-checked") === value,
      { node: await reloadedNoticeFilter.elementHandle(), value: changedFilterState },
    );
    assert.equal(
      await reloadedNoticeFilter.getAttribute("aria-checked"),
      changedFilterState,
      "The task-deadline notice filter did not persist after reloading.",
    );
  } finally {
    await openTestPage(desktop, "/avisos", "Avisos");
    const filterToRestore = desktop.getByTestId("checkbox-mute-task_due");
    await filterToRestore.waitFor();
    const currentFilterState = await filterToRestore.getAttribute("aria-checked");
    if (currentFilterState !== initialFilterState) {
      await filterToRestore.click();
      await desktop.waitForFunction(
        ({ node, value }: { node: HTMLElement; value: string }) =>
          node.getAttribute("aria-checked") === value,
        { node: await filterToRestore.elementHandle(), value: initialFilterState },
      );
      await desktop.getByTestId("button-save-notice-settings").click();
      await desktop
        .getByText("Preferências de aviso salvas.", { exact: true })
        .waitFor();
    }
  }
  const snoozeRow = desktop.getByTestId(`row-notice-${snoozeNotice.id}`);
  await snoozeRow.getByTestId(`menu-notice-${snoozeNotice.id}`).click();
  await desktop.getByTestId(`button-snooze-${snoozeNotice.id}`).click();
  await desktop.getByRole("button", { name: "Adiados" }).click();
  await desktop.getByTestId(`row-notice-${snoozeNotice.id}`).waitFor();
  const dismissRow = desktop.getByTestId(`row-notice-${dismissNotice.id}`);
  await desktop.getByRole("button", { name: "Ativos" }).click();
  await dismissRow.getByTestId(`menu-notice-${dismissNotice.id}`).click();
  await desktop.getByTestId(`button-dismiss-${dismissNotice.id}`).click();
  await desktop.getByRole("button", { name: "Dispensados" }).click();
  await desktop.getByTestId(`row-notice-${dismissNotice.id}`).waitFor();
  await checkNoOverflow(desktop, "Notices desktop");

  // Atena local gera propostas determinísticas, sem depender de credencial ou serviço externo.
  await openTestPage(desktop, "/atena", "Atena");
  const acceptedTitle = `FluxoE2E proposta aceita ${data.today}`;
  await desktop.getByTestId("input-atena-message").fill(`Criar tarefa: ${acceptedTitle}`);
  await desktop.getByTestId("button-send-message").click();
  const acceptButton = desktop.getByRole("button", { name: "Aceitar" }).last();
  await acceptButton.waitFor();
  const acceptProposalCard = desktop.locator('[data-testid^="card-proposal-"]').last();
  const acceptProposalId = (await acceptProposalCard.getAttribute("data-testid"))
    ?.replace("card-proposal-", "");
  check(acceptProposalId, "Atena did not render an identifiable proposal card.");
  await desktop.getByTestId(`button-accept-${acceptProposalId}`).click();
  await desktop.getByText(/Aceita /).last().waitFor();

  const dismissedTitle = `FluxoE2E proposta descartada ${data.today}`;
  await desktop.getByTestId("input-atena-message").fill(`Criar tarefa: ${dismissedTitle}`);
  await desktop.getByTestId("button-send-message").click();
  const dismissProposalCard = desktop.locator('[data-testid^="card-proposal-"]').last();
  await dismissProposalCard.waitFor();
  const dismissProposalId = (await dismissProposalCard.getAttribute("data-testid"))
    ?.replace("card-proposal-", "");
  check(dismissProposalId, "Atena did not render the second proposal card.");
  await desktop.getByTestId(`button-dismiss-${dismissProposalId}`).click();
  await desktop.getByText("Descartada", { exact: true }).last().waitFor();
  await checkNoOverflow(desktop, "Atena desktop");

  // As decisões da Atena devem continuar visíveis após uma navegação completa.
  await desktop.reload();
  await desktop.getByRole("heading", { name: "Atena", exact: true }).waitFor();
  const reloadedAcceptedCard = desktop.getByTestId(`card-proposal-${acceptProposalId}`);
  await reloadedAcceptedCard.getByText(/^Aceita /).waitFor();
  const reloadedDismissedCard = desktop.getByTestId(`card-proposal-${dismissProposalId}`);
  await reloadedDismissedCard.getByText("Descartada", { exact: true }).waitFor();

  // Atividade: os comandos do usuário e o aceite da Atena ficam filtráveis por origem.
  await openTestPage(desktop, "/atividade", "Atividade");
  await desktop.getByText(acceptedTitle, { exact: true }).waitFor();
  const dismissedActivityRow = desktop
    .locator('[data-testid^="row-activity-"]')
    .filter({ hasText: dismissedTitle });
  check(
    (await dismissedActivityRow.count()) === 0,
    "The dismissed Atena proposal appeared in Activity across all sources.",
  );
  await desktop.getByRole("button", { name: "Revisão e metas" }).click();
  await desktop.getByRole("heading", { name: "Revisão semanal e metas" }).waitFor();
  await exerciseVisibleCheckboxes(desktop, "Revisão semanal desktop", "keyboard");
  await openTestPage(desktop, "/atividade", "Atividade");
  await desktop.getByTestId("filter-source-atena").click();
  await desktop.getByText(acceptedTitle, { exact: true }).waitFor();
  check(
    (await desktop
      .locator('[data-testid^="row-activity-"]')
      .filter({ hasText: dismissedTitle })
      .count()) === 0,
    "The dismissed Atena proposal appeared in Activity filtered to Atena.",
  );
  await desktop.getByTestId("filter-source-user").click();
  await desktop.getByText(data.projectName, { exact: true }).waitFor();
  await desktop.getByTestId("filter-source-dot").click();
  await desktop.getByText("Sem atividade registrada").waitFor();

  // Uma nova sessão autenticada da mesma conta deve ler o mesmo registro com origem Atena.
  const secondSessionContext = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  const secondSession = await secondSessionContext.newPage();
  secondSession.on("pageerror", (error: Error) => pageErrors.push(error.message));
  await secondSession.addInitScript(() => {
    localStorage.setItem("imperador.scope", "pessoal");
    localStorage.setItem("imperador.theme", "dark");
  });
  await secondSession.goto(baseUrl);
  await secondSession.getByTestId("input-login-email").fill(accountEmail);
  await secondSession.getByTestId("input-login-password").fill(accountPassword);
  await secondSession.getByTestId("button-login-submit").click();
  await secondSession.getByTestId("link-nav-inicio").waitFor();
  await openTestPage(secondSession, "/atividade", "Atividade");
  await secondSession.getByTestId("filter-source-atena").click();
  const acceptedActivityRow = secondSession
    .locator('[data-testid^="row-activity-"]')
    .filter({ hasText: acceptedTitle });
  await acceptedActivityRow.waitFor();
  await acceptedActivityRow.getByText("Atena", { exact: true }).waitFor();
  await secondSessionContext.close();

  // Outra conta autenticada deve receber conversa e atividade isoladas.
  const invite = await desktop.evaluate(async () => {
    const statusResponse = await fetch("/api/accounts/status", {
      credentials: "include",
    });
    const status = await statusResponse.json();
    if (!statusResponse.ok || !status.csrfToken) {
      throw new Error("Could not read the first account's authenticated status.");
    }
    const response = await fetch("/api/accounts/invites", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": status.csrfToken,
      },
      body: JSON.stringify({
        label: "Atena isolation E2E",
        expiresInDays: 1,
      }),
    });
    const result = await response.json();
    if (!response.ok || typeof result.code !== "string") {
      throw new Error("Could not create the second account's invitation.");
    }
    return { code: result.code as string };
  });
  const otherAccountContext = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  const otherAccount = await otherAccountContext.newPage();
  otherAccount.on("pageerror", (error: Error) => pageErrors.push(error.message));
  await otherAccount.addInitScript(() => {
    localStorage.setItem("imperador.scope", "pessoal");
    localStorage.setItem("imperador.theme", "dark");
  });
  const otherAccountEmail = `populated-other-${randomUUID()}@imperador.local`;
  await otherAccount.goto(baseUrl);
  await otherAccount.getByRole("tab", { name: "Tenho um convite" }).click();
  await otherAccount.getByTestId("input-register-invite").fill(invite.code);
  await otherAccount
    .getByTestId("input-register-name")
    .fill("Outra conta de teste");
  await otherAccount
    .getByTestId("input-register-email")
    .fill(otherAccountEmail);
  await otherAccount
    .getByTestId("input-register-password")
    .fill(accountPassword);
  await otherAccount.getByTestId("button-register-submit").click();
  await otherAccount.getByTestId("link-nav-inicio").waitFor();

  await openTestPage(otherAccount, "/atena", "Atena");
  const otherAccountConversation = otherAccount.getByTestId("list-messages");
  await otherAccountConversation
    .getByText("Comece uma conversa", { exact: true })
    .waitFor();
  assert.equal(
    await otherAccountConversation.getByText(acceptedTitle, { exact: true }).count(),
    0,
    "A different account read the first account's accepted Atena proposal.",
  );
  assert.equal(
    await otherAccountConversation.getByText(dismissedTitle, { exact: true }).count(),
    0,
    "A different account read the first account's dismissed Atena proposal.",
  );

  await openTestPage(otherAccount, "/atividade", "Atividade");
  await otherAccount.getByTestId("filter-source-atena").click();
  await otherAccount.getByText("Sem atividade registrada").waitFor();
  assert.equal(
    await otherAccount.getByText(acceptedTitle, { exact: true }).count(),
    0,
    "A different account read the first account's accepted Atena activity.",
  );
  await otherAccountContext.close();

  // A separação entre contas não deve alterar as decisões da conta original.
  await openTestPage(desktop, "/atena", "Atena");
  await desktop.getByTestId(`card-proposal-${acceptProposalId}`)
    .getByText(/^Aceita /)
    .waitFor();
  await desktop.getByTestId(`card-proposal-${dismissProposalId}`)
    .getByText("Descartada", { exact: true })
    .waitFor();

  await openTestPage(desktop, "/atividade", "Atividade");
  await desktop.getByTestId("filter-source-all").click();
  await desktop.getByText(acceptedTitle, { exact: true }).waitFor();
  await checkNoOverflow(desktop, "Activity dark desktop");

  const isDark = await desktop.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  );
  if (isDark) await desktop.getByTestId("button-toggle-theme").click();
  await desktop.waitForFunction(
    () => !document.documentElement.classList.contains("dark"),
  );
  await desktop.getByTestId("filter-source-atena").click();
  await desktop.getByText(acceptedTitle, { exact: true }).waitFor();
  await desktop.getByTestId("filter-source-user").click();
  await desktop.getByText(data.projectName, { exact: true }).waitFor();
  await desktop.getByTestId("filter-source-all").click();
  await checkNoOverflow(desktop, "Activity light desktop");

  // iPad landscape: as quatro telas continuam legíveis e com os dados do mesmo banco.
  const ipadContext = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  await ipadContext.addCookies(await desktop.context().cookies(baseUrl));
  const ipad = await ipadContext.newPage();
  ipad.on("pageerror", (error: Error) => pageErrors.push(error.message));
  await ipad.addInitScript(() => {
    localStorage.setItem("imperador.scope", "pessoal");
    localStorage.setItem("imperador.theme", "dark");
  });
  for (const [route, heading] of [
    [`/buscar?q=FluxoE2E`, "Buscar"],
    ["/atena", "Atena"],
    ["/avisos", "Avisos"],
    ["/atividade", "Atividade"],
  ] as const) {
    await openTestPage(ipad, route, heading);
    await checkNoOverflow(ipad, `${heading} iPad`);
    if (route === "/avisos") {
      await exerciseVisibleCheckboxes(ipad, "Avisos iPad", "touch", 1);
    }
  }
  await openTestPage(ipad, "/buscar?q=FluxoE2E", "Buscar");
  await ipad.getByTestId(`link-result-${data.taskId}`).waitFor();
  await openTestPage(ipad, "/atena", "Atena");
  await ipad.getByTestId(`card-proposal-${acceptProposalId}`).waitFor();
  await openTestPage(ipad, "/avisos", "Avisos");
  await ipad.getByRole("button", { name: "Adiados" }).click();
  await ipad.getByTestId(`row-notice-${snoozeNotice.id}`).waitFor();
  await openTestPage(ipad, "/atividade", "Atividade");
  await ipad.getByRole("button", { name: "Revisão e metas" }).click();
  await ipad.getByRole("heading", { name: "Revisão semanal e metas" }).waitFor();
  await exerciseVisibleCheckboxes(ipad, "Revisão semanal iPad", "touch");
  await openTestPage(ipad, "/atividade", "Atividade");
  await ipad.getByTestId("filter-source-atena").click();
  await ipad.getByText(acceptedTitle, { exact: true }).waitFor();
  await ipad.getByTestId("filter-source-user").click();
  await ipad.getByText(data.projectName, { exact: true }).waitFor();
  await ipad.getByTestId("filter-source-all").click();
  await checkNoOverflow(ipad, "Activity filters iPad");

  assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join(" | ")}`);
  console.log(
    "Populated Search, Atena, Notices, and Activity flows passed on desktop and iPad.",
  );
} catch (error) {
  if (error !== layoutOnlyDone) throw error;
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
