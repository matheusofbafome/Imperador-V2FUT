import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type {
  Command,
  CommandResult,
  KnowledgeEntry,
  StudyPage,
  CurriculumActivity,
  StudySession,
  StudyReview,
} from '@imperador/contracts';

const suffix = () => randomUUID().slice(0, 7);
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
function nextWeekday() {
  const date = new Date(`${today()}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 3);
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
async function command(page: Page, value: Command): Promise<CommandResult> {
  const session = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/commands', {
    headers: { Origin: 'http://127.0.0.1:8871', 'X-CSRF-Token': session.csrfToken },
    data: { operationId: randomUUID(), command: value },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
async function read<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get(path);
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function boot(page: Page) {
  await page.goto('/');
  if (await page.locator('.engine-guide').isVisible()) await page.keyboard.press('Escape');
}
async function subject(page: Page, name: string) {
  return (
    await command(page, {
      type: 'subject.create',
      scope: 'pessoal',
      name,
      objective: 'Compreender o conteúdo e registrar evidências reais.',
    })
  ).receipt.entityId;
}
async function source(page: Page, title: string) {
  return (
    await command(page, {
      type: 'knowledge.create',
      scope: 'pessoal',
      reference: {
        title,
        kind: 'text',
        locator: 'Caderno fictício de testes',
        excerpt: 'Definição e exemplo.',
        provenance: 'Dados de demonstração',
        atenaAllowed: false,
      },
      details: {
        body: 'Primeiro parágrafo sobre grandezas.\n\nSegundo parágrafo com exemplos e unidades.',
        course: 'Fundamentos',
        module: 'Grandezas',
        tags: ['física'],
        reviewState: 'current',
      },
      document: false,
    })
  ).receipt.entityId;
}

test.afterEach(async ({ page }, info) => {
  if (!info.title.startsWith('sessão única')) return;
  const overview = await read<{ activeSession: StudySession | null }>(
    page,
    '/api/v1/study/overview?scope=pessoal',
  );
  if (!overview.activeSession?.topic.startsWith('Sessão Foco ')) return;
  const current = await read<StudySession>(
    page,
    `/api/v1/study/sessions/${overview.activeSession.id}?scope=pessoal`,
  );
  if (['active', 'paused', 'recovery_required'].includes(current.status))
    await command(page, {
      type: 'studySession.discard',
      scope: 'pessoal',
      id: current.id,
      expectedVersion: current.version,
    });
});

test('Biblioteca conserva leitura, foco e rascunho após resposta perdida; PC sem estouro', async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await boot(page);
  const name = `Fonte ${suffix()}`;
  await page.goto('/conhecimento/nova');
  await page.getByLabel('Título da referência', { exact: true }).fill(name);
  await choose(page, 'Tipo de referência', 'Texto ou anotação');
  await page.getByLabel('Origem ou localização', { exact: true }).fill('Anotação pessoal fictícia');
  await page.getByLabel('Texto da referência', { exact: true }).fill('Um trecho preservado.');
  await page
    .getByLabel('Conteúdo selecionado', { exact: true })
    .fill('Primeiro parágrafo.\n\nSegundo parágrafo.');
  await page.getByRole('button', { name: 'Salvar fonte', exact: true }).click();
  await expect(page).toHaveURL(/conhecimento\/biblioteca\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar ponto de leitura', exact: true }).click();
  await expect
    .poll(
      async () =>
        (await read<KnowledgeEntry>(page, `/api/v1/knowledge/${id}?scope=pessoal`)).reading
          .updatedAt,
    )
    .not.toBeNull();
  await page.getByRole('link', { name: 'Voltar à lista', exact: true }).click();
  await expect(page.locator(`[data-reference-id="${id}"]`)).toBeFocused();
  await page.locator(`[data-reference-id="${id}"]`).click();
  await page.getByRole('button', { name: 'Manutenção da fonte', exact: true }).click();
  await page.getByRole('link', { name: 'Editar fonte', exact: true }).click();
  await page
    .getByLabel('Conteúdo selecionado', { exact: true })
    .fill('Texto revisado sem duplicar a fonte.');
  let lost = false;
  await page.route('**/api/commands', async (route) => {
    const data = route.request().postDataJSON();
    if (!lost && data.command.type === 'knowledge.configure') {
      lost = true;
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Salvar fonte', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Salvamento pendente' })).toBeVisible();
  await expect(page.getByLabel('Conteúdo selecionado', { exact: true })).toHaveValue(
    'Texto revisado sem duplicar a fonte.',
  );
  await page.getByRole('button', { name: 'Consultar confirmação', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/biblioteca/${id}$`));
  const entry = await read<KnowledgeEntry>(page, `/api/v1/knowledge/${id}?scope=pessoal`);
  expect(entry.reference.version).toBe(2);
  expect(entry.readingCurrent).toBe(false);
  expect(entry.details.body).toBe('Texto revisado sem duplicar a fonte.');
  await page.unroute('**/api/commands');
  const directory = resolve('../.local/v1-implementation/visual-knowledge-studies');
  await mkdir(directory, { recursive: true });
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: resolve(directory, `biblioteca-leitor-${width}.png`),
      fullPage: true,
    });
  }
});

