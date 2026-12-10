import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { CommandRequest, WorkspaceState } from '@imperador/contracts';

const snapshot = async (page: Page): Promise<WorkspaceState> =>
  (await page.request.get('/api/state?scope=pessoal')).json();
async function choose(page: Page, label: string, value: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}
function captureCreates(page: Page) {
  const requests: CommandRequest[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/commands') {
      const value = request.postDataJSON() as CommandRequest;
      if (value.command.type === 'project.create') requests.push(value);
    }
  });
  return requests;
}
async function objective(page: Page, name: string) {
  await page.goto('/projetos/novo');
  await page.getByLabel('Nome do projeto', { exact: true }).fill(name);
  await page
    .getByLabel('Resultado esperado', { exact: true })
    .fill('Uma síntese curta, conferida e disponível para consulta.');
}
const option = (page: Page) =>
  page.getByRole('checkbox', { name: 'Definir critério e horizonte agora', exact: true });

test('criação guiada grava objetivo e organização somente após a revisão final', async ({
  page,
}, info) => {
  const name = `Criação guiada ${randomUUID().slice(0, 6)}`,
    requests = captureCreates(page);
  await objective(page, name);
  const before = await snapshot(page);
  await expect(option(page)).toBeChecked();
  await expect(page.getByRole('button', { name: 'Salvar projeto', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-tour-id="project.form.next"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByLabel('Critério de conclusão', { exact: true })).toBeFocused();
  await expect(page.locator('[data-tour-id="project.form.next"]')).toHaveCount(1);
  await page
    .getByLabel('Critério de conclusão', { exact: true })
    .fill('Duas referências conferidas e síntese revisada.');
  await choose(page, 'Situação do projeto', 'Ativo');
  await choose(page, 'Precisão da meta', 'Mês');
  await page.getByLabel('Meta', { exact: true }).fill('2027-06');
  await page.getByRole('button', { name: 'Contexto e regras', exact: true }).click();
  await page
    .getByLabel('Contexto do projeto', { exact: true })
    .fill('Revisão independente com fontes identificadas.');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Confira antes de criar', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Revisão final', exact: true })).toBeFocused();
  await expect(page.locator('[data-tour-id="project.form.submit"]')).toHaveCount(1);
  expect(requests).toHaveLength(0);
  expect((await snapshot(page)).projects).toEqual(before.projects);
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: info.outputPath(`revisao-criacao-${width}.png`),
      fullPage: true,
    });
  }
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].command).toMatchObject({
    type: 'project.create',
    name,
    details: {
      criteria: 'Duas referências conferidas e síntese revisada.',
      description: 'Revisão independente com fontes identificadas.',
      lifecycle: 'active',
      targetPrecision: 'month',
      targetValue: '2027-06',
    },
  });
  expect((await snapshot(page)).projects.filter((project) => project.name === name)).toHaveLength(
    1,
  );
  expect((await snapshot(page)).projects.find((project) => project.name === name)).toMatchObject({
    criteria: 'Duas referências conferidas e síntese revisada.',
    lifecycle: 'active',
    targetPrecision: 'month',
    targetValue: '2027-06',
  });
});

test('desmarcar organização permite objetivo e revisão sem enviar details', async ({ page }) => {
  const name = `Captura simples ${randomUUID().slice(0, 6)}`,
    requests = captureCreates(page);
  await objective(page, name);
  await option(page).uncheck();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Confira antes de criar', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Critério de conclusão', { exact: true })).toHaveCount(0);
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].command).not.toHaveProperty('details');
  expect((await snapshot(page)).projects.find((project) => project.name === name)).toMatchObject({
    criteria: '',
    description: '',
    lifecycle: 'planned',
    targetPrecision: 'none',
    targetValue: null,
  });
});

test('voltar e alternar a etapa opcional conserva todos os campos sem salvar', async ({ page }) => {
  const name = `Rascunho guiado ${randomUUID().slice(0, 6)}`,
    requests = captureCreates(page);
  await objective(page, name);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page
    .getByLabel('Critério de conclusão', { exact: true })
    .fill('Critério que deve sobreviver ao retorno.');
  await choose(page, 'Situação do projeto', 'Pausado');
  await choose(page, 'Precisão da meta', 'Ano');
  await page.getByLabel('Meta', { exact: true }).fill('2028');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.getByLabel('Critério de conclusão', { exact: true })).toHaveValue(
    'Critério que deve sobreviver ao retorno.',
  );
  await expect(page.getByLabel('Meta', { exact: true })).toHaveValue('2028');
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toHaveValue(name);
  await option(page).uncheck();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Confira antes de criar', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await option(page).check();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByLabel('Critério de conclusão', { exact: true })).toHaveValue(
    'Critério que deve sobreviver ao retorno.',
  );
  await expect(
    page.getByRole('combobox', { name: 'Situação do projeto', exact: true }),
  ).toContainText('Pausado');
  await expect(page.getByLabel('Meta', { exact: true })).toHaveValue('2028');
  expect(requests).toHaveLength(0);
  expect((await snapshot(page)).projects.some((project) => project.name === name)).toBe(false);
});

