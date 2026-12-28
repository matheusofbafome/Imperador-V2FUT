import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cockpitDir = path.join(root, "artifacts/imperador-cockpit");
const apiDir = path.join(root, "artifacts/api-server");
const requireCockpit = createRequire(path.join(cockpitDir, "package.json"));
const requireApi = createRequire(path.join(apiDir, "package.json"));
const { build } = requireApi("esbuild");
const { createServer: createViteServer } = requireCockpit("vite");
const { chromium } = requireCockpit("@playwright/test");
const generatedApi = path.join(apiDir, ".test-dist", "project-stage-board-server.mjs");
const dataDir = await mkdtemp(path.join(os.tmpdir(), "imperador-project-stage-board-"));
let api;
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

async function sendCommand(page, command) {
  const result = await sendCommandResponse(page, command);
  assert.equal(
    result.status < 300,
    true,
    `Command ${command.type} failed: ${JSON.stringify(result.body)}`,
  );
  return result.body.receipt.entityId;
}

async function sendCommandResponse(page, command) {
  const csrfToken = await page.evaluate(async () => {
    const response = await fetch("/api/session");
    return (await response.json()).csrfToken;
  });
  const result = await page.evaluate(
    async ({ requestCommand, token }) => {
      const response = await fetch("/api/commands", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({
          operationId: crypto.randomUUID(),
          command: requestCommand,
        }),
      });
      return { status: response.status, body: await response.json() };
    },
    { requestCommand: command, token: csrfToken },
  );
  return result;
}

async function getState(page) {
  return page.evaluate(async () => {
    const response = await fetch("/api/state?scope=pessoal");
    if (!response.ok) throw new Error(`State request failed: ${response.status}`);
    return response.json();
  });
}

async function createFixture(page, label) {
  const projectId = await sendCommand(page, {
    type: "project.create",
    scope: "pessoal",
    name: `Quadro ${label}`,
    outcome: "Verificar movimentação sem perder dados",
  });
  const stageOne = await sendCommand(page, {
    type: "stage.create",
    scope: "pessoal",
    projectId,
    name: "Etapa inicial",
  });
  const stageTwo = await sendCommand(page, {
    type: "stage.create",
    scope: "pessoal",
    projectId,
    name: "Etapa seguinte",
  });
  await sendCommand(page, {
    type: "stage.create",
    scope: "pessoal",
    projectId,
    name: "Etapa final",
  });
  const firstPlannedDay = label === "desktop" ? 12 : 22;
  const tasks = [];
  for (const [index, method, status] of [
    [0, "drag", "open"],
    [1, "keyboard-kanban", "in_progress"],
    [2, "keyboard-list", "waiting"],
    [3, "selector", "open"],
    [4, "drag-cancel", "waiting"],
    [5, "escape-cancel", "in_progress"],
    [6, "stale-version", "open"],
  ]) {
    const plannedDate = `2027-02-${String(firstPlannedDay + index).padStart(2, "0")}`;
    const taskId = await sendCommand(page, {
      type: "task.create",
      scope: "pessoal",
      projectId,
      title: `Tarefa ${method} ${label}`,
      priority: "normal",
      dueDate: "2027-02-18",
      plannedDate,
      estimateMinutes: 30,
      parentTaskId: null,
      dependencyIds: [],
      inbox: false,
    });
    let state = await getState(page);
    let task = state.tasks.find((item) => item.id === taskId);
    assert.ok(task, `Created task ${method} should exist in the original records.`);
    await sendCommand(page, {
      type: "task.stage",
      scope: "pessoal",
      taskId,
      expectedVersion: task.version,
      stageId: stageOne,
    });
    if (status !== "open") {
      state = await getState(page);
      task = state.tasks.find((item) => item.id === taskId);
      await sendCommand(page, {
        type: "task.state",
        scope: "pessoal",
        taskId,
        expectedVersion: task.version,
        status,
        waitingReason: status === "waiting" ? "Aguardando retorno" : "",
      });
    }
    state = await getState(page);
    task = state.tasks.find((item) => item.id === taskId);
    await sendCommand(page, {
      type: "task.details",
      scope: "pessoal",
      taskId,
      expectedVersion: task.version,
      dueKind: "target",
      dueSource: "",
      dueTime: "15:30",
      plannedDate,
      plannedTime: "09:45",
      planningFlexible: false,
      restDayException: "",
    });
    tasks.push({ id: taskId, method, status, plannedDate });
  }
  return { projectId, stageOne, stageTwo, tasks };
}

