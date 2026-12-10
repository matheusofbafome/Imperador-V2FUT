// UX-02: captura rápida universal (botão e Alt+N), âmbito explícito, tarefa sem prazo nem projeto.
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { WorkspaceState } from '@imperador/contracts';

const state = async (page: Page, scope: 'pessoal' | 'profissional') =>
  (await page.evaluate(
    async (s) => (await fetch(`/api/state?scope=${s}`)).json(),
    scope,
  )) as WorkspaceState;

test('captura pelo botão: só o título, no âmbito atual, sem prazo e sem projeto', async ({ page }) => {
  const title = `Ideia ${randomUUID().slice(0, 8)}`;
  await page.goto('/projetos');
  await page.getByRole('button', { name: /Capturar/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'Capturar' })).toBeVisible();
  await page.getByLabel('O que é?').fill(title);
  await page.getByRole('dialog').getByRole('button', { name: 'Capturar', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const task = (await state(page, 'pessoal')).tasks.find((item) => item.title === title)!;
  expect(task.dueDate).toBeNull();
  expect(task.projectId).toBeNull();
  expect(task.status).toBe('inbox');
  expect((await state(page, 'profissional')).tasks.some((item) => item.title === title)).toBe(false);
});

test('atalho Alt+N abre a captura e o âmbito profissional é escolhido de forma explícita', async ({ page }) => {
  const title = `Pauta ${randomUUID().slice(0, 8)}`;
  await page.goto('/tarefas');
  await expect(page.getByRole('button', { name: 'Capturar', exact: true })).toBeVisible();
  await page.keyboard.press('Alt+n');
  await expect(page.getByRole('dialog', { name: 'Capturar' })).toBeVisible();
  await page.getByLabel('O que é?').fill(title);
  await page.getByRole('combobox', { name: 'Onde guardar' }).click();
  await page.getByRole('option', { name: 'Profissional', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Capturar', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await state(page, 'profissional')).tasks.some((item) => item.title === title)).toBe(true);
  expect((await state(page, 'pessoal')).tasks.some((item) => item.title === title)).toBe(false);
});

test('captura vazia é recusada sem criar nada e a paleta de comandos também abre a captura', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Capturar/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Capturar', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Escreva o que você quer capturar');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page.getByRole('option', { name: /Capturar rapidamente/ }).click();
  await expect(page.getByRole('dialog', { name: 'Capturar' })).toBeVisible();
});