test('documento e atualização seletiva preservam permissão, vínculos e identidade', async ({
  page,
}) => {
  await boot(page);
  const title = `Documento ${suffix()}`,
    id = await source(page, title);
  await page.goto(`/conhecimento/biblioteca/${id}/documento`);
  await choose(page, 'Estado declarado', 'Enviado');
  await page
    .getByLabel('Evidência ou relato', { exact: true })
    .fill('Protocolo fictício confirmado no teste.');
  await page.getByRole('button', { name: 'Registrar estado', exact: true }).click();
  await expect(page.getByText('Enviado · declarado', { exact: true })).toBeVisible();
  const prior = await read<KnowledgeEntry>(page, `/api/v1/knowledge/${id}?scope=pessoal`);
  const packet = {
    version: 1,
    sources: [
      {
        referenceId: id,
        origin: { key: `fonte-${id}`, path: 'caderno/conteudo.md', hash: 'a'.repeat(64) },
        fields: {
          title: `${title} revisado`,
          excerpt: prior.reference.excerpt,
          locator: prior.reference.locator,
          provenance: prior.reference.provenance,
          body: prior.details.body,
        },
      },
    ],
  };
  await page.goto('/conhecimento/atualizacoes');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'fontes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(packet)),
  });
  await page.getByRole('button', { name: 'Comparar atualização', exact: true }).click();
  await choose(page, `Escolha para Título de ${title}`, 'Aceitar fonte');
  await page.getByRole('button', { name: 'Aplicar seleção conferida', exact: true }).click();
  await expect(page).toHaveURL(/conhecimento\/biblioteca$/);
  const after = await read<KnowledgeEntry>(page, `/api/v1/knowledge/${id}?scope=pessoal`);
  expect(after.reference.title).toBe(`${title} revisado`);
  expect(after.reference.atenaAllowed).toBe(false);
  expect(after.details.document?.state).toBe('sent');
  expect(after.documentHistory).toHaveLength(1);
  expect(after.reference.id).toBe(id);
});

