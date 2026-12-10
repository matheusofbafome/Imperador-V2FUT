import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { profileDay, nextCheckDay } from '@imperador/domain';
import type { WorkspaceState } from '@imperador/contracts';
const state = async (page: import('@playwright/test').Page): Promise<WorkspaceState> =>
  (await page.request.get('/api/state?scope=pessoal')).json();
test('prazo opcional e acompanhamento: criação, checagem única, conclusão e pausa', async ({
  page,
}, info) => {
  const suffix = randomUUID().slice(0, 8),
    title = `Retorno ${suffix}`,
    day = profileDay();
  await page.goto('/tarefas/nova');
  await page.getByLabel('Nome da tarefa', { exact: true }).fill(`Ação ${suffix}`);
  // TAR-01: o prazo é opcional; sem salvar, nenhuma tarefa é criada e o campo não é obrigatório.
  await expect(page.getByLabel('Prazo', { exact: true })).not.toHaveAttribute('required');
  expect((await state(page)).tasks.some((t) => t.title === `Ação ${suffix}`)).toBe(false);
  await page.getByRole('link', { name: 'Criar acompanhamento' }).click();
  await page.getByRole('button', { name: 'Descartar e sair', exact: true }).click();
  await page.getByLabel('Assunto').fill(title);
  await page.getByLabel('Primeira checagem').fill(day.split('-').reverse().join('/'));
  // ACO-01: intervalo livre (valor + unidade); o atalho de 7 dias preenche os dois.
  await page.getByRole('button', { name: '7 dias', exact: true }).click();
  await expect(page.getByLabel('Quantidade do intervalo')).toHaveValue('7');
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath(`acompanhamento-${width}.png`), fullPage: true });
  }
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.getByRole('button', { name: 'Salvar acompanhamento' }).click();
  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row.getByRole('link', { name: 'Checagem aberta' })).toBeVisible();
  const first = (await state(page)).followups.find((f) => f.title === title)!;
  await page.reload();
  expect((await state(page)).tasks.filter((t) => t.followupId === first.id)).toHaveLength(1);
  await row.getByRole('link', { name: 'Checagem aberta' }).click();
  await page.getByRole('button', { name: 'Concluir tarefa', exact: true }).click();
  await expect(page.getByText('Concluída', { exact: true }).first()).toBeVisible();
  const current = (await state(page)).followups.find((f) => f.id === first.id)!;
  expect(current.nextCheckDate).toBe(nextCheckDay(day, 7));
  expect(current.status).toBe('active');
  await page.getByRole('link', { name: 'Ver acompanhamento' }).click();
  await page.getByRole('combobox', { name: 'Situação do acompanhamento' }).click();
  await page.getByRole('option', { name: 'Pausado', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar acompanhamento' }).click();
  await expect(row.getByText('Pausado', { exact: true })).toBeVisible();
});
test('resposta perdida do acompanhamento recupera a mesma operação e conserva o rascunho', async ({
  page,
}) => {
  const title = `Recuperação ${randomUUID().slice(0, 8)}`;
  await page.goto('/tarefas/acompanhamentos/novo');
  await page.getByLabel('Assunto').fill(title);
  await page.getByLabel('Primeira checagem').fill('31/02/2026');
  await page.getByRole('button', { name: 'Salvar acompanhamento' }).click();
  await expect(page.getByRole('alert')).toHaveText('Esta data não existe no calendário.');
  await expect(page.getByLabel('Assunto')).toHaveValue(title);
  await page.getByLabel('Primeira checagem').fill('01/12/2099');
  await page.route(
    '**/api/commands',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Salvar acompanhamento' }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Consultar confirmação' }).click();
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  expect((await state(page)).followups.filter((f) => f.title === title)).toHaveLength(1);
});