test('validação por etapa mantém rascunho, foco e calendário válido antes de enviar', async ({
  page,
}) => {
  const name = `Validação guiada ${randomUUID().slice(0, 6)}`,
    requests = captureCreates(page);
  await objective(page, name);
  await page.getByLabel('Resultado esperado', { exact: true }).fill('   ');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByLabel('Resultado esperado', { exact: true })).toBeFocused();
  await expect(page.locator('.record-form [role="alert"]')).toBeVisible();
  await page
    .getByLabel('Resultado esperado', { exact: true })
    .fill('Resultado preservado durante a correção de data.');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await choose(page, 'Precisão da meta', 'Dia');
  await page.getByLabel('Meta', { exact: true }).fill('2027-02-31');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.locator('.record-form [role="alert"]')).toBeVisible();
  await expect(page.getByLabel('Meta', { exact: true })).toBeFocused();
  expect(requests).toHaveLength(0);
  await page.getByLabel('Meta', { exact: true }).fill('2027-02-28');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Confira antes de criar', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Resultado preservado durante a correção de data.', { exact: true }),
  ).toBeVisible();
  expect(requests).toHaveLength(0);
});

test('resposta perdida preserva organização na revisão e recupera um único projeto', async ({
  page,
}) => {
  const name = `Recibo guiado ${randomUUID().slice(0, 6)}`;
  await objective(page, name);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page
    .getByLabel('Critério de conclusão', { exact: true })
    .fill('Critério confirmado no recibo.');
  await choose(page, 'Precisão da meta', 'Ano');
  await page.getByLabel('Meta', { exact: true }).fill('2029');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.route(
    '**/api/commands',
    async (route) => {
      expect((await route.fetch()).status()).toBe(201);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Confira antes de criar', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Critério confirmado no recibo.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const saved = (await snapshot(page)).projects.filter((project) => project.name === name);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    criteria: 'Critério confirmado no recibo.',
    targetPrecision: 'year',
    targetValue: '2029',
  });
  expect(
    await page.evaluate(() => sessionStorage.getItem('imperador.v1.pending-command')),
  ).toBeNull();
});

test('etapa de organização usa controles do motor, teclado e contraste em PC', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 960, height: 1000 });
  await objective(page, `Ergonomia guiada ${randomUUID().slice(0, 6)}`);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByLabel('Critério de conclusão', { exact: true })).toBeFocused();
  const situation = page.getByRole('combobox', { name: 'Situação do projeto', exact: true });
  await situation.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: 'Ativo', exact: true }).click();
  await expect(situation).toBeFocused();
  // Radix retains hidden form controls; only the styled triggers are exposed to users.
  await expect(page.locator('main select:not([aria-hidden="true"])')).toHaveCount(0);
  for (const select of await page.locator('main select').all())
    await expect(select).toHaveAttribute('tabindex', '-1');
  const precision = page.getByRole('combobox', { name: 'Precisão da meta', exact: true });
  await expect(precision).toContainText('Sem meta temporal');
  expect(
    await precision
      .locator(':scope > span')
      .first()
      .evaluate((span) => span.scrollWidth <= span.clientWidth),
  ).toBe(true);
  await choose(page, 'Precisão da meta', 'Mês');
  const target = page.getByLabel('Meta', { exact: true });
  await target.fill('2027-06');
  await expect(precision).toContainText('Mês');
  for (const control of [precision, target])
    expect(
      await control.evaluate((element) => {
        const bounds = element.getBoundingClientRect(),
          grid = element.closest('.project-target-fields')!.getBoundingClientRect();
        return bounds.left >= grid.left && bounds.right <= grid.right && bounds.width >= 120;
      }),
    ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('organizacao-com-meta-960.png'), fullPage: true });
  await choose(page, 'Precisão da meta', 'Sem meta temporal');
  await expect(target).toHaveCount(0);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('organizacao-guiada-960.png'), fullPage: true });
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toBeFocused();
});

for (const exit of ['cancelar', 'contexto'] as const) {
  test(`revisão protege o rascunho e o foco ao desistir de ${exit}`, async ({ page }, info) => {
    const name = `Revisão preservada ${randomUUID().slice(0, 6)}`,
      requests = captureCreates(page);
    await objective(page, name);
    await option(page).uncheck();
    await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    await expect(page.locator('#project-review')).toBeFocused();
    await expect(page.locator('form input, form textarea, form [role="combobox"]')).toHaveCount(0);
    if (exit === 'cancelar')
      await page.getByRole('link', { name: 'Cancelar', exact: true }).click();
    else await choose(page, 'Contexto', 'Profissional');
    const dialog = page.getByRole('dialog', {
      name: exit === 'cancelar' ? 'Sair sem salvar o rascunho?' : 'Trocar de contexto?',
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Continuar preenchendo', exact: true }),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await info.attach(`foco-apos-${exit}.json`, {
      body: JSON.stringify(
        await page.evaluate(() => {
          const element = document.activeElement as HTMLElement | null;
          return {
            tag: element?.tagName,
            id: element?.id,
            role: element?.getAttribute('role'),
            text: element?.textContent?.slice(0, 120),
          };
        }),
      ),
      contentType: 'application/json',
    });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const active = document.activeElement;
          return (
            active instanceof HTMLElement &&
            active.isConnected &&
            active !== document.body &&
            Boolean(
              active.closest('form') || active.matches('[role="combobox"][aria-label="Contexto"]'),
            )
          );
        }),
      )
      .toBe(true);
    if (exit === 'contexto') await expect(page.locator('#project-review')).toBeFocused();
    await expect(page.locator('form')).toContainText(name);
    await expect(page.getByRole('combobox', { name: 'Contexto', exact: true })).toContainText(
      'Pessoal',
    );
    await expect(page).toHaveURL(/\/projetos\/novo$/);
    expect(requests).toHaveLength(0);
    expect((await snapshot(page)).projects.some((project) => project.name === name)).toBe(false);
  });
}