test('currículo combina programação, relato parcial, fontes e revisão incremental sem fabricar tempo', async ({
  page,
}) => {
  test.setTimeout(120000);
  await boot(page);
  const name = `Física ${suffix()}`,
    subjectId = await subject(page, name),
    sourceId = await source(page, `Material ${name}`);
  await page.goto('/estudos/curriculos/novo');
  await page.getByLabel('Título do currículo', { exact: true }).fill(`Fundamentos ${name}`);
  await choose(page, 'Matéria', name);
  await choose(page, 'Fonte da Biblioteca', `Material ${name}`);
  await page.getByRole('button', { name: 'Atividades iniciais (0)', exact: true }).click();
  await page.getByRole('button', { name: 'Adicionar atividade', exact: true }).click();
  await page.getByLabel('Atividade', { exact: true }).fill('Grandezas e unidades');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page).toHaveURL(/estudos\/curriculos\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;
  await page.getByRole('link', { name: 'Organizar blocos', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Planejar Grandezas e unidades', exact: true }).check();
  await page.getByLabel('Data do bloco', { exact: true }).fill(nextWeekday());
  await page.getByLabel('Início (opcional)', { exact: true }).fill('10:10');
  await page.getByLabel('Duração planejada (minutos)', { exact: true }).fill('30');
  await page.getByRole('button', { name: 'Adicionar bloco à prévia', exact: true }).click();
  await page.getByRole('button', { name: 'Conferir antes de aplicar', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Prévia confirmada' })).toBeVisible();
  await page.getByRole('button', { name: 'Aplicar mudanças conferidas', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/curriculos/${id}$`));
  await page.getByRole('link', { name: 'Registrar realização', exact: true }).click();
  await page
    .getByRole('checkbox', { name: '1. Grandezas e unidades · Sem relato', exact: true })
    .check();
  await choose(page, 'Realização', 'Parcial');
  await page
    .getByLabel('Parte realizada', { exact: true })
    .fill('Conceitos e exemplos de unidades.');
  await page.getByLabel('Parte pendente', { exact: true }).fill('Exercícios de conversão.');
  await page.getByRole('button', { name: 'Salvar relato', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/curriculos/${id}$`));
  await page.getByRole('link', { name: 'Revisar conteúdo', exact: true }).click();
  await page.getByRole('button', { name: 'Inserir atividade após esta', exact: true }).click();
  await page.getByLabel('Atividade', { exact: true }).fill('Conversão de unidades');
  await page.getByRole('button', { name: 'Conferir antes de aplicar', exact: true }).click();
  await page.getByRole('button', { name: 'Aplicar mudanças conferidas', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/curriculos/${id}$`));
  const activities = await read<StudyPage<CurriculumActivity>>(
    page,
    `/api/v1/study/activities?scope=pessoal&curriculumId=${id}`,
  );
  expect(activities.items.map((item) => item.title)).toEqual([
    'Grandezas e unidades',
    'Conversão de unidades',
  ]);
  expect(activities.items[0].status).toBe('partial');
  expect(activities.items[1].planned).toBe(false);
  expect(
    (
      await read<StudyPage<StudySession>>(
        page,
        `/api/v1/study/sessions?scope=pessoal&subjectId=${subjectId}`,
      )
    ).total,
  ).toBe(0);
  await page.goto(`/conhecimento/biblioteca/${sourceId}`);
  await page.getByRole('button', { name: 'Usada em Estudos (1)', exact: true }).click();
  await expect(page.getByRole('link', { name: `Fundamentos ${name}`, exact: true })).toBeVisible();
});

test('sessão relatada, nota zero e FSRS permanecem evidências distintas', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const name = `Matéria ${suffix()}`,
    subjectId = await subject(page, name);
  await page.goto('/estudos/sessoes/registrar');
  await choose(page, 'Matéria', name);
  await page.getByLabel('Tópico de estudo', { exact: true }).fill(`Prática ${name}`);
  await page.getByLabel('Tempo realizado', { exact: true }).fill('30');
  await page.getByRole('button', { name: 'Registrar sessão', exact: true }).click();
  await expect(page).toHaveURL(/estudos\/sessoes\/[0-9a-f-]{36}$/);
  const sessionId = page.url().split('/').at(-1)!;
  const session = await read<StudySession>(
    page,
    `/api/v1/study/sessions/${sessionId}?scope=pessoal`,
  );
  expect(session.measuredSeconds).toBe(0);
  expect(session.confirmedSeconds).toBe(1800);
  await page.goto('/estudos/avaliacoes/nova');
  await choose(page, 'Matéria', name);
  await page.getByLabel('Título da avaliação', { exact: true }).fill(`Avaliação ${name}`);
  await page
    .getByLabel('Resultado observado', { exact: true })
    .fill('Ainda preciso rever as conversões.');
  await page.getByRole('button', { name: 'Nota, evidências e revisão', exact: true }).click();
  await page.getByLabel('Nota', { exact: true }).fill('0');
  await page.getByLabel('Nota máxima', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('0 / 10', { exact: true })).toBeVisible();
  await page.goto(`/estudos/revisoes/nova?subjectId=${subjectId}&sessionId=${sessionId}`);
  await page.getByLabel('Título da revisão', { exact: true }).fill(`Cartão ${name}`);
  await choose(page, 'Agendamento da revisão', 'Repetição espaçada · FSRS');
  await page
    .getByLabel('Pergunta ou conteúdo a recuperar', { exact: true })
    .fill('Qual a relação entre metro e centímetro?');
  await page
    .getByLabel('Resposta de referência', { exact: true })
    .fill('Um metro corresponde a cem centímetros.');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page).toHaveURL(/estudos\/revisoes\/[0-9a-f-]{36}$/);
  const reviewId = page.url().split('/').at(-1)!;
  await expect(
    page.getByText('Um metro corresponde a cem centímetros.', { exact: true }),
  ).not.toBeVisible();
  await page.getByLabel('Sua resposta', { exact: true }).fill('Cem centímetros por metro.');
  await page.getByRole('button', { name: 'Conferir resposta', exact: true }).click();
  await choose(page, 'Como foi recuperar?', 'Bom');
  await page.getByRole('button', { name: 'Registrar revisão', exact: true }).click();
  await expect
    .poll(
      async () =>
        (await read<StudyReview>(page, `/api/v1/study/reviews/${reviewId}?scope=pessoal`))
          .repetitions,
    )
    .toBe(1);
  const review = await read<StudyReview>(page, `/api/v1/study/reviews/${reviewId}?scope=pessoal`);
  expect(review.fsrs?.algorithm).toBe('FSRS-7');
  expect(review.sessionId).toBe(sessionId);
});

test('sessão única acompanha a navegação e recupera recarga sem concluir tarefa', async ({
  page,
}) => {
  test.setTimeout(120000);
  // Regression: a stale session version once produced an unbounded 409 retry loop.
  let conflicts = 0;
  page.on('response', (response) => {
    if (response.url().endsWith('/api/commands') && response.status() === 409) conflicts += 1;
  });
  await boot(page);
  const name = `Foco ${suffix()}`,
    subjectId = await subject(page, name);
  await page.goto('/estudos/sessoes/iniciar');
  await choose(page, 'Matéria', name);
  await page.getByLabel('Tópico de estudo', { exact: true }).fill(`Sessão ${name}`);
  await page.getByRole('button', { name: 'Iniciar sessão', exact: true }).click();
  await expect(page).toHaveURL(/estudos\/sessoes\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;
  await expect(
    page.getByRole('complementary', { name: 'Sessão de estudo em andamento' }),
  ).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Início', exact: true })
    .click();
  await expect(
    page.getByRole('complementary', { name: 'Sessão de estudo em andamento' }),
  ).toBeVisible();
  await page.reload();
  // L1 (A10): reabrir não força recuperação; a aba oculta é uso normal e o intervalo é fechado
  // pelo relógio do servidor no próximo pulso. A sessão permanece ativa, sem "Conferir intervalo".
  await expect(
    page.getByRole('complementary', { name: 'Sessão de estudo em andamento' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Conferir intervalo', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'Abrir sessão', exact: true }).click();
  await expect(page).toHaveURL(/estudos\/sessoes\/[0-9a-f-]{36}$/);
  await expect
    .poll(
      async () =>
        (await read<StudySession>(page, `/api/v1/study/sessions/${id}?scope=pessoal`))
          .measuredSeconds,
      { timeout: 20000 },
    )
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pausar sessão', exact: true }).click();
  await page.getByRole('button', { name: 'Encerrar sessão', exact: true }).click();
  await expect(
    page.getByRole('complementary', { name: 'Sessão de estudo em andamento' }),
  ).not.toBeVisible();
  const sessions = await read<StudyPage<StudySession>>(
    page,
    `/api/v1/study/sessions?scope=pessoal&subjectId=${subjectId}`,
  );
  expect(sessions.items).toHaveLength(1);
  expect(sessions.items[0].status).toBe('completed');
  expect(sessions.items[0].confirmedSeconds).toBe(0);
  expect(conflicts).toBe(0);
});

test('Estudos preserva o âmbito pessoal e a ergonomia dos formulários em janelas PC', async ({
  page,
}) => {
  await boot(page);
  await page.goto('/estudos/avaliacoes/nova');
  const directory = resolve('../.local/v1-implementation/visual-knowledge-studies');
  await mkdir(directory, { recursive: true });
  for (const width of [1440, 960, 720]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(
      page.getByRole('heading', { name: 'Registrar avaliação realizada', exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: resolve(directory, `estudos-avaliacao-${width}.png`),
      fullPage: true,
    });
  }
  await choose(page, 'Contexto', 'Profissional');
  await page.goto('/estudos');
  await expect(
    page.getByText('Este ambiente pertence ao contexto pessoal', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Iniciar sessão', exact: true })).not.toBeVisible();
});
