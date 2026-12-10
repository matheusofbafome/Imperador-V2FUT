import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Command, CommandResult, LocalSession } from '@imperador/contracts';

async function save(page: Page, command: Command): Promise<CommandResult> {
  const session: LocalSession = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/commands', {
    headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
    data: { operationId: randomUUID(), command },
  });
  expect(response.status()).toBe(201);
  return response.json();
}
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('Atena contextual preserva rascunho e foco, navega por teclado e identifica orientação local', async ({
  page,
}, info) => {
  await page.goto('/projetos/novo');
  const name = page.getByLabel('Nome do projeto', { exact: true });
  await name.fill('Rascunho para orientação');
  const before = await (await page.request.get('/api/state?scope=pessoal')).json();
  const help = page.getByRole('button', { name: 'Ajuda da Atena', exact: true });
  await help.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Descreva um resultado reconhecível' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Nome do projeto', { exact: true })).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
  await expect(name).toHaveValue('Rascunho para orientação');
  expect(await (await page.request.get('/api/state?scope=pessoal')).json()).toEqual(before);
  // An intentional navigation still goes through the ordinary draft protection.
  await page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Atena', exact: true })
    .click();
  await expect(page.getByRole('dialog', { name: 'Sair sem salvar o rascunho?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuar preenchendo', exact: true }).click();
  await expect(name).toHaveValue('Rascunho para orientação');
  await name.fill('');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page
    .getByRole('dialog', { name: 'Comandos do Imperador' })
    .getByRole('combobox')
    .fill('Abrir Atena');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/atena$/);
  await expect(page.getByRole('heading', { name: 'Atena', exact: true })).toBeFocused();
  await expect(page.getByText(/IA externa não ativa|Modo local/)).toBeVisible();
  const topic = page.getByRole('combobox', { name: 'Assunto', exact: true });
  await topic.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: 'Registrar progresso ou conclusão' }).click();
  await expect(
    page.getByRole('heading', { name: 'Registre somente o que aconteceu' }),
  ).toBeVisible();
  for (const width of [1440, 960]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await noOverflow(page)).toBeTruthy();
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`atena-orientacao-${width}.png`),
      fullPage: true,
    });
  }
  expect(await (await page.request.get('/api/state?scope=pessoal')).json()).toEqual(before);
});

test('Atividade exibe fatos reais, recupera paginação, preserva origem e atualiza exclusões', async ({
  page,
}, info) => {
  await page.goto('/');
  const prefix = randomUUID().slice(0, 8);
  let latest: CommandResult | undefined;
  for (let index = 0; index < 24; index++)
    latest = await save(page, {
      type: 'project.create',
      scope: 'pessoal',
      name: `Projeto de atividade ${prefix} ${index}`,
      outcome: 'Fixture de paginação, sem conteúdo pessoal.',
    });
  await page.goto('/atividade');
  const table = page.getByRole('table', { name: 'Histórico de alterações confirmadas' });
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await expect(table.locator('tbody tr').first()).toContainText(
    `Projeto de atividade ${prefix} 23`,
  );
  await expect(table.locator('tbody tr').first()).toContainText('Você');
  let fail = true;
  await page.route('**/api/v1/activity?**', async (route) => {
    if (new URL(route.request().url()).searchParams.has('before') && fail) {
      fail = false;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'TEST_UNAVAILABLE',
          message: 'Falha controlada ao consultar anteriores.',
        }),
      });
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Carregar anteriores' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Os registros já carregados foram preservados.',
  );
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await page.getByRole('button', { name: 'Tentar novamente', exact: true }).click();
  await expect.poll(() => table.locator('tbody tr').count()).toBeGreaterThan(20);
  const keys = await table
    .locator('tbody tr')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key')));
  expect(new Set(keys).size).toBe(keys.length);
  await save(page, {
    type: 'project.delete',
    scope: 'pessoal',
    projectId: latest!.receipt.entityId,
    expectedVersion: 1,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText(/O contexto mudou desde esta leitura/)).toBeVisible();
  await page.getByRole('button', { name: 'Atualizar atividade' }).click();
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await expect(table.locator('tbody tr').first()).toContainText('Projeto excluído');
  await expect(table.locator('tbody tr').first()).toContainText('Projeto removido');
  await expect(
    page.getByRole('link', { name: `Projeto de atividade ${prefix} 23`, exact: true }),
  ).toHaveCount(0);
  for (const width of [1440, 960]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await noOverflow(page)).toBeTruthy();
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({ path: info.outputPath(`atividade-${width}.png`), fullPage: true });
  }
  const filter = page.getByRole('combobox', { name: 'Filtrar origem' });
  await filter.click();
  await page.getByRole('option', { name: 'Dot', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Nenhuma alteração de Dot neste contexto' }),
  ).toBeVisible();
  await filter.click();
  await page.getByRole('option', { name: 'Você', exact: true }).click();
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await page.getByRole('combobox', { name: 'Contexto', exact: true }).click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Atividade', exact: true })
    .click();
  await expect(page.getByText(`Projeto de atividade ${prefix} 22`, { exact: true })).toHaveCount(0);
});

test('leitura atrasada ou falha inicial não substitui outro filtro de atividade', async ({
  page,
}) => {
  await page.goto('/atividade');
  for (let index = 0; index < 21; index++)
    await save(page, {
      type: 'project.create',
      scope: 'pessoal',
      name: `Leitura isolada ${randomUUID().slice(0, 8)}`,
      outcome: 'Fixture independente de corrida entre filtros.',
    });
  await expect(page.getByRole('button', { name: 'Atualizar atividade' })).toBeEnabled();
  await page.getByRole('button', { name: 'Atualizar atividade' }).click();
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(20);
  let delayed: (() => void) | undefined;
  let started: (() => void) | undefined;
  const intercepted = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route('**/api/v1/activity?**', async (route) => {
    if (new URL(route.request().url()).searchParams.get('source') === 'dot') {
      started?.();
      await new Promise<void>((resolve) => {
        delayed = resolve;
      });
      await route
        .fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: [], nextCursor: null, revision: 0 }),
        })
        .catch(() => undefined);
    } else await route.continue();
  });
  const filter = page.getByRole('combobox', { name: 'Filtrar origem' });
  await filter.click();
  await page.getByRole('option', { name: 'Dot', exact: true }).click();
  await intercepted;
  await filter.click();
  await page.getByRole('option', { name: 'Você', exact: true }).click();
  const table = page.getByRole('table', { name: 'Histórico de alterações confirmadas' });
  await expect(table.locator('tbody tr')).toHaveCount(20);
  delayed?.();
  await page.unrouteAll({ behavior: 'wait' });
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await expect(page.getByRole('heading', { name: /Nenhuma alteração de Dot/ })).toHaveCount(0);
  let fail = true;
  await page.route('**/api/v1/activity?**', async (route) => {
    if (fail) {
      fail = false;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'TEST_UNAVAILABLE', message: 'Falha inicial controlada.' }),
      });
    } else await route.continue();
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Falha inicial controlada.');
  await expect(
    page.getByRole('heading', { name: 'Nenhuma alteração confirmada ainda' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Tentar novamente', exact: true }).click();
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await page.context().clearCookies();
  await page.getByRole('button', { name: 'Atualizar atividade' }).click();
  await expect(page.getByRole('alert')).toContainText('Abra novamente a sessão local');
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await page.getByRole('button', { name: 'Tentar novamente', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(table.locator('tbody tr')).toHaveCount(20);
});
