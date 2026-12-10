import { test, expect, type Page } from '@playwright/test';
import type { WorkspaceState } from '@imperador/contracts';
import AxeBuilder from '@axe-core/playwright';
import { reviewProject } from './project-flow';

async function snapshot(page: Page) {
  return (await page.evaluate(async () =>
    (await fetch('/api/state?scope=pessoal')).json(),
  )) as WorkspaceState;
}
async function createProject(page: Page, name: string) {
  await page.goto('/projetos/novo');
  await page.getByLabel('Nome do projeto', { exact: true }).fill(name);
  await page
    .getByLabel('Resultado esperado')
    .fill('Reunir três trabalhos revisados e prontos para apresentar.');
  await reviewProject(page);
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}
test('ciclo completo confirma gravação, mantém vínculo e sobrevive à recarga', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await createProject(page, 'Portfólio de demonstração');
  const projectUrl = page.url();
  await page.getByRole('link', { name: 'Criar tarefa', exact: true }).click();
  await page.getByLabel('Nome da tarefa', { exact: true }).fill('Selecionar três trabalhos');
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await expect(page.getByRole('combobox', { name: 'Projeto', exact: true })).toContainText(
    'Portfólio de demonstração',
  );
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Selecionar três trabalhos', exact: true }),
  ).toBeVisible();
  const taskUrl = page.url();
  await page
    .getByLabel('Seu registro')
    .fill('Selecionei dois trabalhos; falta revisar o terceiro.');
  await page.getByRole('button', { name: 'Registrar avanço', exact: true }).click();
  await expect(page.getByText('Avanço registrado', { exact: true })).toBeVisible();
  await expect(page.locator('.status')).toHaveText('Em andamento');
  await page.reload();
  await expect(
    page.getByText('Selecionei dois trabalhos; falta revisar o terceiro.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Concluir tarefa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tarefa concluída', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.status')).toHaveText('Concluída');
  const state = await snapshot(page);
  const task = state.tasks.find((item) => taskUrl.endsWith(item.id))!;
  expect(task.projectId).not.toBeNull();
  expect(projectUrl.endsWith(task.projectId!)).toBeTruthy();
  expect(state.activities.filter((item) => item.taskId === task.id)).toHaveLength(2);
  expect(state.projects.find((item) => item.id === task.projectId)).not.toHaveProperty(
    'completedAt',
  );
  await page.goto(projectUrl);
  await expect(page.getByText('1 / 1', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('resposta perdida após commit recupera o mesmo projeto sem duplicar', async ({ page }) => {
  await page.goto('/projetos/novo');
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Recuperação de confirmação');
  await page.getByLabel('Resultado esperado').fill('Conferir a persistência de um único projeto.');
  await reviewProject(page);
  await page.route(
    '**/api/commands',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Consultar confirmação' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Reenviar mesmo pedido' }).click();
  await expect(
    page.getByRole('heading', { name: 'Recuperação de confirmação', exact: true }),
  ).toBeVisible();
  expect(
    (await snapshot(page)).projects.filter((item) => item.name === 'Recuperação de confirmação'),
  ).toHaveLength(1);
});

test('campos mínimos, erros sem perda do texto e separação de contexto', async ({ page }) => {
  await page.goto('/projetos/novo');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toBeFocused();
  await page.getByLabel('Nome do projeto', { exact: true }).fill('   ');
  await page.getByLabel('Resultado esperado').fill('Preservar este rascunho quando houver erro.');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.locator('.record-form [role="alert"]')).toBeVisible();
  await expect(page.getByLabel('Resultado esperado')).toHaveValue(
    'Preservar este rascunho quando houver erro.',
  );
  await page.getByRole('link', { name: 'Cancelar', exact: true }).click();
  await page.getByRole('button', { name: 'Descartar e sair', exact: true }).click();
  await page.getByRole('combobox', { name: 'Contexto', exact: true }).click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  await expect(page.getByText('Seu primeiro projeto começa aqui', { exact: true })).toBeVisible();
  expect(
    await page.getByRole('link', { name: 'Portfólio de demonstração', exact: true }).count(),
  ).toBe(0);
});

test('comandos de teclado, foco restaurado e densidade persistente', async ({ page }) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: /Comandos Ctrl/ });
  await trigger.focus();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Comandos do Imperador' }).fill('compacta');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-engine-density]')).toHaveAttribute(
    'data-engine-density',
    'compact',
  );
  await page.reload();
  await expect(page.locator('[data-engine-density]')).toHaveAttribute(
    'data-engine-density',
    'compact',
  );
  await page.keyboard.press('Meta+k');
  await page.getByRole('combobox', { name: 'Comandos do Imperador' }).fill('Criar projeto');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projetos\/novo$/);
  await expect(page.locator('h1')).toBeFocused();
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Rascunho preservado');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Comandos do Imperador' }).fill('Abrir Tarefas');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Continuar preenchendo', exact: true }).click();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toHaveValue(
    'Rascunho preservado',
  );
});

