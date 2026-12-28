import assert from "node:assert/strict";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const designSystemDir = path.join(root, "artifacts/imperador-design-system");
const cockpitDir = path.join(root, "artifacts/imperador-cockpit");
const requireDesignSystem = createRequire(
  path.join(designSystemDir, "package.json"),
);
const requireCockpit = createRequire(path.join(cockpitDir, "package.json"));
const { createServer: createViteServer } = requireDesignSystem("vite");
const { chromium } = requireCockpit("@playwright/test");

const viewports = [
  { name: "240px narrow preview", width: 360, height: 900 },
  { name: "iPad-sized viewport", width: 1024, height: 768 },
];
const themes = [
  { name: "dark", button: "Dark", rootClass: "dark" },
  { name: "light", button: "Light", rootClass: null },
];
const textContrastMinimum = 4.5;
const iconContrastMinimum = 3;
const fieldBorderContrastMinimum = 3;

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

async function contrastFor(locator, colorProperty = "color", pseudoElement = null) {
  return locator.evaluate((element, { colorProperty, pseudoElement }) => {
    const colorCanvas = document.createElement("canvas");
    const colorContext = colorCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    if (!colorContext) throw new Error("A 2D canvas context is required.");
    const parseColor = (value) => {
      colorContext.clearRect(0, 0, 1, 1);
      colorContext.fillStyle = "rgba(0, 0, 0, 0)";
      colorContext.fillStyle = value;
      colorContext.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = colorContext.getImageData(0, 0, 1, 1).data;
      return {
        r,
        g,
        b,
        a: alpha / 255,
      };
    };
    const composite = (foreground, background) => {
      const alpha = foreground.a + background.a * (1 - foreground.a);
      if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r:
          (foreground.r * foreground.a +
            background.r * background.a * (1 - foreground.a)) /
          alpha,
        g:
          (foreground.g * foreground.a +
            background.g * background.a * (1 - foreground.a)) /
          alpha,
        b:
          (foreground.b * foreground.a +
            background.b * background.a * (1 - foreground.a)) /
          alpha,
        a: alpha,
      };
    };

    let background = { r: 255, g: 255, b: 255, a: 1 };
    const ancestors = [];
    for (let node = element; node; node = node.parentElement) {
      ancestors.push(node);
    }
    const backgroundLayers = [];
    for (const node of ancestors.reverse()) {
      const color = parseColor(getComputedStyle(node).backgroundColor);
      backgroundLayers.push({
        element: node.tagName.toLowerCase(),
        className:
          typeof node.className === "string" ? node.className : "",
        color: getComputedStyle(node).backgroundColor,
        parsed: color,
      });
      background = composite(color, background);
    }

    const foregroundColor = getComputedStyle(element, pseudoElement).getPropertyValue(
      colorProperty,
    );
    const foreground = composite(parseColor(foregroundColor), background);
    const linearChannel = (channel) => {
      const normalized = channel / 255;
      return normalized <= 0.04045
        ? normalized / 12.92
        : ((normalized + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (color) =>
      0.2126 * linearChannel(color.r) +
      0.7152 * linearChannel(color.g) +
      0.0722 * linearChannel(color.b);
    const foregroundLuminance = luminance(foreground);
    const backgroundLuminance = luminance(background);
    const ratio =
      (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
      (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);

    return {
      foreground: foregroundColor,
      background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
      ratio,
      backgroundLayers,
    };
  }, { colorProperty, pseudoElement });
}

function assertContrast(label, result, minimum, theme, viewport) {
  assert.ok(
    result.ratio >= minimum,
    `${label} contrast is ${result.ratio.toFixed(2)}:1 ` +
      `(minimum ${minimum}:1; ${JSON.stringify(result)}) ` +
      `in ${theme} theme at ${viewport}`,
  );
}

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
      configFile: path.join(designSystemDir, "vite.config.ts"),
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
  await page.goto(`${origin}/#page=month-picker`);
  await page.getByRole("button", { name: "Limpar mês" }).waitFor();

  for (const viewport of viewports) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });

    const clearButton = page.getByRole("button", { name: "Limpar mês" });
    const picker = clearButton.locator("xpath=../..");
    const pickerBounds = await page
      .locator(".max-w-\\[240px\\]")
      .first()
      .boundingBox();
    assert.ok(pickerBounds, `The narrow picker preview is visible at ${viewport.name}`);
    assert.ok(
      pickerBounds.width <= 240.5,
      `The narrow preview should stay at or below 240px, got ${pickerBounds.width}px`,
    );
    if (viewport.name === "240px narrow preview") {
      assert.ok(
        pickerBounds.width >= 239.5,
        `The narrow preview should render at 240px, got ${pickerBounds.width}px`,
      );
    }

    for (const theme of themes) {
      await page.getByRole("button", { name: theme.button, exact: true }).click();
      await page.waitForFunction(
        (rootClass) =>
          document.documentElement.classList.contains("dark") ===
          (rootClass === "dark"),
        theme.rootClass,
      );
      // Let the preview's transition-colors settle before measuring computed colors.
      await page.waitForTimeout(250);

      const monthButtons = picker.locator("button[aria-pressed]");
      const monthCount = await monthButtons.count();
      assert.equal(monthCount, 12, "The picker should show all 12 month labels");

      let selectedCount = 0;
      for (let index = 0; index < monthCount; index += 1) {
        const month = monthButtons.nth(index);
        const isSelected = (await month.getAttribute("aria-pressed")) === "true";
        selectedCount += Number(isSelected);
        const label = await month.getAttribute("aria-label");
        const result = await contrastFor(month);
        assertContrast(
          `${isSelected ? "Selected" : "Month"} label "${label}"`,
          result,
          textContrastMinimum,
          theme.name,
          viewport.name,
        );
      }
      assert.equal(selectedCount, 1, "Exactly one month should be selected");

      const yearLabel = picker.locator("strong");
      assertContrast(
        "Year label",
        await contrastFor(yearLabel),
        textContrastMinimum,
        theme.name,
        viewport.name,
      );

      for (const controlName of ["Ano anterior", "Próximo ano"]) {
        const control = picker.getByRole("button", { name: controlName });
        const result = await contrastFor(control.locator("svg"), "stroke");
        assertContrast(
          `${controlName} icon`,
          result,
          iconContrastMinimum,
          theme.name,
          viewport.name,
        );
      }

      assertContrast(
        "Clear action",
        await contrastFor(clearButton),
        textContrastMinimum,
        theme.name,
        viewport.name,
      );
      console.log(
        `Month picker contrast verified: ${theme.name} theme, ${viewport.name}.`,
      );
    }
  }

  for (const viewport of viewports) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });

    for (const theme of themes) {
      await page.goto(`${origin}/#page=overview`);
      await page.getByRole("button", { name: theme.button, exact: true }).click();
      await page.waitForFunction(
        (rootClass) =>
          document.documentElement.classList.contains("dark") ===
          (rootClass === "dark"),
        theme.rootClass,
      );

      const input = page.locator("#overview-name");
      await input.waitFor();
      assertContrast(
        "Text field border",
        await contrastFor(input, "border-top-color"),
        fieldBorderContrastMinimum,
        theme.name,
        viewport.name,
      );
      assertContrast(
        "Text field placeholder",
        await contrastFor(input, "color", "::placeholder"),
        textContrastMinimum,
        theme.name,
        viewport.name,
      );

      await input.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement?.id),
        "overview-name",
        "The text field should regain keyboard focus.",
      );
      assert.notEqual(
        await input.evaluate((element) => getComputedStyle(element).boxShadow),
        "none",
        `The text field focus ring should be visible in ${theme.name} theme.`,
      );

      await page.goto(`${origin}/#page=select`);
      await page.getByRole("button", { name: theme.button, exact: true }).click();
      await page.waitForFunction(
        (rootClass) =>
          document.documentElement.classList.contains("dark") ===
          (rootClass === "dark"),
        theme.rootClass,
      );

      const select = page.getByRole("combobox").first();
      await select.waitFor();
      assertContrast(
        "Select trigger border",
        await contrastFor(select, "border-top-color"),
        fieldBorderContrastMinimum,
        theme.name,
        viewport.name,
      );
      const disabledSelect = page.getByRole("combobox").nth(1);
      assert.equal(
        await disabledSelect.isDisabled(),
        true,
        "The disabled selector should remain disabled.",
      );
      assert.equal(
        await disabledSelect.evaluate((element) => getComputedStyle(element).opacity),
        "0.5",
        "The disabled selector should keep its distinct disabled appearance.",
      );
      console.log(
        `Field contrast, focus, and disabled states verified: ${theme.name} theme, ${viewport.name}.`,
      );
    }
  }
} finally {
  await browser?.close();
  await vite?.close();
}

console.log(
  "Month picker labels, selected state, year controls, and clear action meet contrast thresholds in both themes and viewports.",
);
