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
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}
async function project(page: Page, name = `Projeto ${randomUUID().slice(0, 6)}`) {
  return (
    await write(page, {
      type: 'project.create',
      scope: 'pessoal',
      name,
      outcome: 'Resultado verificável com dados fictícios.',
    })
  ).receipt.entityId;
}
async function task(page: Page, title: string, projectId: string | null = null) {
  return (
    await write(page, {
      type: 'task.create',
      scope: 'pessoal',
      projectId,
      title,
      dueDate: '2026-12-18',
      estimateMinutes: 30,
    })
  ).receipt.entityId;
}
async function choose(page: Page, label: string, value: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

test('projeto: critério, meta mensal, conclusão explícita, reabertura e arquivo preservam vínculos', async ({
  page,
}, info) => {
  await page.goto('/');
  const p = await project(page);
  const t = await task(page, 'Ação ainda pendente', p);
  await page.goto(`/projetos/${p}/organizar`);
  await page
    .getByLabel('Critério de conclusão', { exact: true })
    .fill('Síntese revisada e disponível.');
  await choose(page, 'Situação do projeto', 'Ativo');
  await choose(page, 'Precisão da meta', 'Mês');
  await page.getByLabel('Meta', { exact: true }).fill('2026-11');
  await page.getByRole('button', { name: 'Salvar organização do projeto', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  await page.getByRole('link', { name: 'Revisar ciclo', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Confirmar conclusão', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('checkbox', { name: 'Verifiquei o critério de conclusão', exact: true })
    .check();
  await page
    .getByRole('checkbox', {
      name: 'Conferi as pendências e as datas fora da meta',
      exact: true,
    })
    .check();
  await choose(page, 'Decisão para Ação ainda pendente', 'Manter aberta');
  await page
    .getByLabel('Nota para Ação ainda pendente', { exact: true })
    .fill('Reconhecida e mantida aberta.');
  await page
    .getByLabel('Evidência de conclusão', { exact: true })
    .fill('Síntese conferida; a ação remanescente foi reconhecida.');
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath('revisao-projeto-1440.png'), fullPage: true });
  await page.getByRole('button', { name: 'Confirmar conclusão', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  let saved = await state(page);
  expect(saved.projects.find((x) => x.id === p)).toMatchObject({
    lifecycle: 'completed',
    targetPrecision: 'month',
    targetValue: '2026-11',
  });
  expect(saved.tasks.find((x) => x.id === t)!.status).toBe('open');
  await page.goto(`/tarefas/${t}`);
  await expect(
    page.getByRole('heading', { name: 'Tarefa arquivada ou suspensa', exact: true }),
  ).toBeVisible();
  await page.goto(`/projetos/${p}/ciclo`);
  await page.getByRole('button', { name: 'Reabrir projeto', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  await page.goto(`/projetos/${p}/ciclo`);
  await choose(page, 'Ação do projeto', 'Arquivar projeto');
  await page
    .getByRole('checkbox', { name: 'Conferi o impacto do arquivamento', exact: true })
    .check();
  await page.getByRole('button', { name: 'Confirmar arquivamento', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  saved = await state(page);
  expect(saved.projects.find((x) => x.id === p)!.archivedAt).toBeTruthy();
  expect(saved.tasks.find((x) => x.id === t)!.status).toBe('open');
  await page.goto('/projetos');
  await choose(page, 'Arquivo dos projetos', 'Arquivados');
  await expect(
    page.getByRole('link', { name: saved.projects.find((x) => x.id === p)!.name, exact: true }),
  ).toBeVisible();
  await page.goto(`/projetos/${p}/ciclo`);
  await page
    .getByRole('checkbox', { name: 'Conferi o que volta a ficar ativo', exact: true })
    .check();
  await page.getByRole('button', { name: 'Restaurar projeto', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  expect((await state(page)).projects.find((x) => x.id === p)!.archivedAt).toBeNull();
});

test('relações e molde: prévia reaproveita somente etapas e marcos, sem execução', async ({
  page,
}, info) => {
  await page.goto('/');
  const a = await project(page, 'Origem ' + randomUUID().slice(0, 6)),
    b = await project(page, 'Destino ' + randomUUID().slice(0, 6));
  await write(page, { type: 'stage.create', scope: 'pessoal', projectId: a, name: 'Conferência' });
  await write(page, {
    type: 'milestone.create',
    scope: 'pessoal',
    projectId: a,
    title: 'Revisão pronta',
    criteria: 'Duas fontes conferidas',
    dueDate: '2026-12-18',
  });
  await task(page, 'Esta tarefa não faz parte do molde', a);
  await page.goto(`/projetos/${a}/relacoes`);
  await choose(page, 'Relação', 'Relacionado a');
  await choose(page, 'Outro projeto', (await state(page)).projects.find((x) => x.id === b)!.name);
  await page.getByRole('button', { name: 'Salvar relação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${a}$`));
  await page.goto(`/projetos/${a}/ciclo`);
  await choose(page, 'Ação do projeto', 'Arquivar projeto');
  await page
    .getByRole('checkbox', { name: 'Conferi o impacto do arquivamento', exact: true })
    .check();
  await page.getByRole('button', { name: 'Confirmar arquivamento', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${a}$`));
  await page.getByRole('button', { name: 'Organização do projeto', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Usar como molde', exact: true })).toBeVisible();
  await page.goto(`/projetos/${a}/molde`);
  await choose(
    page,
    'Projeto de destino',
    (await state(page)).projects.find((x) => x.id === b)!.name,
  );
  await page.getByRole('button', { name: 'Ver prévia da estrutura', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Revisar estrutura', exact: true })).toBeVisible();
  await expect(
    page.getByText('1 etapas e 1 marcos, com novas identidades.', { exact: true }),
  ).toBeVisible();
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath(`molde-${width}.png`), fullPage: true });
  }
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.getByRole('button', { name: 'Aplicar estrutura', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${b}$`));
  const saved = await state(page);
  expect(saved.stages.filter((x) => x.projectId === b)).toHaveLength(1);
  expect(saved.milestones.filter((x) => x.projectId === b)).toHaveLength(1);
  expect(saved.milestones.find((x) => x.projectId === b)).toMatchObject({
    status: 'pending',
    evidence: '',
    dueDate: null,
  });
  expect(saved.tasks.filter((x) => x.projectId === b)).toHaveLength(0);
  expect(saved.relations.some((x) => x.fromProjectId === a && x.toProjectId === b)).toBe(true);
});

test('tarefa: espera com motivo e checklist convertido em uma subtarefa datada', async ({
  page,
}) => {
  await page.goto('/');
  const t = await task(page, 'Revisar documento ' + randomUUID().slice(0, 6));
  await page.goto(`/tarefas/${t}/ciclo`);
  await choose(page, 'Mover para', 'Aguardando');
  await page
    .getByLabel('O que falta para continuar?', { exact: true })
    .fill('Aguardando confirmação do responsável.');
  await page.getByRole('button', { name: 'Aplicar situação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  expect((await state(page)).tasks.find((x) => x.id === t)).toMatchObject({
    status: 'waiting',
    waitingReason: 'Aguardando confirmação do responsável.',
  });
  await expect(page.getByRole('button', { name: 'Registrar avanço', exact: true })).toBeDisabled();
  await page.getByRole('link', { name: 'Mudar situação', exact: true }).click();
  await choose(page, 'Mover para', 'A fazer');
  await page.getByRole('button', { name: 'Aplicar situação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  await page.getByRole('button', { name: 'Checklist · 0', exact: true }).click();
  await page.getByRole('link', { name: 'Adicionar item', exact: true }).click();
  await page.getByLabel('Passo', { exact: true }).fill('Conferir referências');
  await page.getByRole('button', { name: 'Salvar passo', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  await page.getByRole('button', { name: 'Checklist · 1', exact: true }).click();
  await page.getByRole('link', { name: 'Conferir referências', exact: true }).click();
  await page.getByRole('button', { name: 'Transformar em subtarefa', exact: true }).click();
  await page.getByLabel('Prazo da subtarefa', { exact: true }).fill('18/12/2026');
  await page.getByRole('button', { name: 'Criar subtarefa deste passo', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  const saved = await state(page),
    item = saved.checklist.find((x) => x.taskId === t)!;
  expect(item.subtaskId).toBeTruthy();
  expect(saved.tasks.filter((x) => x.parentTaskId === t)).toHaveLength(1);
  expect(saved.tasks.find((x) => x.id === item.subtaskId)).toMatchObject({
    title: 'Conferir referências',
    dueDate: '2026-12-18',
    status: 'open',
  });
  expect(saved.tasks.find((x) => x.id === t)!.status).toBe('open');
});

test('prazo e horário: fonte explícita, planejamento e arquivo/restauro não inventam execução', async ({
  page,
}) => {
  await page.goto('/');
  const t = await task(page, 'Entrega documentada ' + randomUUID().slice(0, 6));
  await page.goto(`/tarefas/${t}/prazo-e-horario`);
  await choose(page, 'Natureza do prazo', 'Prazo externo');
  await page
    .getByLabel('Fonte do prazo', { exact: true })
    .fill('Comunicado de teste de 03/12/2026.');
  await page.getByLabel('Horário limite', { exact: true }).fill('18:00');
  await page.getByLabel('Dia planejado', { exact: true }).fill('18/12/2026');
  await page.getByLabel('Início planejado', { exact: true }).fill('10:00');
  await page.getByRole('button', { name: 'Salvar prazo e horário', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  let saved = await state(page);
  expect(saved.tasks.find((x) => x.id === t)).toMatchObject({
    dueKind: 'external',
    dueSource: 'Comunicado de teste de 03/12/2026.',
    dueTime: '18:00',
    plannedDate: '2026-12-18',
    plannedTime: '10:00',
  });
  expect(saved.activities.filter((x) => x.taskId === t)).toHaveLength(0);
  await page.goto(`/tarefas/${t}/ciclo`);
  await choose(page, 'Mover para', 'Arquivar tarefa');
  await page.getByRole('button', { name: 'Aplicar situação', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Arquivar tarefa?', exact: true })
    .getByRole('button', { name: 'Confirmar alteração', exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  await expect(
    page.getByRole('heading', { name: 'Tarefa arquivada ou suspensa', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Restaurar tarefa', exact: true }).click();
  await page.getByRole('button', { name: 'Aplicar situação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  saved = await state(page);
  expect(saved.tasks.find((x) => x.id === t)).toMatchObject({
    archivedAt: null,
    status: 'open',
    dueTime: '18:00',
  });
  expect(saved.activities.filter((x) => x.taskId === t)).toHaveLength(0);
});

test('vistas salvas e lote: seleção explícita, prévia, persistência e Desfazer protegido', async ({
  page,
}, info) => {
  await page.goto('/');
  const prefix = 'Lote ' + randomUUID().slice(0, 6),
    ids = [await task(page, `${prefix} A`), await task(page, `${prefix} B`)];
  await page.goto('/tarefas');
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await page.getByLabel('Buscar tarefa', { exact: true }).fill(prefix);
  await page.getByRole('button', { name: 'Selecionar tarefas', exact: true }).click();
  await page.getByRole('button', { name: 'Selecionar visíveis', exact: true }).click();
  await choose(page, 'Nova prioridade', 'Alta');
  await page.getByRole('button', { name: 'Revisar lote', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Revisar alteração em lote', exact: true })
    .getByRole('button', { name: 'Aplicar lote', exact: true })
    .click();
  await expect(
    page.getByRole('dialog', { name: 'Revisar alteração em lote', exact: true }),
  ).not.toBeVisible();
  expect(
    (await state(page)).tasks.filter((x) => ids.includes(x.id)).map((x) => x.priority),
  ).toEqual(['high', 'high']);
  await choose(page, 'Filtrar prioridade', 'Alta');
  await page.getByRole('link', { name: 'Salvar vista', exact: true }).click();
  await page.getByLabel('Nome da vista', { exact: true }).fill(prefix);
  await page.getByRole('button', { name: 'Salvar vista', exact: true }).click();
  await expect(page).toHaveURL(/\/tarefas$/);
  await page.getByRole('button', { name: 'Mais filtros', exact: true }).click();
  await choose(page, 'Vista salva', prefix);
  await expect(page.getByLabel('Buscar tarefa', { exact: true })).toHaveValue(prefix);
  await expect(page.getByRole('link', { name: `${prefix} A`, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quadro Kanban', exact: true }).click();
  await page.setViewportSize({ width: 960, height: 1000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: info.outputPath('quadro-seis-estados-960.png'), fullPage: true });
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page
    .getByRole('button', { name: 'Desfazer última alteração em lote', exact: true })
    .click();
  await expect
    .poll(async () =>
      (await state(page)).tasks.filter((x) => ids.includes(x.id)).map((x) => x.priority),
    )
    .toEqual(['none', 'none']);
  await choose(page, 'Filtrar prioridade', 'Todas');
  await page.getByRole('button', { name: 'Selecionar tarefas', exact: true }).click();
  await page.getByRole('button', { name: 'Selecionar visíveis', exact: true }).click();
  await choose(page, 'Nova prioridade', 'Alta');
  await page.getByRole('button', { name: 'Revisar lote', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Revisar alteração em lote', exact: true })
    .getByRole('button', { name: 'Aplicar lote', exact: true })
    .click();
  await expect(
    page.getByRole('dialog', { name: 'Revisar alteração em lote', exact: true }),
  ).not.toBeVisible();
  const changed = (await state(page)).tasks.find((task) => task.id === ids[0])!;
  await write(page, {
    type: 'task.update',
    scope: 'pessoal',
    taskId: changed.id,
    expectedVersion: changed.version,
    title: `${prefix} alteração posterior`,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page
    .getByRole('button', { name: 'Desfazer última alteração em lote', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText('mudaram depois do lote');
  const protectedState = await state(page);
  expect(
    protectedState.tasks.filter((task) => ids.includes(task.id)).map((task) => task.priority),
  ).toEqual(['high', 'high']);
  expect(protectedState.tasks.find((task) => task.id === ids[0])!.title).toBe(
    `${prefix} alteração posterior`,
  );
});

test('organização preserva rascunho em conflito e recupera a mesma operação após resposta perdida', async ({
  page,
}) => {
  await page.goto('/');
  const p = await project(page);
  await page.goto(`/projetos/${p}/organizar`);
  await page.getByLabel('Critério de conclusão', { exact: true }).fill('Meu critério revisado.');
  await write(page, {
    type: 'project.configure',
    scope: 'pessoal',
    projectId: p,
    expectedVersion: 1,
    criteria: 'Critério externo.',
    description: '',
    lifecycle: 'planned',
    targetPrecision: 'none',
    targetValue: null,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('button', { name: 'Revisar versão atual', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Critério de conclusão', { exact: true })).toHaveValue(
    'Meu critério revisado.',
  );
  await page.getByRole('button', { name: 'Revisar versão atual', exact: true }).click();
  await page.route(
    '**/api/commands',
    async (route) => {
      expect((await route.fetch()).status()).toBe(201);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Salvar organização do projeto', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  expect((await state(page)).projects.find((x) => x.id === p)).toMatchObject({
    criteria: 'Meu critério revisado.',
    version: 3,
  });
  expect(
    await page.evaluate(() => sessionStorage.getItem('imperador.v1.pending-command')),
  ).toBeNull();
});

test('pré-requisito recua ações de execução e revisão concorrente conserva a evidência', async ({
  page,
}) => {
  await page.goto('/');
  const a = await project(page, 'Projeto dependente ' + randomUUID().slice(0, 6)),
    b = await project(page, 'Pré-requisito ' + randomUUID().slice(0, 6));
  const taskId = await task(page, 'Ação bloqueada ' + randomUUID().slice(0, 6), a);
  await write(page, {
    type: 'project.relation.create',
    scope: 'pessoal',
    projectId: a,
    expectedVersion: (await state(page)).projects.find((project) => project.id === a)!.version,
    toProjectId: b,
    relationType: 'depends_on',
  });
  await page.goto(`/tarefas/${taskId}`);
  await expect(page.getByRole('button', { name: 'Registrar avanço', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Concluir tarefa', exact: true })).toBeDisabled();
  await expect(page.getByText('Execução depende de', { exact: false })).toBeVisible();
  const before = await state(page);
  await page.goto(`/projetos/${b}/ciclo`);
  await choose(page, 'Ação do projeto', 'Arquivar projeto');
  await expect(
    page.getByRole('link', {
      name: before.projects.find((project) => project.id === a)!.name,
      exact: true,
    }),
  ).toBeVisible();
  await page.goto(`/projetos/${a}/ciclo`);
  await page
    .getByLabel('Evidência de conclusão', { exact: true })
    .fill('Minha evidência ainda em elaboração.');
  const review = await (
    await page.request.get(`/api/v1/projects/${a}/review?scope=pessoal`)
  ).json();
  await write(page, {
    type: 'project.archive',
    scope: 'pessoal',
    projectId: a,
    expectedVersion: review.projectVersion,
    reviewRevision: review.revision,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('button', { name: 'Confirmar conclusão', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Atualizar revisão', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Ação do projeto', exact: true })).toContainText(
    'Restaurar projeto',
  );
  await expect(page.getByLabel('Rascunho de evidência preservado', { exact: true })).toHaveValue(
    'Minha evidência ainda em elaboração.',
  );
});