test('chegada tardia dos dados mantém foco já escolhido na barra de comandos', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/state?scope=pessoal', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: /Comandos Ctrl/ });
  await trigger.focus();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  release();
  await expect(page.locator('main h1')).toBeVisible();
  await expect(trigger).toBeFocused();
});

test('PC em 1440 e 960 mantém estrutura e controles sem transbordar', async ({
  page,
}, testInfo) => {
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const path of ['/', '/projetos', '/projetos/novo', '/tarefas']) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const sizes = await page.evaluate(() => ({
        viewport: window.innerWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(sizes.scroll).toBeLessThanOrEqual(sizes.viewport);
      if (width !== 720)
        await page.screenshot({
          path: testInfo.outputPath(`${width}-${path.replaceAll('/', '_') || 'portal'}.png`),
          fullPage: true,
        });
    }
  }
});

test('recuperação profissional mantém o contexto após recarga e renova a sessão', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  await page.getByRole('combobox', { name: 'Contexto', exact: true }).click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  await page.getByRole('link', { name: 'Criar projeto', exact: true }).click();
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Demonstração profissional');
  await page.getByLabel('Resultado esperado').fill('Validar uma confirmação no contexto separado.');
  await reviewProject(page);
  await page.route(
    '**/api/commands',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Consultar confirmação' })).toBeVisible();
  await context.clearCookies();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Contexto', exact: true })).toContainText(
    'Profissional',
  );
  await page.getByRole('button', { name: 'Consultar confirmação' }).click();
  await expect(
    page.getByRole('heading', { name: 'Demonstração profissional', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Demonstração profissional', exact: true }),
  ).toBeVisible();
});

test('conclusão em outra aba preserva o rascunho sem registrar progresso fictício', async ({
  page,
  context,
}) => {
  await createProject(page, 'Trabalho em duas janelas');
  await page.getByRole('link', { name: 'Criar tarefa', exact: true }).click();
  await page.getByLabel('Nome da tarefa', { exact: true }).fill('Conferir conclusão compartilhada');
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.getByLabel('Seu registro')).toBeVisible();
  const taskUrl = page.url();
  const other = await context.newPage();
  await other.goto(taskUrl);
  await page.getByLabel('Seu registro').fill('Texto iniciado antes da outra janela.');
  await other.getByRole('button', { name: 'Concluir tarefa', exact: true }).click();
  await expect(other.getByRole('heading', { name: 'Tarefa concluída' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByLabel('Rascunho preservado')).toHaveValue(
    'Texto iniciado antes da outra janela.',
  );
  const state = await snapshot(page);
  const task = state.tasks.find((item) => taskUrl.endsWith(item.id))!;
  expect(state.activities.filter((item) => item.taskId === task.id)).toHaveLength(1);
  await other.close();
});

test('acessibilidade automática, contraste e zoom de layout em PC', async ({ page }, testInfo) => {
  for (const path of ['/', '/projetos/novo', '/tarefas']) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    const report = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(report.violations).toEqual([]);
  }
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await page.goto('/projetos/novo');
  await expect(page.locator('h1')).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.zoom = '200%';
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
  await expect(page.getByRole('button', { name: 'Continuar', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('pc-zoom-200.png'), fullPage: true });
});

test('pedido pendente anterior à validação guiada é rejeitado e libera a correção sem perder o rascunho', async ({
  page,
}) => {
  await page.goto('/projetos/novo');
  // A queued request from the earlier V1 form must remain recoverable after the UI changes.
  await page.evaluate(async () => {
    const session = await (await fetch('/api/session')).json();
    sessionStorage.setItem(
      'imperador.v1.pending-command',
      JSON.stringify({
        ownerId: session.owner.id,
        request: {
          operationId: crypto.randomUUID(),
          command: {
            type: 'project.create',
            scope: 'pessoal',
            name: '   ',
            outcome: 'Rascunho recuperado após falha antes da gravação.',
          },
        },
      }),
    );
  });
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Confira antes de criar', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Reenviar mesmo pedido' }).click();
  await expect(page.getByText(/O pedido não foi salvo/)).toBeVisible();
  await page.getByRole('button', { name: 'Editar objetivo', exact: true }).click();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toBeEnabled();
  await expect(page.getByLabel('Resultado esperado')).toHaveValue(
    'Rascunho recuperado após falha antes da gravação.',
  );
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Pedido corrigido');
  await page
    .getByRole('checkbox', { name: 'Definir critério e horizonte agora', exact: true })
    .check();
  await reviewProject(page);
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pedido corrigido', exact: true })).toBeVisible();
  expect(
    (await snapshot(page)).projects.filter((item) => item.name === 'Pedido corrigido'),
  ).toHaveLength(1);
});
