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

const generatedApi = path.join(apiDir, ".test-dist", "project-lifecycle-server.mjs");
const generatedApiDir = path.dirname(generatedApi);
await mkdir(generatedApiDir, { recursive: true });
const tempData = await mkdtemp(path.join(os.tmpdir(), "imperador-project-lifecycle-"));

let api;
let vite;
let browser;
try {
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
  api = await startProjectLifecycleTestApi(tempData, frontendOrigin, apiPort);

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
        proxy: {
          "/api": {
            target: apiOrigin,
            changeOrigin: false,
          },
        },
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
    executablePath: process.env.CHROMIUM_PATH || "/repl/tools/bin/chromium",
    headless: true,
  });

  async function exerciseLifecycle({ name, viewport, touch }) {
    const context = await browser.newContext({
      viewport,
      hasTouch: touch,
      deviceScaleFactor: touch ? 2 : 1,
    });
    await context.addInitScript(() => {
      if (!localStorage.getItem("imperador.scope")) {
        localStorage.setItem("imperador.scope", "pessoal");
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("response", async (response) => {
      if (response.url().includes("/api/commands") && response.status() >= 400) {
        console.error(`[API ${response.status()}] ${(await response.text()).slice(0, 1200)}`);
      }
    });
    // Single-user fixtures report account mode as unavailable (404); /api/session still creates a real
    // local session cookie, and every write in this test uses its CSRF token.
    await page.route("**/api/accounts/status", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    const activate = async (locator) => {
      if (touch) await locator.tap();
      else await locator.click();
    };
    const enter = async (locator) => {
      await locator.focus();
      await page.keyboard.press("Enter");
    };
    const sendCommand = async (command) => {
      const csrfToken = await page.evaluate(async () => {
        const response = await fetch("/api/session");
        return (await response.json()).csrfToken;
      });
      return page.evaluate(
        async ({ command: requestCommand, csrfToken: token }) => {
          const response = await fetch("/api/commands", {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": token,
            },
            body: JSON.stringify({
              operationId: crypto.randomUUID(),
              command: requestCommand,
            }),
          });
          return { status: response.status, body: await response.json() };
        },
        { command, csrfToken },
      );
    };

    await page.goto(`${frontendOrigin}/projetos`);
    await page.getByTestId("text-page-title").waitFor();
    await page.getByTestId("button-new-project").waitFor();
    if (touch) await activate(page.getByTestId("button-new-project"));
    else await enter(page.getByTestId("button-new-project"));

    await page.getByTestId("input-project-name").fill(name);
    await page.getByTestId("input-project-outcome").fill("Entrega persistida após recarregar");
    if (touch) await activate(page.getByTestId("button-submit-project"));
    else await enter(page.getByTestId("button-submit-project"));

    const drawer = page.getByTestId("drawer-project");
    await drawer.waitFor();
    await page.getByTestId("text-project-name").getByText(name, { exact: true }).waitFor();
    const personalProjectId = new URL(page.url()).searchParams.get("id");
    assert.ok(personalProjectId, "A criação pessoal deve abrir o projeto recém-criado.");

    // Two records with the same visible name must remain independently addressable by scope.
    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-profissional"));
    await activate(page.getByTestId("button-new-project"));
    await page.getByTestId("input-project-name").fill(name);
    await page.getByTestId("input-project-outcome").fill("Registro profissional independente");
    await activate(page.getByTestId("button-submit-project"));
    await drawer.waitFor();
    await page.getByTestId("text-project-name").getByText(name, { exact: true }).waitFor();
    const professionalProjectId = new URL(page.url()).searchParams.get("id");
    assert.ok(professionalProjectId, "A criação profissional deve abrir o projeto recém-criado.");
    assert.notEqual(professionalProjectId, personalProjectId, "Os âmbitos devem criar registros distintos.");

    const linkedTaskTitle = `Tarefa vinculada ${name}`;
    const linkedMilestoneTitle = `Marco vinculado ${name}`;
    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    await page.getByTestId("input-project-task").fill(linkedTaskTitle);
    await activate(page.getByTestId("button-add-project-task"));
    const professionalTaskLink = page.getByRole("link", { name: linkedTaskTitle, exact: true });
    await professionalTaskLink.waitFor();
    const professionalTaskId = new URL(
      await professionalTaskLink.getAttribute("href"),
      frontendOrigin,
    ).searchParams.get("id");
    assert.ok(professionalTaskId, "A tarefa profissional deve permanecer vinculada ao projeto.");
    await activate(page.getByRole("button", { name: /^Etapas/ }));
    await page.getByTestId("input-milestone-title").fill(linkedMilestoneTitle);
    await page.getByPlaceholder("Critério de aceitação do marco").fill("Critério profissional original");
    await activate(page.getByTestId("button-add-milestone"));
    const professionalMilestoneRow = page
      .locator('[data-testid^="row-milestone-"]')
      .filter({ hasText: linkedMilestoneTitle });
    await professionalMilestoneRow.waitFor();
    const professionalMilestoneId = (await professionalMilestoneRow.getAttribute("data-testid")).replace(
      "row-milestone-",
      "",
    );

    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-pessoal"));
    await page.getByTestId(`card-project-${personalProjectId}`).waitFor();
    await activate(page.getByTestId(`card-project-${personalProjectId}`));
    await drawer.waitFor();
    await page.getByTestId("text-project-name").getByText(name, { exact: true }).waitFor();
    // Persisted create data must return from the API after a full browser reload.
    await page.reload();
    await drawer.waitFor();
    await page.getByTestId("text-project-name").getByText(name, { exact: true }).waitFor();
    await drawer.getByText("Entrega persistida após recarregar", { exact: true }).waitFor();
    await activate(page.getByTestId("button-close-drawer"));
    await drawer.waitFor({ state: "detached" });
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await activate(page.getByTestId(`card-project-${personalProjectId}`));
    await drawer.waitFor();
    await page.getByTestId("text-project-name").getByText(name, { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
      "A tela do projeto não deve exigir rolagem horizontal no tamanho testado.",
    );

    // Two independent authenticated browser sessions edit the same project.
    const concurrentContext = await browser.newContext({
      viewport,
      hasTouch: touch,
      deviceScaleFactor: touch ? 2 : 1,
    });
    await concurrentContext.addInitScript(() => {
      if (!localStorage.getItem("imperador.scope")) {
        localStorage.setItem("imperador.scope", "pessoal");
      }
    });
    const concurrentPage = await concurrentContext.newPage();
    concurrentPage.setDefaultTimeout(10_000);
    await concurrentPage.route("**/api/accounts/status", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    try {
      await concurrentPage.goto(`${frontendOrigin}/projetos?id=${personalProjectId}`);
      const concurrentDrawer = concurrentPage.getByTestId("drawer-project");
      await concurrentDrawer.waitFor();
      await concurrentPage.getByTestId("project-registry").waitFor();

      const [firstSession, secondSession] = await Promise.all([
        page.evaluate(async () => (await fetch("/api/session")).json()),
        concurrentPage.evaluate(async () => (await fetch("/api/session")).json()),
      ]);
      assert.notEqual(
        firstSession.csrfToken,
        secondSession.csrfToken,
        "Cada navegador deve usar uma sessão autenticada independente.",
      );

      const remoteName = `${name} alterado na sessão B`;
      const remoteOutcome = "Resultado gravado pela sessão B";
      const remoteCriteria = "Critérios gravados pela sessão B";
      const concurrentRegistry = concurrentPage.getByTestId("project-registry");
      await concurrentRegistry.locator("input").nth(0).fill(remoteName);
      await concurrentRegistry.locator("input").nth(1).fill(remoteOutcome);
      await concurrentRegistry.locator("textarea").nth(0).fill(remoteCriteria);
      await activate(concurrentRegistry.getByTestId("button-save-project-details"));
      await concurrentPage.getByText("Projeto salvo.", { exact: true }).waitFor();

      const localDraftName = `${name} rascunho da sessão A`;
      const localDraftOutcome = "Rascunho local que não pode desaparecer";
      const localDraftCriteria = "Critérios locais ainda não enviados";
      const registry = page.getByTestId("project-registry");
      await registry.locator("input").nth(0).fill(localDraftName);
      await registry.locator("input").nth(1).fill(localDraftOutcome);
      await registry.locator("textarea").nth(0).fill(localDraftCriteria);

      const conflictResponsePromise = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/v1/projects/${personalProjectId}/editor`) &&
          response.status() === 409,
      );
      await activate(registry.getByTestId("button-save-project-details"));
      const conflictResponse = await conflictResponsePromise;
      const conflictBody = await conflictResponse.json();
      assert.equal(
        conflictBody.code,
        "VERSION_CONFLICT",
        "A gravação desatualizada deve ser rejeitada como conflito de versão.",
      );
      await drawer
        .getByText("Este registro mudou. Consulte a versão atual antes de alterar.", {
          exact: true,
        })
        .waitFor();
      assert.equal(
        await registry.locator("input").nth(0).inputValue(),
        localDraftName,
        "O conflito deve manter visível o nome do rascunho local.",
      );
      assert.equal(
        await registry.locator("input").nth(1).inputValue(),
        localDraftOutcome,
        "O conflito deve manter visível o resultado do rascunho local.",
      );
      assert.equal(
        await registry.locator("textarea").nth(0).inputValue(),
        localDraftCriteria,
        "O conflito deve manter visíveis os critérios do rascunho local.",
      );

      const persistedProject = await concurrentPage.evaluate(async (projectId) => {
        const response = await fetch("/api/state?scope=pessoal");
        const state = await response.json();
        return state.projects.find((project) => project.id === projectId);
      }, personalProjectId);
      assert.deepEqual(
        {
          name: persistedProject.name,
          outcome: persistedProject.outcome,
          criteria: persistedProject.criteria,
        },
        { name: remoteName, outcome: remoteOutcome, criteria: remoteCriteria },
        "A tentativa em conflito não deve substituir as alterações salvas pela outra sessão.",
      );

      const loadCurrentVersion = page.getByRole("button", {
        name: "Descartar rascunho e carregar versão atual",
      });
      await loadCurrentVersion.waitFor();
      await activate(loadCurrentVersion);
      await page.waitForFunction(
        ({ selector, expectedName }) =>
          document.querySelector(selector)?.querySelector("input")?.value === expectedName,
        { selector: '[data-testid="project-registry"]', expectedName: remoteName },
      );
      assert.equal(await registry.locator("input").nth(1).inputValue(), remoteOutcome);
      assert.equal(await registry.locator("textarea").nth(0).inputValue(), remoteCriteria);

      const closeDraftName = `${remoteName} rascunho local`;
      await registry.locator("input").nth(0).fill(closeDraftName);
      await activate(page.getByTestId("button-close-drawer"));
      const closeDraftDialog = page.getByRole("dialog", {
        name: "Descartar as alterações do projeto?",
      });
      await closeDraftDialog.waitFor();
      await activate(closeDraftDialog.getByRole("button", { name: "Continuar editando" }));
      await closeDraftDialog.waitFor({ state: "detached" });
      assert.equal(
        await registry.locator("input").nth(0).inputValue(),
        closeDraftName,
        "Continuar editando deve manter o nome do rascunho.",
      );
      assert.equal(
        await registry.locator("input").nth(1).inputValue(),
        remoteOutcome,
        "Continuar editando deve manter o resultado do rascunho.",
      );
      assert.equal(
        await registry.locator("textarea").nth(0).inputValue(),
        remoteCriteria,
        "Continuar editando deve manter os critérios do rascunho.",
      );

      await activate(page.getByTestId("button-close-drawer"));
      await closeDraftDialog.waitFor();
      await activate(closeDraftDialog.getByTestId("button-discard-project-draft"));
      await drawer.waitFor({ state: "detached" });
      await activate(page.getByTestId(`card-project-${personalProjectId}`));
      await drawer.waitFor();
      await page.waitForFunction(
        ({ selector, expectedName }) =>
          document.querySelector(selector)?.querySelector("input")?.value === expectedName,
        { selector: '[data-testid="project-registry"]', expectedName: remoteName },
      );
      assert.equal(await registry.locator("input").nth(1).inputValue(), remoteOutcome);
      assert.equal(await registry.locator("textarea").nth(0).inputValue(), remoteCriteria);
    } finally {
      await concurrentContext.close();
    }

    const registry = page.getByTestId("project-registry");
    await registry.locator("input").nth(0).fill(`${name} editado`);
    await registry.locator("input").nth(1).fill("Resultado editado e persistente");
    await registry.locator("textarea").nth(0).fill("Critério comprovado antes do encerramento");
    await activate(registry.getByRole("button", { name: "Salvar alterações" }));
    await page.getByText("Projeto salvo.", { exact: true }).waitFor();
    await page.reload();
    await page.getByTestId("text-project-name").getByText(`${name} editado`, { exact: true }).waitFor();
    await drawer.getByText("Resultado editado e persistente", { exact: true }).waitFor();
    assert.equal(
      await page.getByTestId("project-registry").locator("textarea").nth(0).inputValue(),
      "Critério comprovado antes do encerramento",
      "Critério editado deve permanecer depois de recarregar.",
    );

    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    await page.getByTestId("input-project-task").fill(linkedTaskTitle);
    await activate(page.getByTestId("button-add-project-task"));
    const personalTaskLink = drawer.getByRole("link", { name: linkedTaskTitle, exact: true });
    await personalTaskLink.waitFor();
    const personalTaskUrl = await personalTaskLink.getAttribute("href");
    const personalTaskId = new URL(personalTaskUrl, frontendOrigin).searchParams.get("id");
    assert.ok(personalTaskId, "A tarefa pessoal deve continuar vinculada e abrir seu editor.");
    const personalTaskVersion = await page.evaluate(async (taskId) => {
      const response = await fetch("/api/state?scope=pessoal");
      const state = await response.json();
      return state.tasks.find((task) => task.id === taskId)?.version;
    }, personalTaskId);
    assert.ok(personalTaskVersion, "A tarefa recém-criada deve estar disponível no estado do servidor.");

    const crossScopeMove = await sendCommand({
      type: "task.batch",
      scope: "pessoal",
      items: [{ taskId: personalTaskId, expectedVersion: personalTaskVersion }],
      patch: { projectId: professionalProjectId },
    });
    assert.equal(crossScopeMove.status, 404, "A tarefa não deve aceitar o projeto do âmbito oposto.");
    assert.equal(crossScopeMove.body.code, "NOT_FOUND");
    await page.reload();
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    await personalTaskLink.waitFor();
    assert.ok(
      await personalTaskLink.getAttribute("href"),
      "Depois de recarregar, a tarefa ainda deve estar vinculada ao projeto pessoal original.",
    );

    await page.goto(new URL(personalTaskUrl, frontendOrigin).toString());
    const taskEditor = page.getByTestId("drawer-task");
    await taskEditor.waitFor();

    // Two independent authenticated browser sessions edit the same task.
    const concurrentTaskContext = await browser.newContext({
      viewport,
      hasTouch: touch,
      deviceScaleFactor: touch ? 2 : 1,
    });
    await concurrentTaskContext.addInitScript(() => {
      if (!localStorage.getItem("imperador.scope")) {
        localStorage.setItem("imperador.scope", "pessoal");
      }
    });
    const concurrentTaskPage = await concurrentTaskContext.newPage();
    concurrentTaskPage.setDefaultTimeout(10_000);
    await concurrentTaskPage.route("**/api/accounts/status", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    const activateConcurrentTask = async (locator) => {
      if (touch) await locator.tap();
      else await locator.click();
    };
    try {
      await concurrentTaskPage.goto(new URL(personalTaskUrl, frontendOrigin).toString());
      const concurrentTaskEditor = concurrentTaskPage.getByTestId("drawer-task");
      await concurrentTaskEditor.waitFor();

      const [taskSessionA, taskSessionB] = await Promise.all([
        page.evaluate(async () => (await fetch("/api/session")).json()),
        concurrentTaskPage.evaluate(async () => (await fetch("/api/session")).json()),
      ]);
      assert.notEqual(
        taskSessionA.csrfToken,
        taskSessionB.csrfToken,
        "Cada editor de tarefa deve usar uma sessão autenticada independente.",
      );

      const taskVersionA = await page.evaluate(async (taskId) => {
        const response = await fetch("/api/state?scope=pessoal");
        const state = await response.json();
        return state.tasks.find((task) => task.id === taskId)?.version;
      }, personalTaskId);
      const taskVersionB = await concurrentTaskPage.evaluate(async (taskId) => {
        const response = await fetch("/api/state?scope=pessoal");
        const state = await response.json();
        return state.tasks.find((task) => task.id === taskId)?.version;
      }, personalTaskId);
      assert.equal(
        taskVersionA,
        taskVersionB,
        "As duas sessões devem abrir a mesma versão inicial da tarefa.",
      );

      const remoteTaskTitle = `${linkedTaskTitle} salvo na sessão B`;
      const remoteTaskNotes = "Notas gravadas pela sessão B";
      await concurrentTaskPage.getByTestId("input-task-title").fill(remoteTaskTitle);
      await concurrentTaskEditor.locator("textarea").first().fill(remoteTaskNotes);
      await activateConcurrentTask(
        concurrentTaskPage.getByTestId("button-save-task-details"),
      );
      await concurrentTaskPage.getByText("Tarefa salva.", { exact: true }).waitFor();

      const localTaskDraftTitle = `${linkedTaskTitle} rascunho local da sessão A`;
      const localTaskDraftNotes = "Notas locais que devem permanecer visíveis";
      await page.getByTestId("input-task-title").fill(localTaskDraftTitle);
      await taskEditor.locator("textarea").first().fill(localTaskDraftNotes);

      const taskConflictResponsePromise = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/v1/tasks/${personalTaskId}/editor`) &&
          response.status() === 409,
      );
      await activate(page.getByTestId("button-save-task-details"));
      const taskConflictResponse = await taskConflictResponsePromise;
      const taskConflictBody = await taskConflictResponse.json();
      assert.equal(
        taskConflictBody.code,
        "VERSION_CONFLICT",
        "A gravação desatualizada da tarefa deve ser rejeitada como conflito de versão.",
      );
      await taskEditor
        .getByText("Este registro mudou. Consulte a versão atual antes de alterar.", {
          exact: true,
        })
        .waitFor();
      assert.equal(
        await page.getByTestId("input-task-title").inputValue(),
        localTaskDraftTitle,
        "O conflito deve manter visível o título do rascunho local.",
      );
      assert.equal(
        await taskEditor.locator("textarea").first().inputValue(),
        localTaskDraftNotes,
        "O conflito deve manter visíveis as notas do rascunho local.",
      );

      const persistedTask = await concurrentTaskPage.evaluate(async (taskId) => {
        const response = await fetch("/api/state?scope=pessoal");
        const state = await response.json();
        return state.tasks.find((task) => task.id === taskId);
      }, personalTaskId);
      assert.deepEqual(
        { title: persistedTask.title, notes: persistedTask.notes },
        { title: remoteTaskTitle, notes: remoteTaskNotes },
        "A gravação em conflito não deve substituir os dados salvos pela outra sessão.",
      );

      const loadLatestTask = page.getByRole("button", {
        name: "Descartar rascunho e carregar versão atual",
      });
      await loadLatestTask.waitFor();
      await activate(loadLatestTask);
      await page.waitForFunction(
        (expectedTitle) =>
          document.querySelector('[data-testid="input-task-title"]')?.value ===
          expectedTitle,
        remoteTaskTitle,
      );
      assert.equal(
        await taskEditor.locator("textarea").first().inputValue(),
        remoteTaskNotes,
        "A ação explícita de recarregar deve mostrar as notas mais recentes.",
      );
    } finally {
      await concurrentTaskContext.close();
    }

    await page.getByTestId("input-task-title").fill(`${linkedTaskTitle} editada`);
    await activate(page.getByTestId("button-save-task-details"));
    await page.getByText("Tarefa salva.", { exact: true }).waitFor();
    await page.reload();
    await page.getByTestId("input-task-title").waitFor();
    assert.equal(
      await page.getByTestId("input-task-title").inputValue(),
      `${linkedTaskTitle} editada`,
      "A edição da tarefa pessoal deve persistir após recarregar.",
    );

    await page.goto(`${frontendOrigin}/projetos?id=${personalProjectId}`);
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Etapas/ }));
    await page.getByTestId("input-milestone-title").fill(linkedMilestoneTitle);
    await page.getByPlaceholder("Critério de aceitação do marco").fill("Critério pessoal original");
    await activate(page.getByTestId("button-add-milestone"));
    const personalMilestoneRow = page
      .locator('[data-testid^="row-milestone-"]')
      .filter({ hasText: linkedMilestoneTitle });
    await personalMilestoneRow.waitFor();
    const personalMilestoneId = (await personalMilestoneRow.getAttribute("data-testid")).replace(
      "row-milestone-",
      "",
    );

    // A valid ID from one scope must not authorize writes submitted to the other.
    for (const [scope, taskId, milestoneId] of [
      ["pessoal", personalTaskId, personalMilestoneId],
      ["profissional", professionalTaskId, professionalMilestoneId],
    ]) {
      const wrongScope = scope === "pessoal" ? "profissional" : "pessoal";
      const taskUpdate = await sendCommand({
        type: "task.update",
        scope: wrongScope,
        taskId,
        expectedVersion: 1,
        title: `Alteração indevida ${scope}`,
      });
      assert.equal(taskUpdate.status, 404, "A atualização da tarefa deve rejeitar o âmbito oposto.");
      assert.equal(taskUpdate.body.code, "NOT_FOUND");

      const milestoneUpdate = await sendCommand({
        type: "milestone.update",
        scope: wrongScope,
        milestoneId,
        expectedVersion: 1,
        title: `Alteração indevida ${scope}`,
        criteria: `Critério indevido ${scope}`,
        dueDate: null,
        evidence: "Evidência indevida",
        status: "achieved",
      });
      assert.equal(milestoneUpdate.status, 404, "A atualização do marco deve rejeitar o âmbito oposto.");
      assert.equal(milestoneUpdate.body.code, "NOT_FOUND");
    }

    // Reload each scope from the server and confirm both records retained their titles and states.
    await page.reload();
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    assert.equal(
      await page.getByTestId(`button-toggle-task-${personalTaskId}`).getAttribute("data-done"),
      "false",
      "A tentativa no âmbito errado não deve concluir a tarefa pessoal.",
    );
    await activate(page.getByRole("button", { name: /^Etapas/ }));
    await personalMilestoneRow
      .getByRole("button", { name: `Marcar marco ${linkedMilestoneTitle} como atingido` })
      .waitFor();
    assert.equal(
      await personalMilestoneRow.getByLabel(`Critério do marco ${linkedMilestoneTitle}`).inputValue(),
      "Critério pessoal original",
      "O título e o critério do marco pessoal devem permanecer inalterados.",
    );

    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-profissional"));
    await page.getByTestId(`card-project-${professionalProjectId}`).waitFor();
    await activate(page.getByTestId(`card-project-${professionalProjectId}`));
    await drawer.waitFor();
    await page.reload();
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    assert.equal(
      await page.getByTestId(`button-toggle-task-${professionalTaskId}`).getAttribute("data-done"),
      "false",
      "A tentativa no âmbito errado não deve concluir a tarefa profissional.",
    );
    await activate(page.getByRole("button", { name: /^Etapas/ }));
    const unchangedProfessionalMilestone = page.getByTestId(
      `row-milestone-${professionalMilestoneId}`,
    );
    await unchangedProfessionalMilestone
      .getByRole("button", { name: `Marcar marco ${linkedMilestoneTitle} como atingido` })
      .waitFor();
    assert.equal(
      await unchangedProfessionalMilestone
        .getByLabel(`Critério do marco ${linkedMilestoneTitle}`)
        .inputValue(),
      "Critério profissional original",
      "O título e o critério do marco profissional devem permanecer inalterados.",
    );

    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-pessoal"));
    await page.getByTestId(`card-project-${personalProjectId}`).waitFor();
    await activate(page.getByTestId(`card-project-${personalProjectId}`));
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Etapas/ }));
    const personalMilestoneCriteria = personalMilestoneRow.getByLabel(
      `Critério do marco ${linkedMilestoneTitle}`,
    );
    await personalMilestoneCriteria.fill("Critério pessoal editado");
    await personalMilestoneRow
      .getByLabel(`Evidência do marco ${linkedMilestoneTitle}`)
      .fill("Evidência pessoal confirmada");
    await activate(page.getByTestId(`button-toggle-milestone-${personalMilestoneId}`));
    await personalMilestoneRow
      .getByRole("button", { name: `Reabrir marco ${linkedMilestoneTitle}` })
      .waitFor();
    assert.match(
      await personalMilestoneRow.innerText(),
      /Critério pessoal editado/,
      "A edição do critério pessoal deve aparecer no marco.",
    );

    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    await activate(page.getByTestId(`button-toggle-task-${personalTaskId}`));
    await page.waitForFunction(
      (id) => document.querySelector(`[data-testid="button-toggle-task-${id}"]`)?.getAttribute("data-done") === "true",
      personalTaskId,
    );
    assert.equal(
      await page.getByTestId(`button-toggle-task-${personalTaskId}`).getAttribute("data-done"),
      "true",
      "A tarefa pessoal deve ser concluída sem atingir a tarefa profissional.",
    );
    await page.reload();
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    assert.equal(
      await page.getByTestId(`button-toggle-task-${personalTaskId}`).getAttribute("data-done"),
      "true",
      "A conclusão da tarefa pessoal deve persistir após recarregar.",
    );
    await activate(page.getByRole("button", { name: /^Etapas/ }));
    await page
      .getByTestId(`row-milestone-${personalMilestoneId}`)
      .getByRole("button", { name: `Reabrir marco ${linkedMilestoneTitle}` })
      .waitFor();
    assert.match(
      await page.getByTestId(`row-milestone-${personalMilestoneId}`).innerText(),
      /Critério pessoal editado/,
      "A edição do critério e o marco atingido devem persistir após recarregar.",
    );
    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-profissional"));
    await page.getByTestId(`card-project-${professionalProjectId}`).waitFor();
    await activate(page.getByTestId(`card-project-${professionalProjectId}`));
    await drawer.waitFor();
    await page.reload();
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Tarefas/ }));
    const professionalTaskButton = page.getByRole("link", { name: linkedTaskTitle, exact: true });
    await professionalTaskButton.waitFor();
    assert.equal(
      await page.getByTestId(`button-toggle-task-${professionalTaskId}`).getAttribute("data-done"),
      "false",
      "A tarefa profissional deve permanecer aberta após editar e concluir a tarefa pessoal.",
    );
    await activate(page.getByRole("button", { name: /^Etapas/ }));
    const reloadedProfessionalMilestone = page.getByTestId(
      `row-milestone-${professionalMilestoneId}`,
    );
    await reloadedProfessionalMilestone
      .getByRole("button", { name: `Marcar marco ${linkedMilestoneTitle} como atingido` })
      .waitFor();
    assert.match(
      await reloadedProfessionalMilestone.innerText(),
      /Critério profissional original/,
      "O critério profissional deve permanecer inalterado após recarregar.",
    );
    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-pessoal"));
    await page.getByTestId(`card-project-${personalProjectId}`).waitFor();
    await activate(page.getByTestId(`card-project-${personalProjectId}`));
    await drawer.waitFor();
    await activate(page.getByRole("button", { name: /^Visão e Detalhes/ }));

    const actionMenu = page.getByTestId("menu-project-actions");
    const actionSummary = actionMenu.locator("summary");
    const showActions = async () => {
      if (!(await actionMenu.evaluate((element) => element.open))) {
        if (touch) await activate(actionSummary);
        else await enter(actionSummary);
      }
      assert.equal(await actionMenu.evaluate((element) => element.open), true);
    };
    const hideActions = async () => {
      if (await actionMenu.evaluate((element) => element.open)) {
        if (touch) await activate(actionSummary);
        else await enter(actionSummary);
      }
    };
    await showActions();
    const completeButton = page.getByTestId("button-open-complete-project");
    if (touch) await activate(completeButton);
    else await enter(completeButton);
    await page.getByRole("dialog").waitFor();
    if (touch) await activate(page.getByRole("button", { name: "Confirmar conclusão" }));
    else await enter(page.getByRole("button", { name: "Confirmar conclusão" }));
    await drawer.getByText("Concluído", { exact: true }).waitFor();
    await page.getByRole("dialog").filter({ hasText: `Concluir "${name} editado"` }).waitFor({ state: "detached" });

    await showActions();
    const reopenButton = page.getByTestId("button-reopen-project");
    if (touch) await activate(reopenButton);
    else await enter(reopenButton);
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();

    await showActions();
    await activate(page.getByTestId("button-open-complete-project"));
    await activate(page.getByRole("button", { name: "Conclusão formal com evidência" }));
    await page.getByRole("textbox", { name: "Evidência de conclusão *" }).fill("Evidência comprovada no teste");
    await activate(page.getByRole("button", { name: "Confirmar conclusão" }));
    try {
      await drawer.getByText("Concluído", { exact: true }).waitFor();
    } catch (error) {
      console.error("Completion dialog state:", {
        dialog: await page.getByRole("dialog").allInnerTexts(),
        drawer: (await drawer.innerText()).slice(0, 1200),
      });
      throw error;
    }
    await page.getByRole("dialog").filter({ hasText: `Concluir "${name} editado"` }).waitFor({ state: "detached" });
    await hideActions();
    const completions = page.getByTestId("card-project-completions");
    await activate(completions.locator("summary"));
    await completions.getByText(/Conclusão formal/).waitFor();

    await showActions();
    await activate(page.getByTestId("button-reopen-project"));
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();

    await showActions();
    await activate(page.getByTestId("button-archive-project"));
    await page.getByRole("dialog").waitFor();
    await activate(page.getByRole("button", { name: "Arquivar", exact: true }));
    await drawer.getByText("Arquivado", { exact: true }).waitFor();

    await showActions();
    await activate(page.getByTestId("button-restore-project"));
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();

    // The same lifecycle in Profissional must not change the Pessoal project.
    await page.reload();
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();
    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-profissional"));
    await page.getByTestId(`card-project-${professionalProjectId}`).waitFor();
    await activate(page.getByTestId(`card-project-${professionalProjectId}`));
    await drawer.waitFor();
    await page.getByTestId("text-project-name").getByText(name, { exact: true }).waitFor();
    await drawer.getByText("Registro profissional independente", { exact: true }).waitFor();

    const professionalRegistry = page.getByTestId("project-registry");
    await professionalRegistry.locator("input").nth(0).fill(`${name} profissional editado`);
    await professionalRegistry.locator("input").nth(1).fill("Resultado profissional persistente");
    await activate(professionalRegistry.getByRole("button", { name: "Salvar alterações" }));
    await page.getByText("Projeto salvo.", { exact: true }).waitFor();
    await page.reload();
    await page.getByTestId("status-booting").waitFor({ state: "detached" });
    await page.getByTestId("text-project-name").getByText(`${name} profissional editado`, { exact: true }).waitFor();
    await drawer.getByText("Resultado profissional persistente", { exact: true }).waitFor();

    await showActions();
    await activate(page.getByTestId("button-open-complete-project"));
    await page.getByRole("dialog").waitFor();
    await activate(page.getByRole("button", { name: "Confirmar conclusão" }));
    await drawer.getByText("Concluído", { exact: true }).waitFor();
    await page.reload();
    await drawer.getByText("Concluído", { exact: true }).waitFor();

    await showActions();
    await activate(page.getByTestId("button-reopen-project"));
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();
    await page.reload();
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();

    await showActions();
    await activate(page.getByTestId("button-archive-project"));
    await page.getByRole("dialog").waitFor();
    await activate(page.getByRole("button", { name: "Arquivar", exact: true }));
    await drawer.getByText("Arquivado", { exact: true }).waitFor();
    await page.reload();
    await drawer.getByText("Arquivado", { exact: true }).waitFor();

    await showActions();
    await activate(page.getByTestId("button-restore-project"));
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();
    await page.reload();
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();

    await page.goto(`${frontendOrigin}/projetos`);
    await activate(page.getByTestId("button-scope-pessoal"));
    await page.getByTestId(`card-project-${personalProjectId}`).waitFor();
    await activate(page.getByTestId(`card-project-${personalProjectId}`));
    await drawer.waitFor();
    await page.getByTestId("text-project-name").getByText(`${name} editado`, { exact: true }).waitFor();
    await drawer.getByText("Ativo", { exact: true }).first().waitFor();

    await showActions();
    await activate(page.getByTestId("button-discard-project"));
    const impactDialog = page.getByTestId("deletion-impact-dialog");
    await impactDialog.waitFor();
    const taskImpact = page.getByTestId("impact-row-tasks");
    await taskImpact.waitFor();
    assert.match(await taskImpact.innerText(), /1/, "A prévia deve indicar a tarefa vinculada afetada.");
    const deleteButton = page.getByTestId("button-confirm-impact-delete");
    assert.equal(await deleteButton.isDisabled(), true, "Descarte deve ficar bloqueado até revisar/confirmar o impacto.");
    const cascadeCheck = page.getByTestId("checkbox-confirm-cascade");
    if (touch) await activate(cascadeCheck);
    else {
      await cascadeCheck.focus();
      await page.keyboard.press("Space");
    }
    assert.equal(await cascadeCheck.getAttribute("data-state"), "checked");
    await page.getByTestId("input-delete-confirm-name").fill(`${name} editado`);
    assert.equal(await deleteButton.isDisabled(), false, "Confirmação só libera depois de reconhecer o impacto e digitar o nome.");
    await activate(deleteButton);
    await impactDialog.waitFor({ state: "detached" });
    await drawer.waitFor({ state: "detached" });
    await page.getByText("Projeto enviado para a Lixeira.", { exact: true }).waitFor();

    assert.deepEqual(pageErrors, [], `Erros de navegador em ${viewport.width}px: ${pageErrors.join("; ")}`);
    await context.close();
    console.log(
      `Ciclo autenticado e isolamento de projetos, tarefas e marcos passaram em ${viewport.width}x${viewport.height} (${touch ? "toque" : "teclado"}): registros homônimos, edição, conclusão, recarga e descarte com prévia.`,
    );
  }

  await exerciseLifecycle({
    name: "Projeto de teste PC",
    viewport: { width: 1440, height: 1000 },
    touch: false,
  });
  await exerciseLifecycle({
    name: "Projeto de teste iPad",
    viewport: { width: 1024, height: 1366 },
    touch: true,
  });
} finally {
  await browser?.close();
  await vite?.close();
  await api?.close();
  await rm(generatedApi, { force: true });
  await rm(tempData, { recursive: true, force: true });
}
