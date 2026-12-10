import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Command, CommandResult, LocalSession, WorkspaceState } from '@imperador/contracts';
async function state(page: Page): Promise<WorkspaceState> {
  return (await page.request.get('/api/state?scope=pessoal')).json();
}
async function write(page: Page, command: Command): Promise<CommandResult> {
  const session: LocalSession = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/commands', {
    headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
    data: { operationId: randomUUID(), command },
  });
  expect(response.status()).toBe(201);
  return response.json();
}
async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function create(page: Page, title: string) {
  return (
    await write(page, {
      dueDate: '2026-12-18',
      type: 'task.create',
      scope: 'pessoal',
      projectId: null,
      title,
    })
  ).receipt.entityId;
}

test('projeto abre seu quadro e busca/prioridade mantêm o recorte nas três visões', async ({
  page,
}, info) => {
  await page.goto('/');
  const suffix = randomUUID().slice(0, 6),
    title = `Revisão essencial ${suffix}`;
  const project = (
    await write(page, {
      type: 'project.create',
      scope: 'pessoal',
      name: `Entrega ${suffix}`,
      outcome: 'Resultado verificável.',
    })
  ).receipt.entityId;
  const task = (
    await write(page, {
      type: 'task.create',
      scope: 'pessoal',
      projectId: project,
      title,
      priority: 'high',
      dueDate: '2026-12-20',
    })
  ).receipt.entityId;
  await write(page, {
    dueDate: '2026-12-18',
    type: 'task.create',
    scope: 'pessoal',
    projectId: project,
    title: `Outro item ${suffix}`,
    priority: 'low',
  });
  await page.goto(`/projetos/${project}`);
  const next = page.getByRole('heading', { name: 'Próxima ação disponível', exact: true });
  await expect(next).toBeVisible();
  await page.screenshot({ path: info.outputPath('projeto-execucao-1440.png'), fullPage: true });
  await page.getByRole('link', { name: 'Ver no quadro', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Filtrar projeto', exact: true })).toContainText(
    `Entrega ${suffix}`,
  );
  await expect(page.getByRole('button', { name: 'Quadro Kanban', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await page.getByRole('textbox', { name: 'Buscar tarefa', exact: true }).fill('revisao essencial');
  await choose(page, 'Filtrar prioridade', 'Alta');
  await expect(page.getByTestId(`task-card-${task}`)).toBeVisible();
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Buscar tarefa', exact: true })).toHaveValue(
    'revisao essencial',
  );
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Buscar tarefa', exact: true })
    .fill('nada correspondente');
  await expect(
    page.getByRole('heading', { name: 'Nenhuma tarefa neste recorte', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Buscar tarefa', exact: true })).toHaveValue('');
});

test('opções progressivas, subtarefa, impedimento real e calendário preservam os mesmos registros', async ({
  page,
}, info) => {
  await page.goto('/');
  const suffix = randomUUID().slice(0, 6),
    parentTitle = `Preparar pesquisa ${suffix}`,
    childTitle = `Revisar as fontes ${suffix}`,
    blockerTitle = `Receber o material ${suffix}`;
  const project = (
    await write(page, {
      type: 'project.create',
      scope: 'pessoal',
      name: `Pesquisa ${suffix}`,
      outcome: 'Uma síntese com fontes verificáveis.',
    })
  ).receipt.entityId;
  const blocker = await create(page, blockerTitle);
  await page.goto(`/tarefas/nova?projeto=${project}`);
  await expect(page.getByRole('combobox', { name: 'Prioridade', exact: true })).not.toBeVisible();
  await page.getByLabel('Nome da tarefa', { exact: true }).fill(parentTitle);
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.getByRole('heading', { name: parentTitle, exact: true })).toBeVisible();
  const parent = (await state(page)).tasks.find((task) => task.title === parentTitle)!;
  await page.getByRole('link', { name: 'Criar subtarefa', exact: true }).click();
  await page.getByLabel('Nome da tarefa', { exact: true }).fill(childTitle);
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await expect(page.getByRole('combobox', { name: 'Tarefa principal', exact: true })).toContainText(
    parentTitle,
  );
  await choose(page, 'Prioridade', 'Alta');
  const month = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
  const due = `${month}-15`,
    label = due.split('-').reverse().join('/');
  await page.getByLabel('Prazo', { exact: true }).fill(label);
  await page.getByLabel('Estimativa · minutos', { exact: true }).fill('45');
  await choose(page, 'Adicionar dependência', blockerTitle);
  for (const width of [1440, 960]) {
    await page.setViewportSize({ width, height: 1000 });
    const boxes = await Promise.all([
      page.getByRole('combobox', { name: 'Prioridade', exact: true }).boundingBox(),
      page.getByLabel('Estimativa · minutos', { exact: true }).boundingBox(),
    ]);
    expect(boxes.every((box) => box !== null)).toBe(true);
    await page.screenshot({ path: info.outputPath(`opcoes-${width}.png`), fullPage: true });
  }
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.getByRole('heading', { name: childTitle, exact: true })).toBeVisible();
  const child = (await state(page)).tasks.find((task) => task.title === childTitle)!;
  expect(child.parentTaskId).toBe(parent.id);
  expect(child.projectId).toBe(project);
  expect(child.dueDate).toBe(due);
  await page.getByRole('button', { name: 'Concluir tarefa', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Resolva primeiro');
  expect((await state(page)).activities.filter((item) => item.taskId === child.id)).toHaveLength(0);
  await page.goto(`/tarefas/${parent.id}`);
  await page.getByRole('button', { name: 'Concluir tarefa', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(childTitle);
  await page.goto('/tarefas');
  await choose(page, 'Filtrar projeto', `Pesquisa ${suffix}`);
  const revision = (await state(page)).revision;
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  await expect(
    page.getByRole('link', { name: `${childTitle}, prazo ${label}`, exact: true }),
  ).toBeVisible();
  expect(
    (await state(page)).tasks
      .filter((task) => [blocker, parent.id, child.id].includes(task.id))
      .map((task) => task.dueDate),
  ).not.toContain(null);
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath(`calendario-${width}.png`), fullPage: true });
  }
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.getByRole('button', { name: 'Próximo mês', exact: true }).click();
  await page.getByRole('button', { name: 'Mês anterior', exact: true }).click();
  await page.getByRole('button', { name: 'Quadro Kanban', exact: true }).click();
  await expect(page.getByTestId(`task-card-${child.id}`)).toContainText(label);
  expect((await state(page)).revision).toBe(revision);
  for (const id of [blocker, child.id, parent.id]) {
    await page.goto(`/tarefas/${id}`);
    await page.getByRole('button', { name: 'Concluir tarefa', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Tarefa concluída', exact: true }),
    ).toBeVisible();
  }
  await page.reload();
  expect((await state(page)).tasks.find((task) => task.id === child.id)!.dependencyIds).toEqual([
    blocker,
  ]);
});

test('planejamento conserva edição em erro, conflito externo e resposta perdida após commit', async ({
  page,
}) => {
  await page.goto('/');
  const id = await create(page, `Organizar entrega ${randomUUID().slice(0, 6)}`);
  await page.goto(`/tarefas/${id}/planejar`);
  await page.getByLabel('Prazo', { exact: true }).fill('31/02/2026');
  await page.getByRole('button', { name: 'Salvar organização', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Esta data não existe');
  await expect(page.getByLabel('Prazo', { exact: true })).toHaveValue('31/02/2026');
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await choose(page, 'Prioridade', 'Alta');
  await write(page, {
    type: 'task.configure',
    scope: 'pessoal',
    taskId: id,
    expectedVersion: 1,
    priority: 'none',
    dueDate: '2026-12-18',
    estimateMinutes: 90,
    parentTaskId: null,
    dependencyIds: [],
  });
  await page.getByRole('button', { name: 'Salvar organização', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Revisar versão atual', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Revisar versão atual', exact: true }).click();
  await expect(page.getByLabel('Prazo', { exact: true })).toHaveValue('18/12/2026');
  await expect(page.getByLabel('Estimativa · minutos', { exact: true })).toHaveValue('90');
  await expect(page.getByRole('combobox', { name: 'Prioridade', exact: true })).toContainText(
    'Alta',
  );
  let lost = false;
  await page.route('**/api/commands', async (route) => {
    if (!lost && route.request().postDataJSON()?.command?.type === 'task.configure') {
      lost = true;
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Salvar organização', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  const before = await state(page);
  await page.reload();
  await page.unroute('**/api/commands');
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${id}$`));
  expect(await state(page)).toEqual(before);
  const task = before.tasks.find((task) => task.id === id)!;
  expect(task.priority).toBe('high');
  expect(task.dueDate).toBe('2026-12-18');
  expect(task.estimateMinutes).toBe(90);
});
