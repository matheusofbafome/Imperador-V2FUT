import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { reviewProject } from './project-flow';

test('Atena acompanha controles reais, recupera commit, pausa e conclui sem duplicar', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Começar com a Atena', exact: true }).click();
  await expect(page.locator('.engine-guide')).toContainText('Passo 1 de 4');
  await expect(page.locator('[data-tour-id="projects.create"]')).toHaveAttribute(
    'data-guide-active',
    /.+/,
  );
  await page.getByRole('link', { name: 'Criar projeto', exact: true }).click();
  await expect(page.locator('.engine-guide')).toContainText('Passo 2 de 4');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  expect(
    (await page.evaluate(async () => (await fetch('/api/onboarding?scope=pessoal')).json()))
      .projectId,
  ).toBeNull();
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Projeto no percurso da Atena');
  await page
    .getByLabel('Resultado esperado')
    .fill('Produzir uma apresentação pequena com exemplos revisados.');
  await reviewProject(page);
  expect(
    (await page.evaluate(async () => (await fetch('/api/onboarding?scope=pessoal')).json()))
      .projectId,
  ).toBeNull();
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
  await page.getByRole('button', { name: 'Consultar confirmação' }).click();
  await expect(
    page.getByRole('heading', { name: 'Projeto no percurso da Atena', exact: true }),
  ).toBeVisible();
  const projectUrl = page.url();
  await expect(page.locator('.engine-guide')).toContainText('Passo 3 de 4');
  await page.keyboard.press('Escape');
  await expect(page.locator('.engine-guide')).toHaveCount(0);
  await page.getByRole('button', { name: 'Guia da Atena', exact: true }).click();
  await expect(page.locator('.engine-guide')).toContainText('Passo 3 de 4');
  await page.getByRole('link', { name: 'Criar tarefa', exact: true }).click();
  await page
    .getByLabel('Nome da tarefa', { exact: true })
    .fill('Escolher um exemplo para a apresentação');
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.locator('.engine-guide')).toContainText('Passo 4 de 4');
  await page
    .getByLabel('Seu registro')
    .fill('Escolhi o primeiro exemplo e anotei a revisão necessária.');
  await page.keyboard.press('Escape');
  await expect(page.locator('.engine-guide')).toHaveCount(0);
  await expect(page.getByLabel('Seu registro')).toBeFocused();
  await expect(page.getByLabel('Seu registro')).toHaveValue(
    'Escolhi o primeiro exemplo e anotei a revisão necessária.',
  );
  await page.getByRole('button', { name: 'Guia da Atena', exact: true }).click();
  await expect(page.locator('.engine-guide')).toBeVisible();
  await expect(page.getByLabel('Seu registro')).toHaveValue(
    'Escolhi o primeiro exemplo e anotei a revisão necessária.',
  );
  await page.getByRole('button', { name: 'Registrar avanço', exact: true }).click();
  await expect(page.getByText('Avanço registrado', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ver resultado na Home' }).click();
  await expect(page.locator('[data-tour-id="dashboard.project-progress"]')).toHaveAttribute(
    'data-guide-active',
    /.+/,
  );
  await page.route(
    '**/api/onboarding/actions',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Concluir guia', exact: true }).click();
  await expect(page.getByText(/A mudança do guia ainda não foi confirmada/)).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Conferir guia', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Reiniciar guia da Atena', exact: true }),
  ).toBeEnabled();
  await page.reload();
  const before = await page.evaluate(async () => ({
    guide: await (await fetch('/api/onboarding?scope=pessoal')).json(),
    state: await (await fetch('/api/state?scope=pessoal')).json(),
  }));
  expect(before.guide.status).toBe('completed');
  expect(before.guide.completedAt).toBeTruthy();
  expect(
    before.state.projects.filter(
      (p: { name: string }) => p.name === 'Projeto no percurso da Atena',
    ),
  ).toHaveLength(1);
  expect(before.state.tasks.find((t: { id: string }) => t.id === before.guide.taskId).status).toBe(
    'in_progress',
  );
  await page.getByRole('button', { name: 'Reiniciar guia da Atena', exact: true }).click();
  await page.getByRole('button', { name: 'Rever meu projeto' }).click();
  await expect(page).toHaveURL(projectUrl);
  await page.getByRole('button', { name: 'Rever minha tarefa' }).click();
  await page.getByRole('button', { name: 'Ver resultado na Home' }).click();
  await page.getByRole('button', { name: 'Encerrar revisão' }).click();
  const after = await page.evaluate(async () => ({
    guide: await (await fetch('/api/onboarding?scope=pessoal')).json(),
    state: await (await fetch('/api/state?scope=pessoal')).json(),
  }));
  expect(after.guide.completedAt).toBe(before.guide.completedAt);
  expect(after.state).toEqual(before.state);
  expect(errors).toEqual([]);
});

test('guia em 960px, foco e movimento reduzido mantém campos utilizáveis', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 960, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Contexto', exact: true }).click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  await page.getByRole('button', { name: 'Começar com a Atena', exact: true }).click();
  await expect(page.locator('.engine-guide')).toHaveAttribute('data-guide-layout', 'dock');
  await page.getByRole('link', { name: 'Criar projeto', exact: true }).click();
  await page
    .getByLabel('Nome do projeto', { exact: true })
    .fill('Rascunho do guia em janela menor');
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toBeFocused();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath('atena-960.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-guide-active]')).toHaveCount(0);
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toHaveValue(
    'Rascunho do guia em janela menor',
  );
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toBeFocused();
});

test('Tarefas filtra projeto e registra avanço/conclusão na própria lista', async ({ page }) => {
  await page.goto('/projetos/novo');
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Ações rápidas na lista');
  await page.getByLabel('Resultado esperado').fill('Executar sem perder contexto.');
  await reviewProject(page);
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await page.getByRole('link', { name: 'Criar tarefa', exact: true }).click();
  await page
    .getByLabel('Nome da tarefa', { exact: true })
    .fill('Revisar a lista sem trocar de tela');
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Tarefas', exact: true })
    .click();
  await page.getByRole('combobox', { name: 'Filtrar projeto', exact: true }).click();
  const projectOption = page.getByRole('option', { name: 'Ações rápidas na lista', exact: true });
  await projectOption.waitFor({ state: 'visible' });
  await projectOption.click();
  const row = page.getByRole('row').filter({ hasText: 'Revisar a lista sem trocar de tela' });
  await row.getByRole('button', { name: /Registrar avanço em/ }).click();
  await page.getByLabel('O que avançou?').fill('Revisei os campos principais.');
  await page.keyboard.press('Escape');
  await row.getByRole('button', { name: /Registrar avanço em/ }).click();
  await expect(page.getByLabel('O que avançou?')).toHaveValue('Revisei os campos principais.');
  await page.getByRole('button', { name: 'Salvar avanço', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row.locator('.status')).toHaveText('Em andamento');
  await row.getByRole('button', { name: /Concluir Revisar/ }).click();
  await expect(row.locator('.status')).toHaveText('Concluída');
  await expect(page).toHaveURL(/\/tarefas$/);
  await expect(row.getByRole('link', { name: /Revisar a lista/ })).toBeFocused();
});
