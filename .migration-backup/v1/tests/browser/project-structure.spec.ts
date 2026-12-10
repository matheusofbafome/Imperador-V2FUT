import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Command, CommandResult, LocalSession, WorkspaceState } from '@imperador/contracts';
const state = async (page: Page): Promise<WorkspaceState> =>
  (await page.request.get('/api/state?scope=pessoal')).json();
async function write(page: Page, command: Command): Promise<CommandResult> {
  const session: LocalSession = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/commands', {
    headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
    data: { operationId: randomUUID(), command },
  });
  expect(response.status()).toBe(201);
  return response.json();
}
async function project(page: Page) {
  return (
    await write(page, {
      type: 'project.create',
      scope: 'pessoal',
      name: `Pesquisa ${randomUUID().slice(0, 6)}`,
      outcome: 'Síntese verificável.',
    })
  ).receipt.entityId;
}
async function choose(page: Page, label: string, value: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

test('etapas no projeto: criar, ordenar, vincular e transferir preserva tarefa e progresso', async ({
  page,
}, info) => {
  await page.goto('/');
  const p = await project(page);
  for (const name of ['Pesquisa', 'Entrega']) {
    await page.goto(`/projetos/${p}`);
    await expect(page.getByRole('link', { name: 'Criar etapa', exact: true })).not.toBeVisible();
    await page.getByRole('button', { name: 'Etapas e marcos', exact: true }).click();
    await page.getByRole('link', { name: 'Criar etapa', exact: true }).click();
    await page.getByLabel('Nome da etapa', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  }
  let s = await state(page);
  const a = s.stages.find((x) => x.projectId === p && x.name === 'Pesquisa')!,
    b = s.stages.find((x) => x.projectId === p && x.name === 'Entrega')!;
  const t = (
    await write(page, {
      type: 'task.create',
      scope: 'pessoal',
      projectId: p,
      title: 'Revisar as fontes',
      dueDate: '2026-12-18',
    })
  ).receipt.entityId;
  await page.goto(`/tarefas/${t}`);
  await page.getByRole('link', { name: 'Vincular etapa', exact: true }).click();
  await choose(page, 'Etapa', 'Pesquisa');
  await page.getByRole('button', { name: 'Salvar etapa da tarefa', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  const progress = await write(page, {
    type: 'task.progress',
    scope: 'pessoal',
    taskId: t,
    expectedVersion: 2,
    kind: 'progress',
    note: 'Uma fonte conferida.',
  });
  await page.goto(`/projetos/${p}`);
  await page.getByRole('button', { name: 'Etapas e marcos', exact: true }).click();
  await page.getByRole('button', { name: 'Mover Entrega para cima', exact: true }).click();
  await expect
    .poll(async () => (await state(page)).stages.filter((x) => x.projectId === p).map((x) => x.id))
    .toEqual([b.id, a.id]);
  await expect(page.getByRole('link', { name: 'Entrega', exact: true })).toBeFocused();
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath(`etapas-${width}.png`), fullPage: true });
  }
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.getByRole('link', { name: 'Pesquisa', exact: true }).click();
  await expect(
    page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Projetos', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Excluir etapa', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Excluir etapa', exact: true });
  await expect(dialog).toBeVisible();
  await choose(page, 'Destino das tarefas', 'Entrega');
  await dialog.getByRole('button', { name: 'Confirmar exclusão', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  s = await state(page);
  expect(s.tasks.find((x) => x.id === t)!.stageId).toBe(b.id);
  expect(s.tasks.find((x) => x.id === t)!.version).toBe(4);
  expect(s.activities.find((x) => x.id === progress.receipt.activityId)!.note).toBe(
    'Uma fonte conferida.',
  );
  expect(s.stages.some((x) => x.id === a.id)).toBe(false);
});

test('marco só atinge resultado com critério e evidência, sem concluir tarefas', async ({
  page,
}, info) => {
  await page.goto('/');
  const p = await project(page);
  const t = (
    await write(page, {
      type: 'task.create',
      scope: 'pessoal',
      projectId: p,
      title: 'Conferir referências',
      dueDate: '2026-12-18',
    })
  ).receipt.entityId;
  await page.goto(`/projetos/${p}/marcos/novo`);
  await page.getByLabel('Título do marco', { exact: true }).fill('Síntese revisada');
  await page.getByRole('button', { name: 'Data opcional', exact: true }).click();
  await page.getByLabel('Data do marco', { exact: true }).fill('31/02/2026');
  await page.getByRole('button', { name: 'Salvar marco', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Esta data não existe no calendário.');
  await page.getByLabel('Data do marco', { exact: true }).fill('18/12/2026');
  await page.getByRole('button', { name: 'Salvar marco', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  const m = (await state(page)).milestones.find((x) => x.projectId === p)!;
  await page.getByRole('button', { name: 'Etapas e marcos', exact: true }).click();
  await page.getByRole('link', { name: 'Síntese revisada', exact: true }).click();
  await choose(page, 'Situação do marco', 'Atingido');
  await page.getByRole('button', { name: 'Salvar marco', exact: true }).click();
  await expect(page.getByLabel('Critério', { exact: true })).toBeFocused();
  await page.getByLabel('Critério', { exact: true }).fill('Duas fontes conferidas.');
  await page.getByRole('button', { name: 'Salvar marco', exact: true }).click();
  await expect(page.getByLabel('Evidência', { exact: true })).toBeFocused();
  expect((await state(page)).milestones.find((x) => x.id === m.id)!.status).toBe('pending');
  await page.getByLabel('Evidência', { exact: true }).fill('Conferência registrada na síntese.');
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath('marco-1440.png'), fullPage: true });
  await page.getByRole('button', { name: 'Salvar marco', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  const saved = await state(page);
  expect(saved.milestones.find((x) => x.id === m.id)!.status).toBe('achieved');
  expect(saved.tasks.find((x) => x.id === t)!.status).toBe('open');
  expect(saved.projects.find((x) => x.id === p)!.version).toBe(1);
});

test('edição conserva rascunho após conflito e recupera recibo perdido sem duplicação', async ({
  page,
}) => {
  await page.goto('/');
  const p = await project(page);
  const a = (
    await write(page, { type: 'stage.create', scope: 'pessoal', projectId: p, name: 'Preparar' })
  ).receipt.entityId;
  await page.goto(`/etapas/${a}`);
  await page.getByLabel('Nome da etapa', { exact: true }).fill('Minha revisão');
  await write(page, {
    type: 'stage.update',
    scope: 'pessoal',
    stageId: a,
    expectedVersion: 1,
    name: 'Revisão externa',
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('button', { name: 'Revisar versão atual', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salvar etapa', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Nome da etapa', { exact: true })).toHaveValue('Minha revisão');
  await page.getByRole('button', { name: 'Revisar versão atual', exact: true }).click();
  await page.route(
    '**/api/commands',
    async (route) => {
      expect((await route.fetch()).status()).toBe(201);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Salvar etapa', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  const s = await state(page);
  expect(s.stages.filter((x) => x.projectId === p)).toHaveLength(1);
  expect(s.stages.find((x) => x.id === a)!.name).toBe('Minha revisão');
  expect(s.stages.find((x) => x.id === a)!.version).toBe(3);
  expect(
    await page.evaluate(() => sessionStorage.getItem('imperador.v1.pending-command')),
  ).toBeNull();
  await page.goto(`/etapas/${a}`);
  await page.getByRole('button', { name: 'Excluir etapa', exact: true }).click();
  const t = (
    await write(page, {
      type: 'task.create',
      scope: 'pessoal',
      projectId: p,
      title: 'Vínculo após a prévia',
      dueDate: '2026-12-18',
    })
  ).receipt.entityId;
  await write(page, {
    type: 'task.stage',
    scope: 'pessoal',
    taskId: t,
    expectedVersion: 1,
    stageId: a,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const dialog = page.getByRole('dialog', { name: 'Excluir etapa', exact: true });
  await expect(
    dialog.getByRole('button', { name: 'Confirmar exclusão', exact: true }),
  ).toBeDisabled();
  await expect(dialog.getByRole('alert')).toContainText('mudaram');
  await page.keyboard.press('Escape');
  expect((await state(page)).tasks.find((x) => x.id === t)!.stageId).toBe(a);
});
