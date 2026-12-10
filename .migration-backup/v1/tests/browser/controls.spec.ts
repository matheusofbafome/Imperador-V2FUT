import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { reviewProject } from './project-flow';

test('seleções do motor usam teclado, foco e menu acessível da identidade visual', async ({
  page,
}, info) => {
  await page.goto('/');
  const context = page.getByRole('combobox', { name: 'Contexto', exact: true });
  await expect(context).toContainText('Pessoal');
  await context.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('option', { name: 'Profissional', exact: true })).toBeFocused();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath('selecao-motor-1440.png') });
  await page.keyboard.press('Enter');
  await expect(context).toContainText('Profissional');
  await context.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Home');
  await page.keyboard.press('Escape');
  await expect(context).toBeFocused();
  await expect(context).toContainText('Profissional');
  await context.click();
  await page.getByRole('option', { name: 'Pessoal', exact: true }).click();
  await expect(context).toContainText('Pessoal');
  for (const width of [1440, 960]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/tarefas');
    await page.getByRole('combobox', { name: 'Filtrar situação' }).click();
    await page.getByRole('option', { name: 'Em andamento', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Filtrar situação' })).toContainText(
      'Em andamento',
    );
    await page.getByRole('combobox', { name: 'Filtrar projeto' }).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    await page.screenshot({ path: info.outputPath(`filtros-motor-${width}.png`) });
    await page.keyboard.press('Escape');
  }
});

test('troca de contexto protege o rascunho com diálogo do motor', async ({ page }) => {
  const nativeDialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    nativeDialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.goto('/projetos/novo');
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Um rascunho preservado');
  await page.getByRole('combobox', { name: 'Contexto' }).click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Trocar de contexto?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continuar preenchendo' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBeTruthy();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Nome do projeto', { exact: true })).toHaveValue(
    'Um rascunho preservado',
  );
  await expect(page.getByRole('combobox', { name: 'Contexto' })).toContainText('Pessoal');
  await page.getByRole('combobox', { name: 'Contexto' }).click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  await dialog.getByRole('button', { name: 'Descartar e trocar' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('combobox', { name: 'Contexto' })).toContainText('Profissional');
  expect(nativeDialogs).toEqual([]);
});

test('formulário exige título, permite projeto opcional e centraliza em ultrawide', async ({
  page,
}) => {
  await page.goto('/projetos/novo');
  await page.getByLabel('Nome do projeto', { exact: true }).fill('Controles com vínculo real');
  await page
    .getByLabel('Resultado esperado')
    .fill('Verificar uma escolha explícita no formulário.');
  await reviewProject(page);
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Controles com vínculo real' })).toBeVisible();
  await page.goto('/tarefas/nova');
  await expect(page.getByRole('combobox', { name: 'Projeto', exact: true })).toContainText(
    'Sem projeto',
  );
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page).toHaveURL(/\/tarefas\/nova$/);
  await expect(page.getByLabel('Nome da tarefa', { exact: true })).toBeFocused();
  await page.getByLabel('Nome da tarefa', { exact: true }).fill('Escolher um projeto no seletor');
  await page.getByLabel('Prazo', { exact: true }).fill('18/12/2026');
  await page.getByRole('combobox', { name: 'Projeto', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: 'Controles com vínculo real', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Escolher um projeto no seletor' })).toBeVisible();
  await page.goto('/');
  await page.setViewportSize({ width: 2560, height: 1200 });
  await expect(page.locator('main .page-stack')).toBeVisible();
  // G6: <main> ocupa a área de trabalho; a página "wide" (Início) é limitada a 1600px e centralizada.
  const geometry = await page.locator('main').evaluate((node) => {
    const main = node.getBoundingClientRect();
    const workspace = node.parentElement!.getBoundingClientRect();
    const page = node.querySelector('.page-stack')!.getBoundingClientRect();
    return {
      mainWidth: main.width,
      workspaceWidth: workspace.width,
      width: page.width,
      left: page.left - main.left,
      right: main.right - page.right,
    };
  });
  expect(geometry.mainWidth).toBe(geometry.workspaceWidth);
  expect(geometry.width).toBe(1600);
  expect(Math.abs(geometry.left - geometry.right)).toBeLessThan(1);
});
