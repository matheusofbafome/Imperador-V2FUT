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
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
      "A tela do projeto não deve exigir rolagem horizontal no tamanho testado.",
    );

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
    await page.getByTestId("input-project-task").fill(`Tarefa vinculada ${name}`);
    await activate(page.getByTestId("button-add-project-task"));
    await drawer.getByRole("link", { name: `Tarefa vinculada ${name}`, exact: true }).waitFor();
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
      `Ciclo de vida autenticado e isolamento dos âmbitos passaram em ${viewport.width}x${viewport.height} (${touch ? "toque" : "teclado"}): registros homônimos, edição, conclusão simples/formal, reabertura, arquivamento, restauração e descarte com prévia.`,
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
