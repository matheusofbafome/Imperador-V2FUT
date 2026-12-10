import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { Command, CommandResult, LocalSession } from '@imperador/contracts';

// L3 — regressão: o heartbeat do Pomodoro (focus.heartbeat, ~60 s) percorre o mesmo `save()` de
// qualquer envio (define/limpa `pending` e faz `refresh()`), mas não pode limpar rascunhos de
// formulários abertos. O draft vive no estado local do componente e só `recovered` libera o
// `useDraftGuard`; o heartbeat não define `recovered` nem desmonta formulários.

async function write(page: Page, command: Command): Promise<CommandResult> {
  const session: LocalSession = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/commands', {
    headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
    data: { operationId: randomUUID(), command },
  });
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}

test('heartbeat do Pomodoro não limpa rascunho de formulário aberto', async ({ page }) => {
  await page.goto('/');
  // Foco livre em execução: o heartbeat a cada minuto pertence a esta sessão.
  const execution = (
    await write(page, {
      type: 'focus.start',
      scope: 'pessoal',
      activity: 'free',
      taskId: null,
      label: '[Fictício] Escrita',
      focusMinutes: 25,
      breakMinutes: 5,
    })
  ).receipt.entityId;
  const projectId = (
    await write(page, {
      type: 'project.create',
      scope: 'pessoal',
      name: 'Projeto de rascunho ' + randomUUID().slice(0, 6),
      outcome: 'Resultado fictício.',
    })
  ).receipt.entityId;

  await page.goto(`/projetos/${projectId}/organizar`);
  const field = page.getByLabel('Critério de conclusão', { exact: true });
  await field.fill('Rascunho que não pode sumir.');

  // Simula o pulso do Pomodoro (mesma rota de `save()`) e a atualização de estado que ele dispara.
  await write(page, {
    type: 'focus.heartbeat',
    scope: 'pessoal',
    executionId: execution,
    expectedVersion: 1,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  // O rascunho permanece; o pulso não zera o formulário.
  await expect(field).toHaveValue('Rascunho que não pode sumir.');
});
