import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Command, CommandRequest, CommandResult, WorkspaceState } from '@imperador/contracts';

const snapshot = async (page: Page): Promise<WorkspaceState> =>
  (await page.request.get('/api/state?scope=pessoal')).json();
async function command(page: Page, value: Command): Promise<CommandResult> {
  const session = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/commands', {
    headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
    data: { operationId: randomUUID(), command: value },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
async function choose(page: Page, label: string, value: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}
async function begin(page: Page, name: string) {
  await page.goto('/projetos/novo');
  await page.getByLabel('Nome do projeto', { exact: true }).fill(name);
  if (await page.locator('.engine-guide').isVisible()) await page.keyboard.press('Escape');
  await page
    .getByLabel('Resultado esperado', { exact: true })
    .fill('Organizar fontes e produzir uma síntese conferida.');
}
const next = (page: Page) => page.getByRole('button', { name: 'Continuar', exact: true }).click();

test('Atena reconhece a primeira tarefa preparada pelo usuário e avança sem duplicá-la', async ({
  page,
}) => {
  const name = `Projeto guiado composto ${randomUUID().slice(0, 6)}`;
  await page.goto('/');
  await choose(page, 'Contexto', 'Profissional');
  await page.getByRole('button', { name: 'Guia da Atena', exact: true }).click();
  await page.getByRole('link', { name: 'Criar projeto', exact: true }).click();
  await page.getByLabel('Nome do projeto', { exact: true }).fill(name);
  await page
    .getByLabel('Resultado esperado', { exact: true })
    .fill('Conferir um exemplo fictício de trabalho.');
  await page
    .getByRole('checkbox', { name: 'Definir critério e horizonte agora', exact: true })
    .uncheck();
  await page.getByRole('checkbox', { name: 'Preparar primeiras ações', exact: true }).check();
  await next(page);
  await page.getByRole('button', { name: 'Adicionar tarefa', exact: true }).click();
  await page.getByLabel('Nome da tarefa 1', { exact: true }).fill('Conferir exemplo fictício');
  await page.getByLabel('Prazo da tarefa 1', { exact: true }).fill('2027-01-11');
  await next(page);
  await expect(page.locator('.engine-guide')).toContainText('Passo 2 de 4');
  await expect(page.getByRole('button', { name: 'Salvar projeto', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Conferir exemplo fictício', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.engine-guide')).toContainText('Passo 4 de 4');
  const guide = await (await page.request.get('/api/onboarding?scope=profissional')).json();
  expect(guide.projectId).toBeTruthy();
  expect(guide.taskId).toBeTruthy();
  const saved: WorkspaceState = await (
    await page.request.get('/api/state?scope=profissional')
  ).json();
  expect(saved.tasks.filter((item) => item.projectId === guide.projectId)).toHaveLength(1);
  expect(saved.activities.filter((item) => item.taskId === guide.taskId)).toHaveLength(0);
  await page.keyboard.press('Escape');
});

test('preparação composta salva uma vez, preserva a potência e mantém recursos acessíveis', async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const suffix = randomUUID().slice(0, 6),
    projectName = `Preparação completa ${suffix}`;
  await page.goto('/');
  const source = await command(page, {
    type: 'project.create',
    scope: 'pessoal',
    name: `Molde ${suffix}`,
    outcome: 'Estrutura de referência.',
  });
  await command(page, {
    type: 'stage.create',
    scope: 'pessoal',
    projectId: source.receipt.entityId,
    name: 'Etapa de pesquisa',
  });
  await command(page, {
    type: 'milestone.create',
    scope: 'pessoal',
    projectId: source.receipt.entityId,
    title: 'Revisão por fontes',
    criteria: 'Fontes identificadas.',
    dueDate: null,
  });
  const before = await snapshot(page),
    requests: CommandRequest[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/commands')
      requests.push(request.postDataJSON());
  });
  await begin(page, projectName);
  for (const label of [
    'Relacionar com outros projetos',
    'Preparar etapas e marcos',
    'Vincular a estudos',
    'Preparar primeiras ações',
    'Vincular referências',
  ])
    await page.getByRole('checkbox', { name: label, exact: true }).check();
  await next(page);
  await page
    .getByLabel('Critério de conclusão', { exact: true })
    .fill('Síntese e critérios conferidos.');
  await choose(page, 'Situação do projeto', 'Ativo');
  await next(page);
  await page.getByRole('button', { name: 'Adicionar relação', exact: true }).click();
  await choose(page, 'Projeto da relação 1', `Molde ${suffix}`);
  await next(page);
  await page.getByRole('button', { name: 'Aproveitar um projeto como molde', exact: true }).click();
  await choose(page, 'Projeto de origem', `Molde ${suffix}`);
  await page.getByRole('checkbox', { name: 'Etapa: Etapa de pesquisa', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Marco: Revisão por fontes', exact: true }).check();
  await page.getByRole('button', { name: 'Adicionar etapa', exact: true }).click();
  await page.getByLabel('Etapa 1', { exact: true }).fill('Síntese');
  await page.getByRole('button', { name: 'Adicionar marco', exact: true }).click();
  await page.getByLabel('Título do marco 1', { exact: true }).fill('Documento revisado');
  await next(page);
  await page.getByRole('button', { name: 'Preparar nova matéria', exact: true }).click();
  await page.getByLabel('Nome da matéria', { exact: true }).fill(`Matemática ${suffix}`);
  await page
    .getByLabel('Objetivo de aprendizagem', { exact: true })
    .fill('Compreender os fundamentos com exemplos.');
  await page.getByRole('button', { name: 'Preparar prática única', exact: true }).click();
  await page.getByLabel('Nome da tarefa 1', { exact: true }).fill('Ler a fonte inicial');
  await page.getByLabel('Prazo da tarefa 1', { exact: true }).fill('2027-01-11');
  await choose(page, 'Etapa da tarefa 1', 'Etapa de pesquisa');
  await page.getByRole('button', { name: 'Mais opções da tarefa 1', exact: true }).click();
  await page.getByRole('button', { name: 'Adicionar passo à tarefa 1', exact: true }).click();
  await page.getByLabel('Passo 1 da tarefa 1', { exact: true }).fill('Anotar a referência');
  await page.getByRole('button', { name: 'Adicionar acompanhamento', exact: true }).click();
  await page
    .getByLabel('Assunto do acompanhamento 1', { exact: true })
    .fill('Conferir retorno da biblioteca');
  await page.getByLabel('Primeira checagem 1', { exact: true }).fill('2027-01-11');
  await page.getByRole('button', { name: 'Adicionar prática recorrente', exact: true }).click();
  await page.getByLabel('Nome da prática', { exact: true }).fill('Revisar fundamentos');
  await page.getByLabel('Começar em', { exact: true }).fill('2027-01-11');
  await page.getByLabel('Repetir até', { exact: true }).fill('2027-01-29');
  await page.getByLabel('Minutos por prática', { exact: true }).fill('30');
  await page.setViewportSize({ width: 960, height: 1000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const name of ['Tarefa preparada 1', 'Prática recorrente 1']) {
    const gap = await page.getByRole('region', { name, exact: true }).evaluate((section) => {
      const field = [...section.children].findLast((element) => element.tagName === 'LABEL');
      return field && field.previousElementSibling
        ? field.getBoundingClientRect().top -
            field.previousElementSibling.getBoundingClientRect().bottom
        : -1;
    });
    expect(gap).toBeGreaterThanOrEqual(8);
  }
  await page.screenshot({ path: info.outputPath('acoes-compostas-960.png'), fullPage: true });
  await next(page);
  await page.getByRole('button', { name: 'Preparar nova referência', exact: true }).click();
  await page
    .getByLabel('Título da referência', { exact: true })
    .fill(`Fonte de fundamentos ${suffix}`);
  await page
    .getByLabel('Endereço do link', { exact: true })
    .fill('https://example.org/fundamentos');
  await page.getByRole('button', { name: 'Onde usar a referência 1', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Projeto', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Tarefa: Ler a fonte inicial', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Programa: Revisar fundamentos', exact: true }).check();
  await next(page);
  await expect(page.getByRole('button', { name: 'Salvar projeto', exact: true })).toBeEnabled();
  expect(requests).toHaveLength(0);
  expect((await snapshot(page)).projects).toEqual(before.projects);
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: info.outputPath(`preparacao-composta-${width}.png`),
      fullPage: true,
    });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
  }
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].command.type).toBe('project.prepare');
  const saved = await snapshot(page),
    project = saved.projects.find((item) => item.name === projectName)!;
  const task = saved.tasks.find(
    (item) => item.projectId === project.id && item.title === 'Ler a fonte inicial',
  )!;
  const program = saved.studyPrograms.find((item) => item.projectId === project.id)!;
  expect(saved.stages.filter((item) => item.projectId === project.id)).toHaveLength(2);
  expect(saved.milestones.filter((item) => item.projectId === project.id)).toHaveLength(2);
  expect(saved.activities.filter((item) => item.projectId === project.id)).toHaveLength(0);
  expect(saved.tasks.filter((item) => item.projectId === project.id)).toHaveLength(3);
  expect(
    saved.subjectProjects.some(
      (item) => item.projectId === project.id && item.subjectId === task.studySubjectId,
    ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Estudos e referências', exact: true }).click();
  await expect(
    page.getByRole('link', { name: `Fonte de fundamentos ${suffix}`, exact: true }),
  ).toBeVisible();
  await page.goto(`/tarefas/${task.id}`);
  await page.getByRole('button', { name: 'Estudo e fontes', exact: true }).click();
  await expect(page.getByRole('link', { name: `Matemática ${suffix}`, exact: true })).toBeVisible();
  await expect(
    page.getByRole('link', { name: `Fonte de fundamentos ${suffix}`, exact: true }),
  ).toBeVisible();
  await page.goto(`/programas/${program.id}`);
  for (const label of ['Matéria do programa', 'Projeto do programa', 'Etapa do programa'])
    await expect(page.getByRole('combobox', { name: label, exact: true })).toBeDisabled();
  await page
    .getByLabel('Nome da prática', { exact: true })
    .fill('Revisar fundamentos com exemplos');
  await page.getByRole('button', { name: 'Salvar programa', exact: true }).click();
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
  expect((await snapshot(page)).studyPrograms.find((item) => item.id === program.id)?.title).toBe(
    'Revisar fundamentos com exemplos',
  );
  await page.goto(`/materias/${task.studySubjectId}`);
  await page.getByRole('button', { name: 'Arquivar matéria', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('suspende novas práticas');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
  expect(
    (await snapshot(page)).subjects.find((item) => item.id === task.studySubjectId)?.archivedAt,
  ).not.toBeNull();
  const reference = saved.references.find(
    (item) => item.title === `Fonte de fundamentos ${suffix}`,
  )!;
  await page.goto(`/referencias/${reference.id}`);
  await page
    .getByLabel('Trecho ou anotação', { exact: true })
    .fill('Uma anotação atualizada após a criação.');
  await page.getByRole('button', { name: 'Salvar referência', exact: true }).click();
  await expect(page).toHaveURL(/\/projetos$/);
  expect((await snapshot(page)).references.find((item) => item.id === reference.id)).toMatchObject({
    excerpt: 'Uma anotação atualizada após a criação.',
    atenaAllowed: false,
  });
  await page.goto(`/referencias/${reference.id}`);
  await page
    .locator('li')
    .filter({ has: page.getByRole('link', { name: 'Ler a fonte inicial', exact: true }) })
    .getByRole('button', { name: 'Remover vínculo', exact: true })
    .click();
  await expect(page).toHaveURL(/\/projetos$/);
  expect(
    (await snapshot(page)).referenceLinks.filter((item) => item.referenceId === reference.id),
  ).toHaveLength(1);
});

test('versões existentes exigem revisão explícita, preservando a matéria e o rascunho', async ({
  page,
}) => {
  const suffix = randomUUID().slice(0, 6),
    projectName = `Vínculo conferido ${suffix}`;
  await page.goto('/');
  const subject = await command(page, {
    type: 'subject.create',
    scope: 'pessoal',
    name: `Física ${suffix}`,
    objective: 'Objetivo compartilhado.',
  });
  await begin(page, projectName);
  await page
    .getByRole('checkbox', { name: 'Definir critério e horizonte agora', exact: true })
    .uncheck();
  await page.getByRole('checkbox', { name: 'Vincular a estudos', exact: true }).check();
  await next(page);
  await page.getByRole('button', { name: 'Vincular matéria existente', exact: true }).click();
  await choose(page, 'Matéria existente 1', `Física ${suffix}`);
  await command(page, {
    type: 'subject.update',
    scope: 'pessoal',
    subjectId: subject.receipt.entityId,
    expectedVersion: 1,
    name: `Física atualizada ${suffix}`,
    objective: 'Objetivo atualizado por outro acesso.',
  });
  await next(page);
  await expect(page.getByRole('button', { name: 'Salvar projeto', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Conferir vínculos existentes', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Objetivo atualizado por outro acesso.');
  await expect(page.getByRole('dialog')).toContainText('Alterado desde a escolha');
  await page.getByRole('button', { name: 'Aceitar versões conferidas', exact: true }).click();
  await page.getByRole('button', { name: 'Atualizar revisão', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Salvar projeto', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
  const saved = await snapshot(page);
  expect(saved.subjects.find((item) => item.id === subject.receipt.entityId)).toMatchObject({
    name: `Física atualizada ${suffix}`,
    objective: 'Objetivo atualizado por outro acesso.',
  });
  expect(saved.subjects.filter((item) => item.id === subject.receipt.entityId)).toHaveLength(1);
  await page.goto(`/materias/${subject.receipt.entityId}`);
  await page
    .getByLabel('Objetivo de aprendizagem', { exact: true })
    .fill('Rascunho local preservado.');
  const current = saved.subjects.find((item) => item.id === subject.receipt.entityId)!;
  await command(page, {
    type: 'subject.update',
    scope: 'pessoal',
    subjectId: current.id,
    expectedVersion: current.version,
    name: `Física revista ${suffix}`,
    objective: current.objective,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('button', { name: 'Revisar versão atual', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Conferir registro atual', exact: true }).click();
  await expect(page.locator('#latest-subject-name')).toHaveValue(`Física revista ${suffix}`);
  await page.getByRole('button', { name: 'Revisar versão atual', exact: true }).click();
  await expect(page.getByLabel('Nome da matéria', { exact: true })).toHaveValue(
    `Física revista ${suffix}`,
  );
  await expect(page.getByLabel('Objetivo de aprendizagem', { exact: true })).toHaveValue(
    'Rascunho local preservado.',
  );
  await page.getByRole('button', { name: 'Salvar matéria', exact: true }).click();
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
  expect((await snapshot(page)).subjects.find((item) => item.id === current.id)).toMatchObject({
    name: `Física revista ${suffix}`,
    objective: 'Rascunho local preservado.',
  });
});

test('resposta perdida da preparação recupera o conjunto sem duplicar registros', async ({
  page,
}) => {
  const suffix = randomUUID().slice(0, 6),
    name = `Conjunto recuperado ${suffix}`;
  await begin(page, name);
  await page
    .getByRole('checkbox', { name: 'Definir critério e horizonte agora', exact: true })
    .uncheck();
  await page.getByRole('checkbox', { name: 'Preparar primeiras ações', exact: true }).check();
  await next(page);
  await page.getByRole('button', { name: 'Adicionar tarefa', exact: true }).click();
  await page.getByLabel('Nome da tarefa 1', { exact: true }).fill('Primeira ação preservada');
  await page.getByLabel('Prazo da tarefa 1', { exact: true }).fill('2027-01-12');
  await next(page);
  await expect(page.getByRole('button', { name: 'Salvar projeto', exact: true })).toBeEnabled();
  await page.route(
    '**/api/commands',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Consultar confirmação', exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const saved = await snapshot(page),
    projects = saved.projects.filter((item) => item.name === name);
  expect(projects).toHaveLength(1);
  expect(saved.tasks.filter((item) => item.projectId === projects[0].id)).toHaveLength(1);
});
