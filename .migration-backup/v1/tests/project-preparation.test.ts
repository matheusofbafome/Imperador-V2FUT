import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import type { AddressInfo } from 'node:net';
import test, { after, before } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type {
  ProjectPreparationDraft,
  ProjectPreparationPreview,
  PreparedTask,
  Scope,
} from '@imperador/contracts';
import { DomainError, parseProjectPreparationDraft, emptyTaskDetails } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';
import { createApp } from '../apps/api/src/app';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const scope = 'pessoal' as const;
const successfulCalls: SuccessfulHttpCall[] = [];
const command = (type: string, fields: Record<string, unknown> = {}) => ({
  type,
  scope,
  ...fields,
});
const draft = (name = 'Preparação sintética'): ProjectPreparationDraft => ({
  project: { name, outcome: 'Entregar um resultado verificável' },
  stages: [],
  milestones: [],
  template: null,
  tasks: [],
  followups: [],
  relations: [],
  references: [],
  subjects: [],
  studyPrograms: [],
});
function task(clientRef: string, patch: Partial<PreparedTask> = {}): PreparedTask {
  const { waitingReason: _waiting, archivedAt: _archive, ...planning } = emptyTaskDetails();
  return {
    clientRef,
    title: `Tarefa ${clientRef}`,
    stageRef: null,
    dueDate: '2030-02-04',
    priority: 'none',
    estimateMinutes: null,
    parentRef: null,
    dependencies: [],
    checklist: [],
    planning,
    subjectRef: null,
    ...patch,
  };
}
const review = (p: ProjectPreparationPreview) => ({
  revision: p.revision,
  draftHash: p.draftHash,
  reviewDay: p.reviewDay,
  acknowledgedWarningIds: p.warnings.map((w) => w.id),
});
async function fixture() {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-preparation-'));
  let time = '2026-12-03T10:00:00Z';
  let store = await createStore({ dataDir: directory, clock: () => new Date(time) });
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  await store.registerDotCredential(token);
  let server = createApp({ store }),
    url = '';
  const listen = async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const stop = async () => {
    if (server.listening)
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
  };
  await listen();
  return {
    get store() {
      return store;
    },
    setTime(value: string) {
      time = value;
    },
    async call(
      path: string,
      body?: unknown,
      options: { method?: string; operationId?: string; auth?: boolean } = {},
    ) {
      const method = options.method ?? 'POST';
      const response = await fetch(`${url}${path}`, {
        method,
        headers: {
          ...(options.auth === false ? {} : { Authorization: `Bearer ${token}` }),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(method === 'GET' ? {} : { 'Idempotency-Key': options.operationId ?? randomUUID() }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (response.ok) successfulCalls.push({ method, path: new URL(path, url).pathname });
      return { status: response.status, body: (await response.json()) as any };
    },
    async execute(c: unknown, operationId: string = randomUUID()) {
      return this.call('/api/commands', { operationId, command: c });
    },
    async preview(value: ProjectPreparationDraft, which: Scope = 'pessoal') {
      return this.call(`/api/v1/projects/preview?scope=${which}`, { draft: value });
    },
    async prepare(
      value: ProjectPreparationDraft,
      p: ProjectPreparationPreview,
      operationId: string = randomUUID(),
    ) {
      return this.call(
        '/api/v1/projects/create/prepared?scope=pessoal',
        { draft: value, review: review(p) },
        { operationId },
      );
    },
    async snapshot() {
      return store.getState(store.owner.id, 'pessoal');
    },
    async database(change: (db: PGlite) => Promise<void>) {
      await stop();
      await store.close();
      try {
        const db = await PGlite.create(join(directory, 'postgres'), { relaxedDurability: false });
        try {
          await change(db);
        } finally {
          await db.close();
        }
      } finally {
        store = await createStore({ dataDir: directory, clock: () => new Date(time) });
        server = createApp({ store });
        await listen();
      }
    },
    async close() {
      await stop();
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      assert.ok(basename(directory).startsWith('imperador-preparation-'));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
let f: Awaited<ReturnType<typeof fixture>>;
before(async () => {
  f = await fixture();
});
after(async () => {
  await f?.close();
});
test('preparação tem whitelist fechada, prazos reais, refs exclusivas e limite agregado', () => {
  const good = draft();
  good.tasks = [task('first')];
  const bad: unknown[] = [
    { ...good, source: 'dot' },
    { ...good, project: { ...good.project, status: 'completed' } },
    { ...good, tasks: [task('first', { dueDate: '' })] },
    { ...good, tasks: [task('first', { dueDate: '2027-02-29' })] },
    { ...good, tasks: [{ ...task('first'), status: 'completed' }] },
    { ...good, stages: [{ clientRef: 'constructor', name: 'Inválida' }] },
    { ...good, stages: [{ clientRef: 'first', name: 'Duplicada' }] },
    { ...good, tasks: [task('first', { stageRef: 'missing' })] },
    {
      ...good,
      references: [
        {
          clientRef: 'ref',
          kind: 'new',
          input: {
            title: 'Fonte',
            kind: 'text',
            locator: 'Livro',
            excerpt: '',
            provenance: '',
            atenaAllowed: false,
          },
          targets: [{ type: 'task', clientRef: 'missing' }],
        },
      ],
    },
  ];
  for (const value of bad)
    assert.throws(
      () => parseProjectPreparationDraft(value, scope),
      (e) => e instanceof DomainError && e.code === 'VALIDATION_ERROR',
    );
  const big = draft();
  big.references = Array.from({ length: 25 }, (_, i) => ({
    clientRef: `ref_${i}`,
    kind: 'new' as const,
    input: {
      title: 'Fonte',
      kind: 'text' as const,
      locator: 'Livro',
      excerpt: 'a'.repeat(12000),
      provenance: '',
      atenaAllowed: false,
    },
    targets: [{ type: 'project' as const, clientRef: null }],
  }));
  assert.throws(() => parseProjectPreparationDraft(big, scope), /240.000 bytes/);
  const parsed = parseProjectPreparationDraft(good, scope);
  assert.deepEqual(parsed, good);
  assert.throws(
    () =>
      parseProjectPreparationDraft(
        {
          ...good,
          subjects: [
            { clientRef: 'subject', kind: 'new', input: { name: 'Matéria', objective: '' } },
          ],
        },
        'profissional',
      ),
    /pessoal/,
  );
});
test('prévia é read-only, sem recibos, revisões, entidades ou execução; autenticação é obrigatória', async () => {
  const value = draft('Prévia sem gravação');
  value.stages = [{ clientRef: 'stage', name: 'Preparar' }];
  value.tasks = [task('first', { stageRef: 'stage' })];
  for (let n = 0; n < 2; n++) {
    const before = await f.snapshot(),
      response = await f.preview(value);
    assert.equal(response.status, 200);
    assert.equal(response.body.counts.projects, 1);
    assert.equal(response.body.counts.tasks, 1);
    assert.equal(response.body.firstAction.clientRef, 'first');
    assert.deepEqual(await f.snapshot(), before);
  }
  const denied = await f.call(
    '/api/v1/projects/preview?scope=pessoal',
    { draft: value },
    { auth: false },
  );
  assert.equal(denied.status, 401);
  const oversize = await f.call('/api/v1/projects/preview?scope=pessoal', {
    draft: { ...value, untrusted: 'a'.repeat(524289) },
  });
  assert.equal(oversize.status, 413);
});
test('Dot cria estrutura, tarefas, fontes e estudos em um único recibo real, preservando registros existentes e replay', async () => {
  const created = await f.execute(
    command('project.create', { name: 'Origem sintética', outcome: 'Estrutura de referência' }),
  );
  assert.equal(created.status, 201);
  const sourceId = created.body.receipt.entityId;
  const stage = (
    await f.execute(command('stage.create', { projectId: sourceId, name: 'Fase reaproveitável' }))
  ).body.receipt.entityId;
  const milestone = (
    await f.execute(
      command('milestone.create', {
        projectId: sourceId,
        title: 'Critério reaproveitável',
        criteria: 'Verificar o resultado',
        dueDate: '2027-01-01',
      }),
    )
  ).body.receipt.entityId;
  const subject = (
    await f.execute(
      command('subject.create', {
        name: 'Matemática compartilhada',
        objective: 'Objetivo global preservado',
      }),
    )
  ).body.receipt.entityId;
  await f.execute(
    command('subject.project.link', {
      subjectId: subject,
      expectedVersion: 1,
      projectId: sourceId,
    }),
  );
  const reference = (
    await f.execute(
      command('reference.create', {
        title: 'Fonte compartilhada',
        kind: 'text',
        locator: 'Livro de referência',
        excerpt: '',
        provenance: 'Edição fictícia',
        atenaAllowed: false,
      }),
    )
  ).body.receipt.entityId;
  let state = await f.snapshot();
  const value = draft('Projeto integrado com estudos');
  value.project.details = {
    criteria: 'Resultado revisado',
    description: 'Dados sintéticos',
    lifecycle: 'active',
    targetPrecision: 'year',
    targetValue: '2030',
  };
  value.stages = [{ clientRef: 'stage_new', name: 'Organizar' }];
  value.milestones = [
    {
      clientRef: 'milestone_new',
      title: 'Primeira entrega',
      criteria: 'Evidência a registrar depois',
      dueDate: '2030-02-10',
    },
  ];
  value.template = {
    sourceProject: {
      id: sourceId,
      expectedVersion: state.projects.find((p) => p.id === sourceId)!.version,
    },
    stages: [{ clientRef: 'stage_copy', sourceId: stage }],
    milestones: [{ clientRef: 'milestone_copy', sourceId: milestone }],
  };
  value.subjects = [
    {
      clientRef: 'shared_subject',
      kind: 'existing',
      existing: {
        id: subject,
        expectedVersion: state.subjects.find((s) => s.id === subject)!.version,
      },
    },
    {
      clientRef: 'new_subject',
      kind: 'new',
      input: { name: 'Física sintética', objective: 'Primeiros fundamentos' },
    },
  ];
  value.tasks = [
    task('parent', {
      dueDate: '2030-02-05',
      stageRef: 'stage_new',
      checklist: [
        { clientRef: 'check_child', text: 'Ler fundamentos', subtaskRef: 'child' },
        { clientRef: 'check_manual', text: 'Conferir referências', subtaskRef: null },
      ],
    }),
    task('child', {
      stageRef: 'stage_new',
      parentRef: 'parent',
      subjectRef: 'shared_subject',
      estimateMinutes: 20,
      planning: { ...task('x').planning, plannedDate: '2030-02-04', plannedTime: '09:00' },
    }),
    task('next', { dueDate: '2030-02-06', dependencies: [{ clientRef: 'child' }] }),
  ];
  value.followups = [
    {
      clientRef: 'follow',
      title: 'Aguardar resposta externa',
      intervalDays: 5,
      nextCheckDate: '2030-02-04',
      externalDueDate: '2030-03-01',
    },
  ];
  value.relations = [
    {
      clientRef: 'related',
      project: {
        id: sourceId,
        expectedVersion: state.projects.find((p) => p.id === sourceId)!.version,
      },
      direction: 'outgoing',
      type: 'related_to',
    },
  ];
  value.studyPrograms = [
    {
      clientRef: 'practice',
      title: 'Praticar fundamentos',
      subjectRef: 'shared_subject',
      stageRef: 'stage_copy',
      goal: 'Resolver exercícios',
      startDate: '2030-02-04',
      endDate: '2030-02-28',
      weekdays: [1, 3, 5],
      minutes: 25,
      time: '10:00',
    },
  ];
  value.references = [
    {
      clientRef: 'new_reference',
      kind: 'new',
      input: {
        title: 'Material do projeto',
        kind: 'url',
        locator: 'https://example.com/material',
        excerpt: 'Trecho sintético',
        provenance: 'Fonte indicada pelo usuário',
        atenaAllowed: false,
      },
      targets: [
        { type: 'project', clientRef: null },
        { type: 'task', clientRef: 'child' },
        { type: 'milestone', clientRef: 'milestone_new' },
        { type: 'subject', clientRef: 'shared_subject' },
        { type: 'program', clientRef: 'practice' },
      ],
    },
    {
      clientRef: 'existing_reference',
      kind: 'existing',
      existing: { id: reference, expectedVersion: 1 },
      targets: [{ type: 'project', clientRef: null }],
    },
  ];
  const preview = await f.preview(value);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body.conflicts, []);
  assert.equal(preview.body.counts.tasks, 5);
  const beforeRevision = state.revision,
    operationId = randomUUID();
  const committed = await f.prepare(value, preview.body, operationId);
  assert.equal(committed.status, 201, JSON.stringify(committed.body));
  const ids = committed.body.receipt.preparation;
  assert.equal(committed.body.event.type, 'project.prepared');
  assert.equal(committed.body.receipt.source, 'dot');
  assert.equal(committed.body.receipt.actorId, 'agent:dot');
  assert.equal(committed.body.receipt.revision, beforeRevision + 1);
  assert.equal(ids.subjects.shared_subject, subject);
  assert.equal(ids.references.existing_reference, reference);
  assert.equal(ids.firstTaskId, ids.tasks.child);
  state = await f.snapshot();
  assert.equal(state.tasks.filter((t) => t.projectId === ids.projectId).length, 5);
  assert.ok(
    state.tasks
      .filter((t) => t.projectId === ids.projectId)
      .every((t) => t.status === 'open' && t.dueDate),
  );
  assert.equal(state.activities.length, 0);
  assert.equal(state.completions.length, 0);
  assert.equal(
    state.subjects.find((s) => s.id === subject)!.objective,
    'Objetivo global preservado',
  );
  assert.equal(state.subjectProjects.filter((s) => s.subjectId === subject).length, 2);
  assert.equal(state.milestones.find((m) => m.id === ids.milestones.milestone_copy)!.dueDate, null);
  assert.equal(
    state.milestones.find((m) => m.id === ids.milestones.milestone_copy)!.status,
    'pending',
  );
  assert.equal(state.milestones.find((m) => m.id === ids.milestones.milestone_copy)!.evidence, '');
  assert.equal(state.checklist.filter((c) => c.taskId === ids.tasks.parent).length, 2);
  assert.equal(state.tasks.find((t) => t.id === ids.tasks.child)!.parentTaskId, ids.tasks.parent);
  assert.deepEqual(state.tasks.find((t) => t.id === ids.tasks.next)!.dependencyIds, [
    ids.tasks.child,
  ]);
  assert.equal(
    state.references.find((r) => r.id === ids.references.new_reference)!.atenaAllowed,
    false,
  );
  const replay = await f.prepare(value, preview.body, operationId);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body.receipt.preparation, ids);
  assert.equal(replay.body.receipt.replayed, true);
  const rawReplay = await f.execute(
    command('project.prepare', { draft: value, review: review(preview.body) }),
    operationId,
  );
  assert.equal(rawReplay.status, 200);
  assert.deepEqual(rawReplay.body.receipt.preparation, ids);
  await f.database(async (db) => {
    const counts = (
      await db.query<{ receipts: number; events: number; audits: number }>(
        `SELECT (SELECT count(*)::int FROM command_receipts WHERE operation_id=$1) AS receipts,(SELECT count(*)::int FROM domain_events WHERE operation_id=$1) AS events,(SELECT count(*)::int FROM mutation_audit WHERE operation_id=$1) AS audits`,
        [operationId],
      )
    ).rows[0];
    assert.deepEqual(counts, { receipts: 1, events: 1, audits: 1 });
    const audit = (
      await db.query<{ after_state: any }>(
        'SELECT after_state FROM mutation_audit WHERE operation_id=$1',
        [operationId],
      )
    ).rows[0].after_state;
    assert.deepEqual(audit.ids, ids);
    assert.equal(audit.tasks.length, 5);
  });
  const recovered = await f.call(`/api/v1/receipts/${operationId}?scope=pessoal`, undefined, {
    method: 'GET',
  });
  assert.equal(recovered.status, 200);
  assert.deepEqual(recovered.body.receipt.preparation, ids);
  const changed = structuredClone(value);
  changed.project.name = 'Outro pedido';
  assert.equal((await f.prepare(changed, preview.body, operationId)).status, 409);
});
test('confirmação rejeita revisão, conteúdo e dia civil obsoletos sem gravação parcial', async () => {
  const value = draft('Controle de versão da preparação');
  let p = (await f.preview(value)).body;
  const before = await f.snapshot();
  const changed = { ...value, project: { ...value.project, name: 'Nome alterado' } };
  assert.equal((await f.prepare(changed, p)).status, 409);
  assert.deepEqual(await f.snapshot(), before);
  await f.execute(
    command('project.create', { name: 'Mudança concorrente', outcome: 'Outro registro' }),
  );
  const afterWrite = await f.snapshot();
  assert.equal((await f.prepare(value, p)).status, 409);
  assert.deepEqual(await f.snapshot(), afterWrite);
  p = (await f.preview(value)).body;
  f.setTime('2026-12-04T10:00:00Z');
  assert.equal((await f.prepare(value, p)).status, 409);
  f.setTime('2026-12-03T10:00:00Z');
  assert.deepEqual(await f.snapshot(), afterWrite);
});
test('concorrência aceita apenas um commit da mesma prévia; repetição da mesma operação retorna o mapa idêntico', async () => {
  const value = draft('Concorrência de preparação');
  let p = (await f.preview(value)).body;
  const results = await Promise.all([f.prepare(value, p), f.prepare(value, p)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const next = draft('Replay concorrente');
  p = (await f.preview(next)).body;
  const operationId = randomUUID();
  const twins = await Promise.all([
    f.prepare(next, p, operationId),
    f.prepare(next, p, operationId),
  ]);
  assert.deepEqual(twins.map((r) => r.status).sort(), [200, 201]);
  assert.deepEqual(twins[0].body.receipt.preparation, twins[1].body.receipt.preparation);
});
test('prévia detecta ciclos de projetos e tarefas, colisões e descanso; confirmação não contorna conflitos', async () => {
  const a = (
    await f.execute(command('project.create', { name: 'Dependência A', outcome: 'Entregar A' }))
  ).body.receipt.entityId;
  const b = (
    await f.execute(command('project.create', { name: 'Dependência B', outcome: 'Entregar B' }))
  ).body.receipt.entityId;
  await f.execute(
    command('project.relation.create', {
      projectId: a,
      expectedVersion: 1,
      toProjectId: b,
      relationType: 'depends_on',
    }),
  );
  const state = await f.snapshot();
  const cycle = draft('Ciclo proibido');
  cycle.relations = [
    {
      clientRef: 'out',
      project: { id: a, expectedVersion: state.projects.find((p) => p.id === a)!.version },
      direction: 'outgoing',
      type: 'depends_on',
    },
    {
      clientRef: 'in',
      project: { id: b, expectedVersion: state.projects.find((p) => p.id === b)!.version },
      direction: 'incoming',
      type: 'depends_on',
    },
  ];
  let p = (await f.preview(cycle)).body;
  assert.ok(p.conflicts.some((c: any) => c.code === 'PROJECT_RELATION'));
  assert.equal((await f.prepare(cycle, p)).status, 409);
  const graph = draft('Ciclo misto da tarefa');
  graph.tasks = [
    task('parent'),
    task('child', { parentRef: 'parent', dependencies: [{ clientRef: 'parent' }] }),
  ];
  p = (await f.preview(graph)).body;
  assert.ok(p.conflicts.some((c: any) => c.code === 'TASK_GRAPH'));
  assert.equal((await f.prepare(graph, p)).status, 409);
  const schedule = draft('Horários em conflito');
  schedule.tasks = [
    task('one', {
      estimateMinutes: 60,
      planning: { ...task('x').planning, plannedDate: '2031-02-03', plannedTime: '11:00' },
    }),
    task('two', {
      estimateMinutes: 30,
      planning: { ...task('x').planning, plannedDate: '2031-02-03', plannedTime: '11:30' },
    }),
  ];
  p = (await f.preview(schedule)).body;
  assert.ok(p.conflicts.some((c: any) => c.code === 'TASK_SCHEDULE'));
  assert.equal((await f.prepare(schedule, p)).status, 409);
  // Descanso deixou de ser sábado/domingo fixos: sem política salva, o sábado não gera conflito.
  // A rejeição por descanso (com política) e a exceção manual são cobertas em task-depth.test.ts.
  const rest = draft('Descanso preservado');
  rest.tasks = [
    task('rest', {
      dueDate: '2030-02-09',
      planning: { ...task('x').planning, plannedDate: '2030-02-09' },
    }),
  ];
  p = (await f.preview(rest)).body;
  assert.ok(!p.conflicts.some((c: any) => c.message.includes('descanso')));
});
test('metas, checagens e programas exigem decisão explícita sem inventar exceções recorrentes', async () => {
  const value = draft('Meta e avisos');
  value.project.details = {
    criteria: 'Entrega',
    description: '',
    lifecycle: 'active',
    targetPrecision: 'day',
    targetValue: '2026-12-10',
  };
  value.tasks = [task('late', { dueDate: '2026-12-11' })];
  value.followups = [
    {
      clientRef: 'check',
      title: 'Retorno externo',
      intervalDays: 3,
      nextCheckDate: '2026-12-05',
      externalDueDate: '2026-12-06',
    },
  ];
  let p = (await f.preview(value)).body;
  assert.ok(p.warnings.some((w: any) => w.code === 'OUTSIDE_TARGET'));
  // Sem política salva, nenhum dia é descanso: o sábado não ajusta a checagem.
  assert.ok(!p.warnings.some((w: any) => w.code === 'CHECK_DATE_ADJUSTED'));
  assert.equal(p.occurrences[0].dueDate, '2026-12-05');
  assert.equal(
    (
      await f.call('/api/v1/projects/create/prepared?scope=pessoal', {
        draft: value,
        review: { ...review(p), acknowledgedWarningIds: [] },
      })
    ).status,
    400,
  );
  const created = await f.prepare(value, p);
  assert.equal(created.status, 201);
  const state = await f.snapshot();
  assert.equal(
    state.tasks.find((t) => t.id === created.body.receipt.preparation.followupTasks.check)!.dueDate,
    '2026-12-05',
  );
  assert.equal(
    state.followups.find((x) => x.id === created.body.receipt.preparation.followups.check)!
      .externalDueDate,
    '2026-12-06',
  );
  const program = draft('Programa fora da meta');
  program.project.details = {
    criteria: 'Entrega',
    description: '',
    lifecycle: 'active',
    targetPrecision: 'day',
    targetValue: '2028-01-01',
  };
  program.subjects = [
    {
      clientRef: 'subject',
      kind: 'new',
      input: { name: 'Programa sintético da meta', objective: '' },
    },
  ];
  program.studyPrograms = [
    {
      clientRef: 'program',
      title: 'Prática futura',
      subjectRef: 'subject',
      stageRef: null,
      goal: 'Praticar',
      startDate: '2032-01-05',
      endDate: null,
      weekdays: [1, 2, 3, 4, 5],
      minutes: 25,
      time: null,
    },
  ];
  p = (await f.preview(program)).body;
  assert.ok(p.conflicts.some((c: any) => c.code === 'PROGRAM_FIRST_AFTER_TARGET'));
  assert.equal((await f.prepare(program, p)).status, 409);
});
test('isolamento recusa vínculos profissionais, de outro dono e versões de recursos antigas', async () => {
  const professional = (
    await f.execute({
      type: 'project.create',
      scope: 'profissional',
      name: 'Âmbito separado',
      outcome: 'Não deve aparecer no pessoal',
    })
  ).body.receipt.entityId;
  const value = draft('Isolamento');
  value.relations = [
    {
      clientRef: 'wrong',
      project: { id: professional, expectedVersion: 1 },
      direction: 'outgoing',
      type: 'related_to',
    },
  ];
  assert.equal((await f.preview(value)).status, 404);
  const otherOwner = randomUUID(),
    otherProject = randomUUID();
  await f.database(async (db) => {
    await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [
      otherOwner,
      'Outro dono sintético',
    ]);
    await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal')", [
      otherOwner,
    ]);
    await db.query(
      "INSERT INTO projects(id,owner_id,scope,name,outcome,created_at,updated_at,position) VALUES($1,$2,'pessoal','Projeto isolado','Resultado',now(),now(),0)",
      [otherProject, otherOwner],
    );
  });
  value.relations[0].project = { id: otherProject, expectedVersion: 1 };
  assert.equal((await f.preview(value)).status, 404);
  const ref = (
    await f.execute(
      command('reference.create', {
        title: 'Versão da fonte',
        kind: 'text',
        locator: 'Origem',
        excerpt: '',
        provenance: '',
        atenaAllowed: false,
      }),
    )
  ).body.receipt.entityId;
  await f.execute(
    command('reference.update', {
      referenceId: ref,
      expectedVersion: 1,
      title: 'Versão atual',
      kind: 'text',
      locator: 'Origem',
      excerpt: '',
      provenance: '',
      atenaAllowed: false,
    }),
  );
  value.relations = [];
  value.references = [
    {
      clientRef: 'ref',
      kind: 'existing',
      existing: { id: ref, expectedVersion: 1 },
      targets: [{ type: 'project', clientRef: null }],
    },
  ];
  assert.equal((await f.preview(value)).status, 409);
});
test('falha real no meio da transação reverte projeto, matéria, tarefas, vínculos e revisão; mesmo pedido pode recuperar', async () => {
  const value = draft('Rollback integral');
  value.stages = [{ clientRef: 'stage', name: 'Etapa' }];
  value.tasks = [task('work', { stageRef: 'stage', dueDate: '2034-01-02' })];
  value.subjects = [
    {
      clientRef: 'subject',
      kind: 'new',
      input: { name: 'Matéria do rollback', objective: 'Não pode sobrar' },
    },
  ];
  value.references = [
    {
      clientRef: 'reference',
      kind: 'new',
      input: {
        title: 'Fonte para falhar',
        kind: 'text',
        locator: 'Origem',
        excerpt: '',
        provenance: '',
        atenaAllowed: false,
      },
      targets: [{ type: 'project', clientRef: null }],
    },
  ];
  const preview = (await f.preview(value)).body,
    operationId = randomUUID(),
    before = await f.snapshot();
  await f.database(async (db) => {
    await db.exec(
      "CREATE FUNCTION preparation_fail_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic preparation failure'; END $$; CREATE TRIGGER preparation_fail BEFORE INSERT ON knowledge_reference_links FOR EACH ROW EXECUTE FUNCTION preparation_fail_test();",
    );
  });
  const failure = await f.prepare(value, preview, operationId);
  assert.equal(failure.status, 503);
  assert.deepEqual(await f.snapshot(), before);
  assert.equal(
    (await f.call(`/api/v1/receipts/${operationId}?scope=pessoal`, undefined, { method: 'GET' }))
      .status,
    404,
  );
  await f.database(async (db) => {
    assert.equal(
      (await db.query('SELECT 1 FROM command_receipts WHERE operation_id=$1', [operationId])).rows
        .length,
      0,
    );
    assert.equal(
      (await db.query('SELECT 1 FROM mutation_audit WHERE operation_id=$1', [operationId])).rows
        .length,
      0,
    );
    await db.exec(
      'DROP TRIGGER preparation_fail ON knowledge_reference_links; DROP FUNCTION preparation_fail_test();',
    );
  });
  assert.equal((await f.prepare(value, preview, operationId)).status, 201);
  assert.equal((await f.prepare(value, preview, operationId)).status, 200);
});
test('onboarding aproveita projeto e primeira tarefa humanos da preparação sem simular progresso', async () => {
  const start = await f.store.actOnboarding(f.store.owner.id, {
    operationId: randomUUID(),
    scope,
    expectedRevision: 0,
    action: 'start',
  });
  const value = draft('Percurso integrado humano');
  value.tasks = [task('human', { dueDate: '2035-01-02' })];
  const p = await f.store.previewProjectPreparation(f.store.owner.id, scope, value),
    operationId = randomUUID();
  const saved = await f.store.execute(f.store.owner.id, {
    operationId,
    guideRunId: start.state.id,
    command: { type: 'project.prepare', scope, draft: value, review: review(p) },
  });
  const guide = await f.store.getOnboarding(f.store.owner.id, scope);
  assert.equal(guide.projectId, saved.receipt.entityId);
  assert.equal(guide.taskId, saved.receipt.preparation!.tasks.human);
  assert.equal(guide.progressOperationId, null);
  assert.notEqual(guide.status, 'completed');
  const dotDenied = await f.call('/api/v1/projects/create/prepared?scope=pessoal', {
    draft: value,
    review: review(p),
    guideRunId: start.state.id,
  });
  assert.equal(dotDenied.status, 403);
  const progress = await f.store.execute(f.store.owner.id, {
    operationId: randomUUID(),
    guideRunId: start.state.id,
    command: {
      type: 'task.progress',
      scope,
      taskId: guide.taskId,
      expectedVersion: 1,
      kind: 'progress',
      note: 'Primeiro avanço informado pelo usuário sintético',
    },
  });
  const updated = await f.store.getOnboarding(f.store.owner.id, scope);
  assert.equal(updated.progressOperationId, progress.receipt.operationId);
  assert.equal(
    (await f.snapshot()).tasks.find((t) => t.id === guide.taskId)!.status,
    'in_progress',
  );
  await f.execute(
    command('activity.delete', { activityId: progress.receipt.activityId!, expectedVersion: 1 }),
  );
  const afterCorrection = (await f.snapshot()).tasks.find((t) => t.id === guide.taskId)!;
  await f.execute(
    command('task.delete', {
      taskId: afterCorrection.id,
      expectedVersion: afterCorrection.version,
    }),
  );
  const history = await f.store.getOnboarding(f.store.owner.id, scope);
  assert.equal(history.projectId, saved.receipt.entityId);
  assert.equal(history.taskId, guide.taskId);
  assert.equal(history.progressOperationId, null);
});

test('conclusão revisada explicita programas e acompanhamentos sem tarefa aberta e conserva seus estados', async () => {
  const value = draft('Conclusão com continuidade suspensa');
  value.project.details = {
    criteria: 'Resultado avaliado manualmente',
    description: '',
    lifecycle: 'paused',
    targetPrecision: 'none',
    targetValue: null,
  };
  value.subjects = [
    {
      clientRef: 'subject',
      kind: 'new',
      input: { name: 'Matéria da revisão final', objective: 'Preservar o histórico' },
    },
  ];
  value.studyPrograms = [
    {
      clientRef: 'program',
      title: 'Programa contínuo',
      subjectRef: 'subject',
      stageRef: null,
      goal: 'Continuar prática',
      startDate: '2038-01-04',
      endDate: null,
      weekdays: [1, 3],
      minutes: 25,
      time: null,
    },
  ];
  value.followups = [
    {
      clientRef: 'follow',
      title: 'Acompanhar resposta',
      intervalDays: 7,
      nextCheckDate: '2038-01-04',
      externalDueDate: null,
    },
  ];
  const p = (await f.preview(value)).body;
  assert.equal(p.firstAction, null);
  assert.ok(p.occurrences.every((x: any) => x.dueDate === null));
  const creation = await f.prepare(value, p),
    ids = creation.body.receipt.preparation;
  assert.equal(creation.status, 201);
  assert.equal(ids.firstTaskId, null);
  const read = await f.store.getProjectReview(f.store.owner.id, scope, ids.projectId);
  assert.deepEqual(read.pending, { tasks: 0, milestones: 0, dependencies: 0 });
  assert.equal(read.continuing.studyPrograms[0].id, ids.studyPrograms.program);
  assert.equal(read.continuing.followups[0].id, ids.followups.follow);
  const completion = command('project.complete', {
    projectId: ids.projectId,
    expectedVersion: read.projectVersion,
    reviewRevision: read.revision,
    criteriaChecked: true,
    evidence: 'Resultado confirmado pelo operador sintético',
    acknowledgePending: false,
  });
  assert.equal((await f.execute(completion)).status, 409);
  const completed = await f.execute({ ...completion, acknowledgePending: true });
  assert.equal(completed.status, 201);
  const state = await f.snapshot();
  assert.equal(state.projects.find((x) => x.id === ids.projectId)!.lifecycle, 'completed');
  assert.equal(
    state.studyPrograms.find((x) => x.id === ids.studyPrograms.program)!.status,
    'active',
  );
  assert.equal(state.followups.find((x) => x.id === ids.followups.follow)!.status, 'active');
  assert.equal(state.tasks.filter((x) => x.projectId === ids.projectId).length, 0);
  await f.database(async (db) => {
    const audit = (
      await db.query<{ after_state: any }>(
        'SELECT after_state FROM mutation_audit WHERE operation_id=$1',
        [completed.body.receipt.operationId],
      )
    ).rows[0].after_state;
    assert.deepEqual(audit.continuing, read.continuing);
    await assert.rejects(
      db.query(
        "UPDATE command_receipts SET preparation=jsonb_set(preparation,'{projectId}','null'::jsonb) WHERE operation_id=$1",
        [creation.body.receipt.operationId],
      ),
      /preparation_receipt_shape/,
    );
  });
});

test('OpenAPI da preparação e recursos mantém referências resolvidas, contratos fechados e autoria de servidor', async () => {
  const schema = JSON.parse(
    await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'),
  );
  assert.equal(schema.info.version, '1.14.0');
  const definitions = schema.components.schemas;
  for (const name of [
    'ProjectPreparationDraft',
    'ProjectPreparationReview',
    'ProjectPreparationCommand',
    'PreparedTask',
    'PreparedStudyProgram',
    'PreparationExistingRef',
  ])
    assert.equal(definitions[name].additionalProperties, false, name);
  assert.ok(definitions.Receipt.properties.preparation);
  assert.ok(definitions.ProjectReview.required.includes('continuing'));
  assert.equal(definitions.ProjectPreparationCommand.properties.source, undefined);
  assert.equal(
    schema.paths['/api/v1/projects/preview'].post.parameters.some(
      (p: any) => p.name === 'Idempotency-Key',
    ),
    false,
  );
  for (const name of ['/api/v1/projects/preview', '/api/v1/projects/create/prepared'])
    assert.equal(schema.paths[name].post['x-implementation-status'], 'implemented-local');
  function walk(value: any): void {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (!value || typeof value !== 'object') return;
    if (typeof value.$ref === 'string') {
      assert.ok(value.$ref.startsWith('#/'));
      let found: any = schema;
      for (const part of value.$ref.slice(2).split('/')) found = found[part];
      assert.ok(found, value.$ref);
    }
    for (const entry of Object.values(value)) walk(entry);
  }
  walk(schema);
  assertHttpCoverage('preparation', successfulCalls, schema);
});

test('prévia conserva horários já materializados em projeto pausado e limita reservas futuras à meta', async () => {
  const create = (
    await f.execute(
      command('project.create', { name: 'Reserva materializada', outcome: 'Preservar horário' }),
    )
  ).body;
  const projectId = create.receipt.entityId;
  const taskId = (
    await f.execute(
      command('task.create', {
        projectId,
        title: 'Horário já reservado',
        dueDate: '2036-01-07',
        estimateMinutes: 60,
      }),
    )
  ).body.receipt.entityId;
  await f.execute(
    command('task.details', {
      taskId,
      expectedVersion: 1,
      ...task('x').planning,
      plannedDate: '2036-01-07',
      plannedTime: '10:00',
    }),
  );
  await f.execute(
    command('project.configure', {
      projectId,
      expectedVersion: 1,
      criteria: 'Entrega',
      description: '',
      lifecycle: 'paused',
      targetPrecision: 'none',
      targetValue: null,
    }),
  );
  const collision = draft('Reserva permanece');
  collision.tasks = [
    task('conflict', {
      dueDate: '2036-01-07',
      estimateMinutes: 20,
      planning: { ...task('x').planning, plannedDate: '2036-01-07', plannedTime: '10:15' },
    }),
  ];
  const blocked = (await f.preview(collision)).body;
  assert.ok(blocked.conflicts.some((x: any) => x.code === 'TASK_SCHEDULE'));
  assert.equal((await f.prepare(collision, blocked)).status, 409);
  const bounded = draft('Programa limitado por meta');
  bounded.project.details = {
    criteria: 'Entrega',
    description: '',
    lifecycle: 'active',
    targetPrecision: 'day',
    targetValue: '2037-01-10',
  };
  bounded.subjects = [
    {
      clientRef: 'subject',
      kind: 'new',
      input: { name: 'Matéria da reserva limitada', objective: '' },
    },
  ];
  bounded.studyPrograms = [
    {
      clientRef: 'program',
      title: 'Programa com limite',
      subjectRef: 'subject',
      stageRef: null,
      goal: 'Prática',
      startDate: '2037-01-05',
      endDate: '2038-01-31',
      weekdays: [1, 2, 3, 4, 5],
      minutes: 25,
      time: '11:00',
    },
  ];
  const bp = (await f.preview(bounded)).body;
  assert.deepEqual(bp.conflicts, []);
  assert.ok(bp.warnings.some((x: any) => x.code === 'PROGRAM_TARGET_BOUNDARY'));
  assert.equal((await f.prepare(bounded, bp)).status, 201);
  const later = draft('Depois da meta');
  later.tasks = [
    task('later', {
      dueDate: '2037-01-12',
      estimateMinutes: 25,
      planning: { ...task('x').planning, plannedDate: '2037-01-12', plannedTime: '11:00' },
    }),
  ];
  assert.deepEqual((await f.preview(later)).body.conflicts, []);
  later.tasks = [];
  later.subjects = [
    { clientRef: 'subject', kind: 'new', input: { name: 'Nova reserva após meta', objective: '' } },
  ];
  later.studyPrograms = [
    { ...bounded.studyPrograms[0], startDate: '2037-01-12', endDate: '2037-01-30' },
  ];
  assert.deepEqual((await f.preview(later)).body.conflicts, []);
});

test('primeira ação respeita subtarefas, dependências e bloqueio do projeto antes de orientar o guia', async () => {
  const source = (
    await f.execute(
      command('project.create', { name: 'Pré-requisito do guia', outcome: 'Etapa externa' }),
    )
  ).body.receipt.entityId;
  const value = draft('Primeira ação elegível');
  value.tasks = [
    task('parent', { dueDate: '2027-01-01' }),
    task('child', { dueDate: '2027-01-02', parentRef: 'parent' }),
    task('dependent', { dueDate: '2027-01-01', dependencies: [{ clientRef: 'child' }] }),
  ];
  let preview = (await f.preview(value)).body;
  assert.equal(preview.firstAction.clientRef, 'child');
  value.relations = [
    {
      clientRef: 'dependency',
      project: { id: source, expectedVersion: 1 },
      direction: 'outgoing',
      type: 'depends_on',
    },
  ];
  preview = (await f.preview(value)).body;
  assert.equal(preview.firstAction, null);
  const result = await f.prepare(value, preview);
  assert.equal(result.status, 201);
  assert.equal(result.body.receipt.preparation.firstTaskId, null);
  assert.equal(Object.keys(result.body.receipt.preparation.tasks).length, 3);
});
