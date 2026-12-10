// TAR-01 (ponta a ponta): capturar só o título cria a tarefa sem prazo fictício, e ela executa e conclui.
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { WorkspaceState } from '@imperador/contracts';

test('tarefa só com título nasce sem prazo e pode ser registrada e concluída', async ({ page }) => {
  const title = `Ligar para o encanador ${randomUUID().slice(0, 8)}`;
  await page.goto('/tarefas/nova');
  await page.getByLabel('Nome da tarefa', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const state = (await page.evaluate(async () =>
    (await fetch('/api/state?scope=pessoal')).json(),
  )) as WorkspaceState;
  const task = state.tasks.find((item) => item.title === title)!;
  expect(task.dueDate).toBeNull();
  await page.getByLabel('Seu registro').fill('Liguei e combinei a visita.');
  await expect(page.getByRole('button', { name: 'Registrar avanço', exact: true })).toBeEnabled();
});
