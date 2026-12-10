import { expect, type Page } from '@playwright/test';

/** Advance the default, three-step flow; only the caller submits the real command. */
export async function reviewProject(page: Page) {
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByLabel('Critério de conclusão', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Confira antes de criar', exact: true }),
  ).toBeVisible();
}