try {
  await mkdir(path.dirname(generatedApi), { recursive: true });
  await build({
    entryPoints: [path.join(root, "scripts/tests/project-lifecycle-server.ts")],
    outfile: generatedApi,
    platform: "node",
    format: "esm",
    bundle: true,
    external: ["@electric-sql/pglite", "pg"],
  });
  const frontendPort = await unusedPort();
  const apiPort = await unusedPort();
  const frontendOrigin = `http://127.0.0.1:${frontendPort}`;
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const { startProjectLifecycleTestApi } = await import(generatedApi);
  api = await startProjectLifecycleTestApi(dataDir, frontendOrigin, apiPort);
  const previousPort = process.env.PORT;
  const previousBasePath = process.env.BASE_PATH;
  process.env.PORT = String(frontendPort);
  process.env.BASE_PATH = "/";
  try {
    vite = await createViteServer({
      configFile: path.join(cockpitDir, "vite.config.ts"),
      logLevel: "error",
      server: {
        host: "127.0.0.1",
        port: frontendPort,
        strictPort: true,
        proxy: { "/api": { target: apiOrigin, changeOrigin: false } },
      },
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

  async function verifyViewport({ name, viewport, touch, runAllMoves }) {
    const context = await browser.newContext({
      viewport,
      hasTouch: touch,
      deviceScaleFactor: touch ? 2 : 1,
    });
    await context.addInitScript(() =>
      localStorage.setItem("imperador.scope", "pessoal"),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route("**/api/accounts/status", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    await page.goto(frontendOrigin);
    await page.getByTestId("status-booting").waitFor({ state: "detached" });

    const fixture = await createFixture(page, name);
    await page.goto(`${frontendOrigin}/projetos/${fixture.projectId}/desenvolvimento`);
    await page.getByRole("button", { name: "Etapas e execução" }).click();
    await page.getByTestId("project-stage-board").waitFor();

    const activate = async (locator) =>
      touch ? locator.tap() : locator.click();
    const snapshotFor = async (taskId) => {
      const state = await getState(page);
      const task = state.tasks.find((item) => item.id === taskId);
      assert.ok(task, `Task ${taskId} must remain in its original record.`);
      return {
        id: task.id,
        status: task.status,
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        plannedDate: task.plannedDate,
        plannedTime: task.plannedTime,
        version: task.version,
        stageId: task.stageId,
      };
    };
    const verifyUnchanged = async (taskId, before, reason) => {
      const current = await snapshotFor(taskId);
      assert.deepEqual(
        current,
        before,
        `${reason} must preserve the task's stage, status, dates, and version.`,
      );
      await waitInStage(taskId, fixture.stageOne);
    };
    const verifyOnlyStageChanged = async (taskFixture) => {
      const current = await snapshotFor(taskFixture.id);
      assert.equal(current.stageId, fixture.stageTwo);
      assert.equal(current.status, taskFixture.status);
      assert.equal(current.dueDate, "2027-02-18");
      assert.equal(current.dueTime, "15:30");
      assert.equal(current.plannedDate, taskFixture.plannedDate);
      assert.equal(current.plannedTime, "09:45");
      const state = await getState(page);
      assert.equal(
        state.tasks.filter((item) => item.id === taskFixture.id).length,
        1,
        "Moving a task must not create another record.",
      );
    };
    const waitInStage = async (taskId, stageId) => {
      await page
        .getByTestId(`stage-column-${stageId}`)
        .getByTestId(`stage-task-${taskId}`)
        .waitFor();
    };

    const staleTask = fixture.tasks.find((task) => task.method === "stale-version");
    const staleVersion = (await snapshotFor(staleTask.id)).version;
    const updatedDueDate = name === "desktop" ? "2027-03-02" : "2027-03-12";
    const updatedPlannedDate = name === "desktop" ? "2027-03-05" : "2027-03-15";
    const updatedDueLabel = name === "desktop" ? "Prazo 02 de mar" : "Prazo 12 de mar";
    let currentState = await getState(page);
    let currentTask = currentState.tasks.find((item) => item.id === staleTask.id);
    await sendCommand(page, {
      type: "task.state",
      scope: "pessoal",
      taskId: staleTask.id,
      expectedVersion: currentTask.version,
      status: "in_progress",
      waitingReason: "",
    });
    currentState = await getState(page);
    currentTask = currentState.tasks.find((item) => item.id === staleTask.id);
    await sendCommand(page, {
      type: "task.configure",
      scope: "pessoal",
      taskId: staleTask.id,
      expectedVersion: currentTask.version,
      priority: currentTask.priority,
      dueDate: updatedDueDate,
      estimateMinutes: currentTask.estimateMinutes,
      parentTaskId: currentTask.parentTaskId,
      dependencyIds: currentTask.dependencyIds,
    });
    currentState = await getState(page);
    currentTask = currentState.tasks.find((item) => item.id === staleTask.id);
    await sendCommand(page, {
      type: "task.details",
      scope: "pessoal",
      taskId: staleTask.id,
      expectedVersion: currentTask.version,
      dueKind: "target",
      dueSource: "",
      dueTime: "17:15",
      plannedDate: updatedPlannedDate,
      plannedTime: "11:30",
      planningFlexible: false,
      restDayException: "",
    });

    const staleSelector = page.getByRole("button", {
      name: `Mover Tarefa stale-version ${name} para etapa`,
    });
    await activate(staleSelector);
    const staleMoveResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/commands") &&
        response.request().method() === "POST" &&
        response.status() === 409,
    );
    await activate(page.getByRole("option", { name: "Etapa seguinte", exact: true }));
    const staleMoveResponse = await staleMoveResponsePromise;
    const staleMoveBody = await staleMoveResponse.json();
    assert.equal(
      staleMoveBody.code,
      "VERSION_CONFLICT",
      "The server must reject a stage move based on an outdated task version.",
    );
    await page
      .getByText("Este registro mudou. Consulte a versão atual antes de alterar.", {
        exact: true,
      })
      .waitFor();
    await waitInStage(staleTask.id, fixture.stageOne);
    await page
      .getByTestId(`stage-column-${fixture.stageTwo}`)
      .getByTestId(`stage-task-${staleTask.id}`)
      .waitFor({ state: "detached" });
    await page
      .getByTestId(`stage-task-${staleTask.id}`)
      .getByText("Em andamento", { exact: true })
      .waitFor();
    await page
      .getByTestId(`stage-task-${staleTask.id}`)
      .getByText(updatedDueLabel, { exact: true })
      .waitFor();
    const afterStaleMove = await snapshotFor(staleTask.id);
    assert.equal(afterStaleMove.version, staleVersion + 3);
    assert.equal(afterStaleMove.stageId, fixture.stageOne);
    assert.equal(afterStaleMove.status, "in_progress");
    assert.equal(afterStaleMove.dueDate, updatedDueDate);
    assert.equal(afterStaleMove.dueTime, "17:15");
    assert.equal(afterStaleMove.plannedDate, updatedPlannedDate);
    assert.equal(afterStaleMove.plannedTime, "11:30");

    if (runAllMoves) {
      await page.getByTestId("view-kanban").click();
      const dragTask = fixture.tasks.find((task) => task.method === "drag");
      const dragHandle = page.getByRole("button", {
        name: `Arrastar Tarefa drag ${name}. Use espaço para levantar, setas para mover entre etapas, espaço para soltar.`,
      });
      const handleBox = await dragHandle.boundingBox();
      const targetBox = await page
        .getByTestId(`stage-column-${fixture.stageTwo}`)
        .boundingBox();
      assert.ok(handleBox && targetBox, "Drag source and destination must be visible.");
      await page.mouse.move(
        handleBox.x + handleBox.width / 2,
        handleBox.y + handleBox.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        targetBox.x + targetBox.width / 2,
        targetBox.y + 70,
        { steps: 12 },
      );
      await page.mouse.up();
      await waitInStage(dragTask.id, fixture.stageTwo);
      await verifyOnlyStageChanged(dragTask);

      const keyboardTask = fixture.tasks.find(
        (task) => task.method === "keyboard-kanban",
      );
      const keyboardHandle = page.getByRole("button", {
        name: `Arrastar Tarefa keyboard-kanban ${name}. Use espaço para levantar, setas para mover entre etapas, espaço para soltar.`,
      });
      await keyboardHandle.focus();
      await page.keyboard.press("Space");
      await page.locator('[data-dragging="true"]').waitFor();
      await page.waitForTimeout(50);
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(
        (stageId) =>
          [...document.querySelectorAll("[aria-live]")].some((element) =>
            element.textContent?.includes(`moved over droppable area ${stageId}`),
          ),
        fixture.stageTwo,
      );
      await page.keyboard.press("Space");
      await waitInStage(keyboardTask.id, fixture.stageTwo);
      await verifyOnlyStageChanged(keyboardTask);

      const listKeyboardTask = fixture.tasks.find(
        (task) => task.method === "keyboard-list",
      );
      await page.getByTestId("view-list").click();
      const listKeyboardHandle = page.getByRole("button", {
        name: `Arrastar Tarefa keyboard-list ${name}. Use espaço para levantar, setas para mover entre etapas, espaço para soltar.`,
      });
      await listKeyboardHandle.focus();
      await page.keyboard.press("Space");
      await page.locator('[data-dragging="true"]').waitFor();
      await page.waitForTimeout(50);
      await page.keyboard.press("ArrowDown");
      await page.waitForFunction(
        (stageId) =>
          [...document.querySelectorAll("[aria-live]")].some((element) =>
            element.textContent?.includes(`moved over droppable area ${stageId}`),
          ),
        fixture.stageTwo,
      );
      await page.keyboard.press("Space");
      await waitInStage(listKeyboardTask.id, fixture.stageTwo);
      await verifyOnlyStageChanged(listKeyboardTask);

      const outsideTask = fixture.tasks.find((task) => task.method === "drag-cancel");
      const outsideBefore = await snapshotFor(outsideTask.id);
      const outsideHandle = page.getByRole("button", {
        name: `Arrastar Tarefa drag-cancel ${name}. Use espaço para levantar, setas para mover entre etapas, espaço para soltar.`,
      });
      const outsideHandleBox = await outsideHandle.boundingBox();
      assert.ok(outsideHandleBox, "The task to cancel must be visible.");
      await page.mouse.move(
        outsideHandleBox.x + outsideHandleBox.width / 2,
        outsideHandleBox.y + outsideHandleBox.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(2, 2, { steps: 8 });
      await page.mouse.up();
      await page
        .locator(`[data-testid="stage-task-${outsideTask.id}"][data-dragging="false"]`)
        .waitFor();
      await verifyUnchanged(outsideTask.id, outsideBefore, "Dropping outside the board");

      await page.getByTestId("view-kanban").click();
      const escapeTask = fixture.tasks.find((task) => task.method === "escape-cancel");
      const escapeBefore = await snapshotFor(escapeTask.id);
      const escapeHandle = page.getByRole("button", {
        name: `Arrastar Tarefa escape-cancel ${name}. Use espaço para levantar, setas para mover entre etapas, espaço para soltar.`,
      });
      await escapeHandle.focus();
      await page.keyboard.press("Space");
      await page.locator('[data-dragging="true"]').waitFor();
      await page.waitForTimeout(50);
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(
        (stageId) =>
          [...document.querySelectorAll("[aria-live]")].some((element) =>
            element.textContent?.includes(`moved over droppable area ${stageId}`),
          ),
        fixture.stageTwo,
      );
      await page.keyboard.press("Escape");
      await page
        .locator(`[data-testid="stage-task-${escapeTask.id}"][data-dragging="false"]`)
        .waitFor();
      await verifyUnchanged(escapeTask.id, escapeBefore, "Cancelling with Escape");
    }

    const selectorTask = fixture.tasks.find((task) => task.method === "selector");
    const selector = page.getByRole("button", {
      name: `Mover Tarefa selector ${name} para etapa`,
    });
    await activate(selector);
    await activate(page.getByRole("option", { name: "Etapa seguinte", exact: true }));
    await waitInStage(selectorTask.id, fixture.stageTwo);
    await verifyOnlyStageChanged(selectorTask);

    if (touch) {
      await page.getByTestId("view-kanban").tap();
      const boardColumns = page.locator('[data-view="kanban"]');
      const canScrollColumns = await boardColumns.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      );
      assert.equal(canScrollColumns, true, "Tablet stages must remain horizontally scrollable inside the board.");
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
        false,
        "Tablet board must not force the full page to scroll horizontally.",
      );
    }

    await activate(
      page.getByTestId(`stage-task-${selectorTask.id}`).getByRole("link", {
        name: `Tarefa selector ${name}`,
        exact: true,
      }),
    );
    await page.getByTestId("input-task-title").waitFor();
    assert.equal(
      await page.getByTestId("input-task-title").inputValue(),
      `Tarefa selector ${name}`,
      "Opening a board card must show the existing task record.",
    );
    assert.equal(
      new URL(page.url()).searchParams.get("id"),
      selectorTask.id,
      "The task drawer URL must keep the original task ID.",
    );
    const afterOpen = await getState(page);
    assert.equal(
      afterOpen.tasks.filter((item) => item.id === selectorTask.id).length,
      1,
      "Opening a task must not create a duplicate.",
    );
    assert.deepEqual(pageErrors, [], `Browser errors at ${viewport.width}px: ${pageErrors.join("; ")}`);
    await context.close();
    console.log(
      `Stage movement and original task record verified at ${viewport.width}x${viewport.height} (${touch ? "tablet touch" : "desktop keyboard/mouse"}).`,
    );
  }

  await verifyViewport({
    name: "desktop",
    viewport: { width: 1440, height: 1000 },
    touch: false,
    runAllMoves: true,
  });
  await verifyViewport({
    name: "tablet",
    viewport: { width: 1024, height: 1366 },
    touch: true,
    runAllMoves: false,
  });
} finally {
  await browser?.close();
  await vite?.close();
  await api?.close();
  await rm(generatedApi, { force: true });
  await rm(dataDir, { recursive: true, force: true });
}
