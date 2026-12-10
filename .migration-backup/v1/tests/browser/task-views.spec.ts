import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Command, CommandResult, LocalSession, WorkspaceState } from '@imperador/contracts';

async function state(page: Page): Promise<WorkspaceState> {
  return (await page.request.get('/api/state?scope=pessoal')).json();
}
async function write(page: Page, command: Command): Promise<CommandResult> {
  const session: LocalSession = await (await page.request.get('/api/session')).json();
  const result = await page.request.post('/api/commands', {
    headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
    data: { operationId: randomUUID(), command },
  });
  expect(result.status()).toBe(201);
  return result.json();
}
async function choose(page: Page, name: string, value: string) {
  await page.getByRole('combobox', { name, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

test('avulsa criada pela interface circula entre Lista e Kanban sem duplicar e com teclado', async ({
  page,
}, info) => {
  await page.goto('/tarefas/nova');
  const before = await state(page);
  const title = `Revisar uma fonte ${randomUUID().slice(0, 6)}`;
  await expect(page.getByRole('combobox', { name: 'Projeto', exact: true })).toContainText(
    'Sem projeto',
  );
  await page.getByLabel('Nome da tarefa', { exact: true }).fill(title);
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByText('Tarefa avulsa', { exact: true })).toBeVisible();
  const task = (await state(page)).tasks.find((item) => item.title === title)!;
  expect(task.projectId).toBeNull();
  expect((await state(page)).projects).toEqual(before.projects);
  await page.goto('/tarefas');
  await page.getByRole('tab', { name: 'Todas', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Avulsas', exact: true })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Avulsas', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Filtrar projeto', exact: true })).toHaveCount(0);
  for (const width of [1440, 960]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.screenshot({ path: info.outputPath(`lista-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const revision = (await state(page)).revision;
  await page.getByRole('button', { name: 'Quadro Kanban', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Quadro Kanban', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const card = page.getByTestId(`task-card-${task.id}`);
  await expect(card).toBeVisible();
  expect((await state(page)).revision).toBe(revision);
  await card.getByRole('button', { name: `Registrar avanço em ${title}`, exact: true }).click();
  await page
    .getByLabel('O que avançou?', { exact: true })
    .fill('Li a introdução e anotei uma dúvida.');
  await page.getByRole('button', { name: 'Salvar avanço', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Em andamento', exact: true })
      .getByTestId(`task-card-${task.id}`),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(
    page.getByRole('row').filter({ has: page.getByRole('link', { name: title, exact: true }) }),
  ).toContainText('Em andamento');
  await page.getByRole('button', { name: 'Quadro Kanban', exact: true }).click();
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({ path: info.outputPath(`kanban-${width}.png`), fullPage: true });
  }
  await card.getByRole('button', { name: `Registrar avanço em ${title}`, exact: true }).click();
  await page
    .getByLabel('O que avançou?', { exact: true })
    .fill('Rascunho preservado entre visões e filtros');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'De projetos', exact: true }).click();
  await page.getByRole('tab', { name: 'Avulsas', exact: true }).click();
  await card.getByRole('button', { name: `Registrar avanço em ${title}`, exact: true }).click();
  await expect(page.getByLabel('O que avançou?', { exact: true })).toHaveValue(
    'Rascunho preservado entre visões e filtros',
  );
  await page.getByLabel('O que avançou?', { exact: true }).fill('');
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: `Concluir ${title}`, exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Concluídas', exact: true })
      .getByTestId(`task-card-${task.id}`),
  ).toBeVisible();
  await expect(card.getByRole('link', { name: title, exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(
    page.getByRole('row').filter({ has: page.getByRole('link', { name: title, exact: true }) }),
  ).toContainText('Concluída');
  const after = await state(page);
  expect(after.tasks.filter((item) => item.id === task.id)).toHaveLength(1);
  expect(after.activities.filter((item) => item.taskId === task.id)).toHaveLength(2);
  expect(
    after.activities
      .filter((item) => item.taskId === task.id)
      .every((item) => item.projectId === null),
  ).toBeTruthy();
});

test('vincular e desvincular preserva o registro, filtros compartilhados e histórico', async ({
  page,
}) => {
  await page.goto('/');
  const name = `Objetivo ${randomUUID().slice(0, 6)}`;
  const p = (
    await write(page, {
      type: 'project.create',
      scope: 'pessoal',
      name,
      outcome: 'Resultado da fixture',
    })
  ).receipt.entityId;
  const title = `Ação independente ${randomUUID().slice(0, 6)}`;
  const t = (
    await write(page, {
      dueDate: '2026-12-18',
      type: 'task.create',
      scope: 'pessoal',
      projectId: null,
      title,
    })
  ).receipt.entityId;
  await write(page, {
    type: 'task.progress',
    scope: 'pessoal',
    taskId: t,
    expectedVersion: 1,
    kind: 'progress',
    note: 'Registro preservado',
  });
  const original = (await state(page)).activities.find((item) => item.taskId === t)!;
  await page.goto(`/tarefas/${t}/gerenciar?acao=mover`);
  await choose(page, 'Projeto de destino', name);
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  await page.goto('/tarefas');
  await page.getByRole('tab', { name: 'De projetos', exact: true }).click();
  await choose(page, 'Filtrar projeto', name);
  await choose(page, 'Filtrar situação', 'Em andamento');
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quadro Kanban', exact: true }).click();
  await expect(page.locator('[data-testid^="task-card-"]')).toHaveCount(1);
  await page.goto(`/tarefas/${t}/gerenciar?acao=mover`);
  await choose(page, 'Projeto de destino', 'Sem projeto · Avulsa');
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  await expect(page.getByText('Tarefa avulsa', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Registro preservado', { exact: true })).toBeVisible();
  const after = await state(page);
  const activity = after.activities.find((item) => item.taskId === t)!;
  expect(activity.id).toBe(original.id);
  expect(activity.createdAt).toBe(original.createdAt);
  expect(activity.projectId).toBeNull();
  expect(after.tasks.filter((item) => item.projectId === p)).toHaveLength(0);
  await page.goto('/tarefas');
  await page.getByRole('tab', { name: 'De projetos', exact: true }).click();
  await choose(page, 'Filtrar projeto', name);
  await expect(
    page.getByRole('heading', { name: 'Nenhuma tarefa neste recorte', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Todas', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
});

test('resposta perdida de avulsa recupera o mesmo ID depois de recarregar', async ({ page }) => {
  await page.goto('/tarefas/nova');
  const title = `Pedido único ${randomUUID().slice(0, 6)}`;
  await page.getByLabel('Nome da tarefa', { exact: true }).fill(title);
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  let lost = false;
  await page.route('**/api/commands', async (route) => {
    if (!lost && route.request().postDataJSON().command.type === 'task.create') {
      lost = true;
      expect((await route.fetch()).status()).toBe(201);
      await route.abort('failed');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Projeto', exact: true })).toContainText(
    'Sem projeto',
  );
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const tasks = (await state(page)).tasks.filter((item) => item.title === title);
  expect(tasks).toHaveLength(1);
  expect(tasks[0].projectId).toBeNull();
});
