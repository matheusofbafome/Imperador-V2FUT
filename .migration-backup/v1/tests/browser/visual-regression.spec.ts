import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { Command, LocalSession } from '@imperador/contracts';

async function write(page: Page, command: Command) {
  const session = (await (await page.request.get('/api/session')).json()) as LocalSession;
  const response = await page.request.post('/api/commands', {
    headers: {
      Origin: 'http://127.0.0.1:8881',
      'X-CSRF-Token': session.csrfToken,
    },
    data: { operationId: randomUUID(), command },
  });
  expect(response.status(), await response.text()).toBe(201);
  return response.json() as Promise<{ receipt: { entityId: string } }>;
}

test('telas principais mantêm a aparência desktop', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Hoje', exact: true })).toBeVisible();
  const deferGuide = page.getByRole('button', { name: 'Agora não', exact: true });
  if (await deferGuide.isVisible()) {
    await deferGuide.click();
    await expect(deferGuide).toHaveCount(0);
  }

  const project = await write(page, {
    type: 'project.create',
    scope: 'pessoal',
    name: 'Projeto de referência visual',
    outcome: 'Concluir uma entrega fictícia para comparação de telas.',
  });
  await write(page, {
    type: 'task.create',
    scope: 'pessoal',
    projectId: project.receipt.entityId,
    title: 'Preparar resumo de referência',
    dueDate: '2030-12-20',
    plannedDate: '2030-12-10',
    priority: 'high',
    estimateMinutes: 60,
    parentTaskId: null,
    dependencyIds: [],
  });
  const subject = await write(page, {
    type: 'subject.create',
    scope: 'pessoal',
    name: 'Matéria de demonstração',
    objective: 'Dados fictícios usados para capturas automatizadas.',
  });
  await write(page, {
    type: 'studyCurriculum.create',
    scope: 'pessoal',
    subjectId: subject.receipt.entityId,
    projectId: null,
    referenceId: null,
    title: 'Plano de estudos de demonstração',
    sourceHash: null,
    activities: [
      {
        title: 'Organizar conceitos-chave',
        kind: 'lesson',
        pages: [],
        referenceIds: [],
        originalDate: null,
      },
    ],
  });
  await write(page, {
    type: 'calendarEvent.create',
    scope: 'pessoal',
    title: 'Compromisso de demonstração',
    description: '',
    location: '',
    allDay: false,
    startDate: '2030-12-10',
    endDate: '2030-12-10',
    startTime: '10:00',
    endTime: '11:00',
    nature: 'fixed',
    recurrence: 'none',
    recurrenceUntil: null,
    alertMinutes: null,
  });

  const screenshots = [
    { name: 'inicio', path: '/', heading: 'Hoje', content: 'Preparar resumo de referência' },
    {
      name: 'projetos',
      path: '/projetos',
      heading: 'Projetos',
      content: 'Projeto de referência visual',
    },
    {
      name: 'tarefas',
      path: '/tarefas?visao=list',
      heading: 'Tarefas',
      content: 'Preparar resumo de referência',
    },
    {
      name: 'estudos',
      path: '/estudos',
      heading: 'O que você vai estudar?',
      content: 'Matéria de demonstração',
    },
    {
      name: 'agenda',
      path: '/calendario?modo=agenda&data=2030-12-10',
      heading: 'Calendário unificado',
      content: 'Compromisso de demonstração',
    },
  ] as const;

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 1280, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    for (const screen of screenshots) {
      await page.goto(screen.path);
      await expect(page.getByRole('heading', { name: screen.heading, exact: true })).toBeVisible();
      await expect(page.getByText(screen.content, { exact: false }).first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      await expect(page).toHaveScreenshot(`${screen.name}-${viewport.width}.png`, {
        animations: 'disabled',
        caret: 'hide',
        maxDiffPixelRatio: 0.005,
      });
    }
  }
});
