// UX-01: celular e tablet não são bloqueados e os fluxos essenciais cabem na tela (sem rolagem horizontal).
import { test, expect } from '@playwright/test';

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const viewports = [
  { name: 'celular', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
];
const routes = ['/', '/tarefas/nova', '/projetos/novo', '/estudos', '/estudos/revisoes/hoje'];

for (const viewport of viewports) {
  test.describe(viewport.name, () => {
    test.use({
      viewport: { width: viewport.width, height: viewport.height },
      userAgent: IPHONE_UA,
      hasTouch: true,
      isMobile: true,
    });
    for (const route of routes) {
      test(`${route} abre sem bloqueio e sem rolagem horizontal`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(route);
        await expect(page.getByText('disponível para computador')).toHaveCount(0);
        await expect(page.locator('main').first()).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `rolagem horizontal em ${route}`).toBeLessThanOrEqual(1);
        expect(errors).toEqual([]);
      });
    }
  });
}
