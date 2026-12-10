import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type {
  Command,
  CommandResult,
  LocalSession,
  Scope,
  WorkspaceState,
} from '@imperador/contracts';
async function state(page: Page, scope: Scope = 'pessoal'): Promise<WorkspaceState> {
  return (await page.request.get(`/api/state?scope=${scope}`)).json();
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
async function project(page: Page, name = `Projeto de manutenção ${randomUUID().slice(0, 8)}`) {
  return (
    await write(page, {
      type: 'project.create',
      scope: 'pessoal',
      name,
      outcome: 'Resultado fictício de manutenção.',
    })
  ).receipt.entityId;
}
async function task(page: Page, projectId: string, title = 'Ação fictícia para revisar') {
  return (
    await write(page, {
      dueDate: '2026-12-18',
      type: 'task.create',
      scope: 'pessoal',
      projectId,
      title,
    })
  ).receipt.entityId;
}
async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function action(page: Page, option: string) {
  await choose(page, 'Ação de manutenção', option);
}
async function deletion(page: Page, noun: string) {
  await page.getByRole('button', { name: 'Revisar exclusão', exact: true }).click();
  await expect(page.getByRole('dialog', { name: `Excluir ${noun}?`, exact: true })).toBeVisible();
  await page.getByTestId('management-confirm-delete').click();
}
test('manutenção edita, ordena e move mantendo identidades e progresso', async ({ page }, info) => {
  await page.goto('/');
  const p1 = await project(page);
  const p2Name = `Destino ${randomUUID().slice(0, 8)}`;
  const p2 = await project(page, p2Name);
  const t1 = await task(page, p1, 'Primeira ação da lista');
  const t2 = await task(page, p1, 'Segunda ação da lista');
  const progress = await write(page, {
    type: 'task.progress',
    scope: 'pessoal',
    taskId: t2,
    expectedVersion: 1,
    kind: 'progress',
    note: 'Avanço fictício que acompanha a tarefa.',
  });
  const originalActivity = (await state(page)).activities.find(
    (item) => item.id === progress.receipt.activityId,
  )!;
  await page.goto(`/projetos/${p2}`);
  await page.getByRole('link', { name: 'Gerenciar projeto' }).click();
  await page
    .getByLabel('Resultado esperado', { exact: true })
    .fill('Resultado ajustado com intenção explícita.');
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p2}$`));
  await page.reload();
  await expect(page.getByText('Resultado ajustado com intenção explícita.')).toBeVisible();
  await page.getByRole('link', { name: 'Gerenciar projeto' }).click();
  await action(page, 'Alterar posição');
  await choose(page, 'Posição na lista', '1ª posição');
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p2}$`));
  expect((await state(page)).projects[0].id).toBe(p2);
  await page.goto(`/tarefas/${t2}`);
  await page.getByRole('link', { name: 'Gerenciar tarefa' }).click();
  await page
    .getByLabel('Título da tarefa', { exact: true })
    .fill('Ação revisada sem novo cadastro');
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Ação revisada sem novo cadastro', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Gerenciar tarefa' }).click();
  await action(page, 'Alterar posição');
  await choose(page, 'Posição na lista', '1ª posição');
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t2}$`));
  expect(
    (await state(page)).tasks.filter((item) => item.projectId === p1).map((item) => item.id),
  ).toEqual([t2, t1]);
  await page.getByRole('link', { name: 'Gerenciar tarefa' }).click();
  await action(page, 'Mudar de projeto');
  await choose(page, 'Projeto de destino', p2Name);
  for (const width of [1440, 960]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`manutencao-mover-${width}.png`),
      fullPage: true,
    });
  }
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t2}$`));
  const after = await state(page);
  expect(after.tasks.filter((item) => item.id === t2)).toHaveLength(1);
  expect(after.tasks.find((item) => item.id === t2)?.projectId).toBe(p2);
  const moved = after.activities.find((item) => item.id === originalActivity.id)!;
  expect({
    id: moved.id,
    taskId: moved.taskId,
    note: moved.note,
    createdAt: moved.createdAt,
    source: moved.source,
  }).toEqual({
    id: originalActivity.id,
    taskId: t2,
    note: originalActivity.note,
    createdAt: originalActivity.createdAt,
    source: originalActivity.source,
  });
  expect(moved.projectId).toBe(p2);
  await expect(page.getByRole('link', { name: p2Name, exact: true })).toBeVisible();
});
test('reabertura, correção e exclusão recalculam situação com confirmação acessível', async ({
  page,
}, info) => {
  await page.goto('/');
  const p = await project(page);
  const t = await task(page, p);
  await write(page, {
    type: 'task.progress',
    scope: 'pessoal',
    taskId: t,
    expectedVersion: 1,
    kind: 'complete',
    note: 'Conclusão fictícia anterior.',
  });
  await page.goto(`/tarefas/${t}`);
  await page.getByRole('link', { name: 'Gerenciar tarefa' }).click();
  await action(page, 'Reabrir tarefa');
  await page.getByRole('button', { name: 'Reabrir tarefa', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  expect((await state(page)).tasks.find((item) => item.id === t)?.status).toBe('open');
  await expect(page.getByText('Conclusão fictícia anterior.', { exact: true })).toBeVisible();
  await page.getByLabel('Seu registro', { exact: true }).fill('Avanço do ciclo seguinte.');
  await page.getByRole('button', { name: 'Registrar avanço', exact: true }).click();
  await expect(page.getByText('Avanço do ciclo seguinte.', { exact: true })).toBeVisible();
  const original = (await state(page)).activities.find(
    (item) => item.taskId === t && item.kind === 'progress',
  )!;
  await page
    .getByTestId(`activity-record-${original.id}`)
    .getByRole('link', { name: 'Corrigir registro' })
    .click();
  await choose(page, 'Tipo de registro', 'Conclusão');
  await page
    .getByLabel('Texto do registro', { exact: true })
    .fill('Conclusão corrigida do ciclo seguinte.');
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  const corrected = (await state(page)).activities.find((item) => item.id === original.id)!;
  expect(corrected.createdAt).toBe(original.createdAt);
  expect(corrected.source).toBe('user');
  expect((await state(page)).tasks.find((item) => item.id === t)?.status).toBe('completed');
  await page
    .getByTestId(`activity-record-${original.id}`)
    .getByRole('link', { name: 'Corrigir registro' })
    .click();
  await action(page, 'Excluir registro');
  await page.getByRole('button', { name: 'Revisar exclusão', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Excluir registro?', exact: true });
  await expect(dialog.getByRole('button', { name: 'Manter registro' })).toBeFocused();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath('exclusao-registro.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Revisar exclusão', exact: true })).toBeFocused();
  expect((await state(page)).activities.some((item) => item.id === original.id)).toBeTruthy();
  await deletion(page, 'registro');
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  expect((await state(page)).tasks.find((item) => item.id === t)?.status).toBe('open');
  expect((await state(page)).activities.some((item) => item.id === original.id)).toBeFalsy();
  await page.getByRole('link', { name: 'Gerenciar tarefa' }).click();
  await action(page, 'Excluir tarefa');
  await deletion(page, 'tarefa');
  await expect(page).toHaveURL(/\/tarefas$/);
  expect((await state(page)).tasks.some((item) => item.id === t)).toBeFalsy();
  expect((await state(page)).activities.some((item) => item.taskId === t)).toBeFalsy();
  await page.goto(`/projetos/${p}/gerenciar?acao=excluir`);
  await deletion(page, 'projeto');
  await expect(page).toHaveURL(/\/projetos$/);
  expect((await state(page)).projects.some((item) => item.id === p)).toBeFalsy();
});
test('conflito conserva campos editados e remoção externa preserva rascunhos', async ({ page }) => {
  await page.goto('/');
  const p = await project(page);
  await page.goto(`/projetos/${p}/gerenciar`);
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Meu nome em revisão');
  await write(page, {
    type: 'project.update',
    scope: 'pessoal',
    projectId: p,
    expectedVersion: 1,
    outcome: 'Resultado atualizado por outra aba.',
  });
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Revisão de alteração externa' })).toBeVisible();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toHaveValue(
    'Meu nome em revisão',
  );
  await page.getByRole('button', { name: 'Revisar usando dados atuais' }).click();
  await expect(page.getByLabel('Resultado esperado', { exact: true })).toHaveValue(
    'Resultado atualizado por outra aba.',
  );
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  const final = (await state(page)).projects.find((item) => item.id === p)!;
  expect([final.name, final.outcome]).toEqual([
    'Meu nome em revisão',
    'Resultado atualizado por outra aba.',
  ]);
  const t = await task(page, p);
  await page.goto(`/tarefas/${t}/gerenciar`);
  await page.getByLabel('Título da tarefa', { exact: true }).fill('Texto que não pode desaparecer');
  await write(page, { type: 'task.delete', scope: 'pessoal', taskId: t, expectedVersion: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('alert')).toContainText('Seu rascunho continua aqui para copiar');
  await expect(page.getByLabel('Título da tarefa', { exact: true })).toHaveValue(
    'Texto que não pode desaparecer',
  );
  await expect(page.getByRole('button', { name: 'Salvar alteração', exact: true })).toBeDisabled();
  await choose(page, 'Contexto', 'Profissional');
  await expect(page.getByRole('dialog', { name: 'Trocar de contexto?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Título da tarefa', { exact: true })).toHaveValue(
    'Texto que não pode desaparecer',
  );
  await expect(page.getByRole('combobox', { name: 'Contexto', exact: true })).toContainText(
    'Pessoal',
  );
  await page.getByLabel('Título da tarefa', { exact: true }).fill('');
  // A full navigation intentionally discards this synthetic draft; a separate task exercises the execution form.
  const t2 = await task(page, p, 'Tarefa com rascunho de execução');
  await page.goto(`/tarefas/${t2}`);
  await page.getByLabel('Seu registro', { exact: true }).fill('Avanço ainda não confirmado');
  await write(page, { type: 'task.delete', scope: 'pessoal', taskId: t2, expectedVersion: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('heading', { name: 'Esta tarefa foi removida' })).toBeVisible();
  await expect(page.getByLabel('Rascunho preservado')).toHaveValue('Avanço ainda não confirmado');
  await choose(page, 'Contexto', 'Profissional');
  await expect(page.getByRole('dialog', { name: 'Trocar de contexto?' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await state(page)).activities.some((item) => item.taskId === t2)).toBeFalsy();
});
test('resposta perdida de edição e exclusão recupera o mesmo pedido e o destino correto após recarga', async ({
  page,
}) => {
  await page.goto('/');
  const p = await project(page);
  const t = await task(page, p);
  const progress = await write(page, {
    type: 'task.progress',
    scope: 'pessoal',
    taskId: t,
    expectedVersion: 1,
    kind: 'progress',
    note: 'Registro para recuperação.',
  });
  let loseType = '';
  const operationIds: string[] = [];
  await page.route('**/api/commands', async (route) => {
    const body = route.request().postDataJSON();
    if (body.command.type === loseType) {
      loseType = '';
      operationIds.push(body.operationId);
      const saved = await route.fetch();
      expect(saved.status()).toBe(201);
      await route.abort('failed');
    } else await route.continue();
  });
  await page.goto(`/projetos/${p}/gerenciar`);
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Nome salvo com resposta perdida');
  loseType = 'project.update';
  await page.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${p}$`));
  await expect(
    page.getByRole('heading', { name: 'Nome salvo com resposta perdida', exact: true }),
  ).toBeVisible();
  await page.goto(`/tarefas/${t}/registros/${progress.receipt.activityId}/gerenciar?acao=excluir`);
  loseType = 'activity.delete';
  await deletion(page, 'registro');
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tarefas/${t}$`));
  await expect(
    page.getByRole('heading', { name: 'Ainda sem registros', exact: true }),
  ).toBeVisible();
  await page.goto(`/tarefas/${t}/gerenciar?acao=excluir`);
  loseType = 'task.delete';
  await deletion(page, 'tarefa');
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(/\/tarefas$/);
  await page.goto(`/projetos/${p}/gerenciar?acao=excluir`);
  loseType = 'project.delete';
  await deletion(page, 'projeto');
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(/\/projetos$/);
  const events = await (
    await page.request.get('/api/v1/activity?scope=pessoal&limit=100&order=desc')
  ).json();
  for (const id of operationIds)
    expect(
      events.items.filter((item: { operationId: string }) => item.operationId === id),
    ).toHaveLength(1);
  expect(
    await page.evaluate(() => sessionStorage.getItem('imperador.v1.pending-command')),
  ).toBeNull();
});
test('vínculos impedem exclusão e rejeição definitiva na recuperação libera a revisão', async ({
  page,
}) => {
  await page.goto('/');
  const p = await project(page);
  await page.goto(`/projetos/${p}/gerenciar?acao=excluir`);
  let drop = true;
  await page.route('**/api/commands', async (route) => {
    if (drop) {
      drop = false;
      await route.abort('failed');
    } else await route.continue();
  });
  await deletion(page, 'projeto');
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  const t = await task(page, p, 'Vínculo criado durante a interrupção');
  // L3: exclusão em cascata exige "sem progresso". Concluir a tarefa registra execução e bloqueia.
  {
    const session: LocalSession = await (await page.request.get('/api/session')).json();
    const progress = await page.request.post('/api/commands', {
      headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
      data: {
        operationId: randomUUID(),
        command: {
          type: 'task.progress',
          scope: 'pessoal',
          taskId: t,
          expectedVersion: 1,
          kind: 'complete',
          note: 'Executada durante a interrupção.',
        },
      },
    });
    expect(progress.status()).toBeGreaterThanOrEqual(200);
    expect(progress.status()).toBeLessThan(300);
  }
  await page.getByRole('button', { name: 'Reenviar mesmo pedido', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toHaveCount(0);
  await expect(page.getByText(/progresso ou execução registrada/)).toBeVisible();
  expect((await state(page)).projects.some((item) => item.id === p)).toBeTruthy();
  expect((await state(page)).tasks.some((item) => item.id === t)).toBeTruthy();
  expect(
    await page.evaluate(() => sessionStorage.getItem('imperador.v1.pending-command')),
  ).toBeNull();
  await action(page, 'Editar informações');
  await page
    .getByLabel('Nome do projeto', { exact: true })
    .fill('Rascunho mantido na troca de ação');
  await action(page, 'Alterar posição');
  await expect(page.getByRole('dialog', { name: 'Sair sem salvar o rascunho?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuar preenchendo', exact: true }).click();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toHaveValue(
    'Rascunho mantido na troca de ação',
  );
  await expect(
    page.getByRole('combobox', { name: 'Ação de manutenção', exact: true }),
  ).toContainText('Editar informações');
});
