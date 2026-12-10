// Frente 1 — conclusão formal com decisões, restauração conferida, moldes com prévia,
// conflitos Rotina × Tarefas e Foco que conclui a tarefa. Somente bancos temporários e dados [Fictício].
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type {
  Command,
  FocusExecution,
  ProjectPreparationDraft,
  ProjectReview,
  ProjectTemplate,
  RoutineConflicts,
  RoutineOccurrence,
} from '@imperador/contracts';
import { DomainError, parseCommandRequest, routineTaskConflicts } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';
import { derivedOperationId } from '../apps/api/src/task-subcommand';
import { parseCompletionDecisions } from '../packages/domain/src/project-depth';
import {
  buildTemplateContent,
  projectTemplateDraft,
} from '../packages/domain/src/project-templates';
import type { TrustedActor } from '../apps/api/src/executor';

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
const atena: TrustedActor = { source: 'atena', actorId: 'agent:atena' };

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-f1-'));
  let now = Date.parse('2030-02-15T09:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => new Date(now) });
  t.after(async () => {
    await store.close();
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        basename(directory).startsWith('imperador-f1-'),
    );
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: unknown, operationId = randomUUID(), actor?: TrustedActor) =>
    store.execute(owner, { operationId, command }, actor);
  const state = () => store.getState(owner, 'pessoal');
  const review = (id: string) => store.getProjectReview(owner, 'pessoal', id);
  const project = async (name = '[Fictício] Reforma da cozinha', criteria = 'Cozinha entregue') =>
    (
      await run({
        type: 'project.create',
        scope: 'pessoal',
        name,
        outcome: '[Fictício] Cozinha funcional',
        details: {
          criteria,
          description: '',
          lifecycle: 'active',
          targetPrecision: 'none',
          targetValue: null,
        },
      })
    ).receipt.entityId;
  const task = async (projectId: string | null, title: string, dueDate = '2030-02-20') =>
    (await run({ type: 'task.create', scope: 'pessoal', projectId, title, dueDate })).receipt
      .entityId;
  const milestone = async (projectId: string, title: string, criteria = 'Vistoria aprovada') =>
    (
      await run({
        type: 'milestone.create',
        scope: 'pessoal',
        projectId,
        title,
        criteria,
        dueDate: '2030-03-01',
      })
    ).receipt.entityId;
  const advance = (minutes: number) => {
    now += minutes * 60_000;
  };
  return { store, owner, run, state, review, project, task, milestone, advance };
}

test('decisões: contrato fechado, uma por pendência e justificativa para manter aberta', () => {
  const id = randomUUID();
  assert.deepEqual(
    parseCompletionDecisions([
      { kind: 'task', id, action: 'move', targetProjectId: null, note: '' },
    ]),
    [{ kind: 'task', id, action: 'move', targetProjectId: null, note: '' }],
  );
  for (const bad of [
    [{ kind: 'task', id, action: 'keep', targetProjectId: null, note: 'x' }],
    [{ kind: 'task', id, action: 'achieve', targetProjectId: null, note: '' }],
    [{ kind: 'milestone', id, action: 'archive', targetProjectId: null, note: '' }],
    [{ kind: 'task', id, action: 'complete', targetProjectId: randomUUID(), note: '' }],
    [
      { kind: 'task', id, action: 'complete', targetProjectId: null, note: '' },
      { kind: 'task', id, action: 'archive', targetProjectId: null, note: '' },
    ],
    [{ kind: 'task', id, action: 'complete', note: '' }],
  ])
    assert.throws(() => parseCompletionDecisions(bad), code('VALIDATION_ERROR'));
  // Legacy requests keep their exact shape (and idempotency hash) without the optional field.
  const legacy = parseCommandRequest({
    operationId: randomUUID(),
    command: {
      type: 'project.complete',
      scope: 'pessoal',
      projectId: id,
      expectedVersion: 1,
      reviewRevision: 1,
      criteriaChecked: true,
      evidence: 'ok',
      acknowledgePending: true,
    },
  });
  assert.equal('decisions' in legacy.command, false);
  assert.match(derivedOperationId(id, 0), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(derivedOperationId(id, 1), derivedOperationId(id, 1));
  assert.notEqual(derivedOperationId(id, 0), derivedOperationId(id, 1));
});

test('conclusão formal: cada pendência decidida, efeitos auditados com a mesma origem e repetição idempotente', async (t) => {
  const { store, owner, run, state, review, project, task, milestone } = await fixture(t);
  const main = await project();
  const other = await project('[Fictício] Mudança', 'Mudança concluída');
  const finish = await task(main, '[Fictício] Instalar pia');
  const move = await task(main, '[Fictício] Comprar cadeiras');
  const shelve = await task(main, '[Fictício] Pintar teto');
  const keep = await task(main, '[Fictício] Trocar lâmpadas');
  const mark = await milestone(main, '[Fictício] Obra vistoriada');
  const current = await review(main);
  assert.equal(current.pending.tasks, 4);
  assert.equal(current.pending.milestones, 1);
  const base = {
    type: 'project.complete',
    scope: 'pessoal',
    projectId: main,
    expectedVersion: current.projectVersion,
    reviewRevision: current.revision,
    criteriaChecked: true,
    evidence: '[Fictício] Fotos da cozinha pronta',
    acknowledgePending: false,
  };
  const decisions = [
    { kind: 'task', id: finish, action: 'complete', targetProjectId: null, note: '' },
    { kind: 'task', id: move, action: 'move', targetProjectId: other, note: '' },
    { kind: 'task', id: shelve, action: 'archive', targetProjectId: null, note: '' },
    { kind: 'task', id: keep, action: 'keep', targetProjectId: null, note: 'Depende do eletricista' },
    { kind: 'milestone', id: mark, action: 'achieve', targetProjectId: null, note: '' },
  ];
  // Every pending item needs a decision.
  await assert.rejects(
    run({ ...base, decisions: decisions.slice(1) }, randomUUID(), atena),
    code('DEPENDENCY_CONFLICT'),
  );
  // Legacy path without acknowledgement still refuses (nothing was written by the failed attempt).
  await assert.rejects(run(base), code('DEPENDENCY_CONFLICT'));
  assert.equal((await state()).revision, current.revision);
  const operationId = randomUUID();
  const done = await run({ ...base, decisions }, operationId, atena);
  assert.equal(done.event.type, 'project.completed');
  assert.equal(done.receipt.source, 'atena');
  const after = await state();
  const byId = (id: string) => after.tasks.find((row) => row.id === id)!;
  assert.equal(byId(finish).status, 'completed');
  assert.equal(byId(move).projectId, other);
  assert.ok(byId(shelve).archivedAt);
  assert.equal(byId(keep).status, 'open');
  assert.equal(after.milestones.find((row) => row.id === mark)!.status, 'achieved');
  assert.equal(after.milestones.find((row) => row.id === mark)!.evidence, base.evidence);
  assert.equal(after.projects.find((row) => row.id === main)!.lifecycle, 'completed');
  // Four derived operations, each with its own receipt, same actor and source.
  for (let index = 0; index < 4; index++) {
    const sub = await store.getReceipt(owner, 'pessoal', derivedOperationId(operationId, index));
    assert.ok(sub, `sub-operação ${index}`);
    assert.equal(sub!.receipt.source, 'atena');
    assert.equal(sub!.receipt.actorId, 'agent:atena');
  }
  const types = (await store.getEvents(owner, 'pessoal', current.revision, 50)).items.map(
    (event) => event.type,
  );
  assert.deepEqual(types.sort(), [
    'milestone.updated',
    'project.completed',
    'task.archived',
    'task.completed',
    'task.moved',
  ]);
  const recorded = await review(main);
  assert.equal(recorded.completion!.decisions!.length, 5);
  const kept = recorded.completion!.decisions!.find((row) => row.id === keep)!;
  assert.equal(kept.action, 'keep');
  assert.equal(kept.note, 'Depende do eletricista');
  // Replay returns the original receipt; no effect runs twice.
  const revision = (await state()).revision;
  const replay = await run({ ...base, decisions }, operationId, atena);
  assert.equal(replay.receipt.replayed, true);
  assert.equal((await state()).revision, revision);
  await assert.rejects(
    run({ ...base, decisions: [] }, operationId, atena),
    code('IDEMPOTENCY_CONFLICT'),
  );
});

test('conclusão formal: falha de um efeito desfaz tudo; destino arquivado é recusado', async (t) => {
  const { run, state, review, project, task } = await fixture(t);
  const main = await project();
  const target = await project('[Fictício] Destino arquivado', 'Ok');
  const item = await task(main, '[Fictício] Medir bancada');
  const targetReview = await review(target);
  await run({
    type: 'project.archive',
    scope: 'pessoal',
    projectId: target,
    expectedVersion: targetReview.projectVersion,
    reviewRevision: targetReview.revision,
  });
  const current = await review(main);
  await assert.rejects(
    run({
      type: 'project.complete',
      scope: 'pessoal',
      projectId: main,
      expectedVersion: current.projectVersion,
      reviewRevision: current.revision,
      criteriaChecked: true,
      evidence: '[Fictício] Entrega',
      acknowledgePending: false,
      decisions: [{ kind: 'task', id: item, action: 'move', targetProjectId: target, note: '' }],
    }),
    code('INVALID_STATE'),
  );
  const after = await state();
  assert.equal(after.revision, current.revision, 'nenhuma revisão consumida');
  assert.equal(after.tasks.find((row) => row.id === item)!.projectId, main);
  assert.notEqual(after.projects.find((row) => row.id === main)!.lifecycle, 'completed');
});

test('arquivamento e restauração conferida contra a revisão revisada', async (t) => {
  const { run, review, project, task, state } = await fixture(t);
  const main = await project();
  await task(main, '[Fictício] Orçamento');
  let current = await review(main);
  await run({
    type: 'project.archive',
    scope: 'pessoal',
    projectId: main,
    expectedVersion: current.projectVersion,
    reviewRevision: current.revision,
  });
  current = await review(main);
  assert.ok(current.archivedAt);
  assert.ok((await state()).projects.find((row) => row.id === main)!.archivedAt);
  await task(null, '[Fictício] Outra coisa'); // muda a revisão depois da conferência
  await assert.rejects(
    run({
      type: 'project.restore',
      scope: 'pessoal',
      projectId: main,
      expectedVersion: current.projectVersion,
      reviewRevision: current.revision,
    }),
    code('VERSION_CONFLICT'),
  );
  current = await review(main);
  const restored = await run({
    type: 'project.restore',
    scope: 'pessoal',
    projectId: main,
    expectedVersion: current.projectVersion,
    reviewRevision: current.revision,
  });
  assert.equal(restored.event.type, 'project.restored');
  assert.equal((await review(main)).archivedAt, null);
});

test('moldes: retrato com deslocamentos, prévia obrigatória e criação via project.prepare', async (t) => {
  const { store, owner, run, state, project, task, review } = await fixture(t);
  const source = await project();
  const stage = (
    await run({ type: 'stage.create', scope: 'pessoal', projectId: source, name: 'Demolição' })
  ).receipt.entityId;
  const first = await task(source, '[Fictício] Retirar azulejos', '2030-02-20');
  await run({
    type: 'task.stage',
    scope: 'pessoal',
    taskId: first,
    expectedVersion: (await state()).tasks.find((row) => row.id === first)!.version,
    stageId: stage,
  });
  await task(source, '[Fictício] Instalar armários', '2030-02-27');
  await run({
    type: 'milestone.create',
    scope: 'pessoal',
    projectId: source,
    title: '[Fictício] Obra limpa',
    criteria: 'Sem entulho',
    dueDate: '2030-02-23',
  });
  const version = (await state()).projects.find((row) => row.id === source)!.version;
  const saved = await run({
    type: 'projectTemplate.save',
    scope: 'pessoal',
    projectId: source,
    expectedVersion: version,
    name: '[Fictício] Reforma padrão',
    description: 'Etapas usuais',
  });
  assert.equal(saved.event.type, 'projectTemplate.saved');
  await assert.rejects(
    run({
      type: 'projectTemplate.save',
      scope: 'pessoal',
      projectId: source,
      expectedVersion: (await state()).projects.find((row) => row.id === source)!.version,
      name: '[fictício] reforma padrão ',
      description: '',
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  const list = (await store.queryProjectTemplates(owner, 'pessoal', { view: 'templates' })) as {
    items: ProjectTemplate[];
  };
  assert.equal(list.items.length, 1);
  const template = list.items[0];
  assert.deepEqual(
    template.content.tasks.map((row) => [row.title, row.dueOffsetDays, row.stageKey]),
    [
      ['[Fictício] Retirar azulejos', 0, 'etapa_1'],
      ['[Fictício] Instalar armários', 7, null],
    ],
  );
  assert.equal(template.content.milestones[0].dueOffsetDays, 3);
  // Other scope never sees it.
  assert.equal(
    ((await store.queryProjectTemplates(owner, 'profissional', { view: 'templates' })) as {
      items: unknown[];
    }).items.length,
    0,
  );
  const before = (await state()).revision;
  const { draft } = (await store.queryProjectTemplates(owner, 'pessoal', {
    view: 'templateDraft',
    id: template.id,
    draft: { name: '[Fictício] Reforma do banheiro', outcome: 'Banheiro novo', startDate: '2030-03-02' },
  })) as { draft: ProjectPreparationDraft };
  assert.equal((await state()).revision, before, 'rascunho não grava');
  assert.deepEqual(
    draft.tasks.map((row) => row.dueDate),
    ['2030-03-02', '2030-03-09'],
  );
  const preview = await store.previewProjectPreparation(owner, 'pessoal', draft);
  assert.equal(preview.conflicts.length, 0);
  assert.equal(preview.counts.tasks, 2);
  assert.equal(preview.counts.stages, 1);
  const created = await run({
    type: 'project.prepare',
    scope: 'pessoal',
    draft,
    review: {
      revision: preview.revision,
      draftHash: preview.draftHash,
      reviewDay: preview.reviewDay,
      acknowledgedWarningIds: preview.warnings.map((row) => row.id),
    },
  });
  const created_id = created.receipt.entityId;
  const after = await state();
  assert.equal(after.tasks.filter((row) => row.projectId === created_id).length, 2);
  assert.equal(after.milestones.filter((row) => row.projectId === created_id).length, 1);
  assert.equal(after.projects.find((row) => row.id === created_id)!.criteria, 'Cozinha entregue');
  // Archived projects stay reusable as source; deletion is versioned.
  const sourceReview = await review(source);
  await run({
    type: 'project.archive',
    scope: 'pessoal',
    projectId: source,
    expectedVersion: sourceReview.projectVersion,
    reviewRevision: sourceReview.revision,
  });
  const archivedVersion = (await state()).projects.find((row) => row.id === source)!.version;
  await run({
    type: 'projectTemplate.save',
    scope: 'pessoal',
    projectId: source,
    expectedVersion: archivedVersion,
    name: '[Fictício] Reforma arquivada',
    description: '',
  });
  await assert.rejects(
    run({ type: 'projectTemplate.delete', scope: 'pessoal', templateId: template.id, expectedVersion: 9 }),
    code('VERSION_CONFLICT'),
  );
  const removed = await run({
    type: 'projectTemplate.delete',
    scope: 'pessoal',
    templateId: template.id,
    expectedVersion: template.version,
  });
  assert.equal(removed.event.type, 'projectTemplate.deleted');
  assert.equal(
    ((await store.queryProjectTemplates(owner, 'pessoal', { view: 'templates' })) as {
      items: unknown[];
    }).items.length,
    1,
  );
});

test('moldes: regras puras sem datas e limite de itens', () => {
  const content = buildTemplateContent({
    outcome: 'x',
    criteria: '',
    description: '',
    stages: [],
    milestones: [{ title: 'M', criteria: '', dueDate: null }],
    tasks: [],
  });
  assert.equal(content.milestones[0].dueOffsetDays, null);
  const draft = projectTemplateDraft(content, { name: 'N', outcome: 'R', startDate: '2030-01-31' });
  assert.equal(draft.milestones[0].dueDate, null);
  assert.equal(draft.project.details!.lifecycle, 'planned');
  assert.throws(
    () =>
      buildTemplateContent({
        outcome: '',
        criteria: '',
        description: '',
        stages: Array.from({ length: 101 }, (_, i) => ({ id: String(i), name: `E${i}` })),
        milestones: [],
        tasks: [],
      }),
    code('VALIDATION_ERROR'),
  );
});

test('conflitos Rotina × Tarefas: regra pura e consulta do âmbito pessoal', async (t) => {
  const occurrence = (time: string | null, minutes: number, state: RoutineOccurrence['state'] = 'planned') =>
    ({
      routineId: 'r1',
      title: 'Caminhada',
      kind: 'habit',
      steps: [],
      originalDate: '2030-02-15',
      date: '2030-02-15',
      time,
      minutes,
      state,
      completedSteps: [],
      quantity: null,
      quantityUnit: null,
      quantityTarget: null,
      note: '',
      materialized: false,
      version: 0,
    }) satisfies RoutineOccurrence;
  const slot = (plannedTime: string, estimateMinutes: number | null, plannedDate = '2030-02-15') => ({
    id: `t-${plannedTime}`,
    title: 'Tarefa',
    plannedDate,
    plannedTime,
    estimateMinutes,
  });
  const conflicts = routineTaskConflicts(
    [occurrence('07:30', 30)],
    [slot('07:00', 45), slot('07:00', 30), slot('07:45', null), slot('08:00', null), slot('07:40', 10, '2030-02-16')],
  );
  assert.deepEqual(
    conflicts.map((row) => [row.taskTime, row.overlapMinutes]),
    [
      ['07:00', 15],
      ['07:45', 0],
    ],
  );
  assert.equal(routineTaskConflicts([occurrence(null, 30)], [slot('07:40', 10)]).length, 0);
  assert.equal(routineTaskConflicts([occurrence('07:30', 30, 'done')], [slot('07:40', 10)]).length, 0);

  const { store, owner, run, state } = await fixture(t);
  await run({
    type: 'routine.create',
    scope: 'pessoal',
    title: '[Fictício] Caminhada',
    kind: 'habit',
    steps: [],
    minutes: 30,
    time: '07:30',
    recurrence: {
      startDate: '2030-02-11',
      untilDate: null,
      excludedDates: [],
      weekly: { interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
      monthly: null,
    },
    quantityUnit: null,
    quantityTarget: null,
  });
  const clash = (
    await run({
      type: 'task.create',
      scope: 'pessoal',
      projectId: null,
      title: '[Fictício] Ligar para o banco',
      dueDate: '2030-02-20',
      estimateMinutes: 30,
    })
  ).receipt.entityId;
  const current = (await state()).tasks.find((row) => row.id === clash)!;
  await run({
    type: 'task.details',
    scope: 'pessoal',
    taskId: clash,
    expectedVersion: current.version,
    dueKind: 'unspecified',
    dueSource: '',
    dueTime: null,
    plannedDate: '2030-02-18',
    plannedTime: '07:45',
    planningFlexible: false,
    restDayException: '',
  });
  const result = (await store.queryRoutine(owner, 'pessoal', {
    view: 'conflicts',
    from: '2030-02-15',
    to: '2030-02-20',
  })) as RoutineConflicts;
  assert.deepEqual(
    result.items.map((row) => [row.taskId, row.date, row.routineTitle]),
    [[clash, '2030-02-18', '[Fictício] Caminhada']],
  );
  await assert.rejects(
    store.queryRoutine(owner, 'pessoal', { view: 'conflicts', from: '2030-02-15', to: '2030-05-15' }),
    code('VALIDATION_ERROR'),
  );
  await assert.rejects(
    store.queryRoutine(owner, 'profissional', { view: 'conflicts' }),
    code('VALIDATION_ERROR'),
  );
});

test('Foco: finalizar concluindo a tarefa vinculada, atômico e idempotente', async (t) => {
  const { store, owner, run, state, task, advance } = await fixture(t);
  const linked = await task(null, '[Fictício] Escrever relatório');
  const start = async (taskId: string | null) =>
    (
      await run({
        type: 'focus.start',
        scope: 'pessoal',
        activity: taskId ? 'task' : 'free',
        taskId,
        label: taskId ? '' : '[Fictício] Foco livre',
        focusMinutes: 25,
        breakMinutes: 5,
      } as Command)
    ).receipt.entityId;
  const execution = (id: string) =>
    store.queryFocus(owner, 'pessoal', { view: 'execution', id }) as Promise<FocusExecution>;
  // Free focus cannot complete a task.
  const free = await start(null);
  advance(1);
  await assert.rejects(
    run({
      type: 'focus.finish',
      scope: 'pessoal',
      executionId: free,
      expectedVersion: (await execution(free)).version,
      completeTask: { expectedVersion: 1, note: '' },
    }),
    code('VALIDATION_ERROR'),
  );
  await run({
    type: 'focus.discard',
    scope: 'pessoal',
    executionId: free,
    expectedVersion: (await execution(free)).version,
  });
  const id = await start(linked);
  advance(2);
  const taskVersion = (await state()).tasks.find((row) => row.id === linked)!.version;
  // FOC-04: uma versão de tarefa desatualizada não derruba o fato temporal — o foco finaliza e a
  // conclusão complementar falha separadamente (preservando o tempo); a tarefa continua aberta.
  await run({
    type: 'focus.finish',
    scope: 'pessoal',
    executionId: id,
    expectedVersion: (await execution(id)).version,
    completeTask: { expectedVersion: taskVersion + 5, note: '' },
  });
  assert.equal((await execution(id)).status, 'finished');
  assert.notEqual((await state()).tasks.find((row) => row.id === linked)!.status, 'completed');
  // Nova execução para a conclusão correta (a anterior já foi finalizada).
  const id2 = await start(linked);
  advance(1);
  const operationId = randomUUID();
  const command = {
    type: 'focus.finish',
    scope: 'pessoal',
    executionId: id2,
    expectedVersion: (await execution(id2)).version,
    completeTask: { expectedVersion: taskVersion, note: '[Fictício] Enviado ao time' },
  };
  const finished = await run(command, operationId, atena);
  assert.equal(finished.event.type, 'focus.finished');
  assert.equal((await execution(id)).status, 'finished');
  const after = await state();
  assert.equal(after.tasks.find((row) => row.id === linked)!.status, 'completed');
  const activity = after.activities.find((row) => row.taskId === linked && row.kind === 'complete')!;
  assert.equal(activity.note, '[Fictício] Enviado ao time');
  const sub = await store.getReceipt(owner, 'pessoal', derivedOperationId(operationId, 0));
  assert.equal(sub!.receipt.commandType, 'task.progress');
  assert.equal(sub!.receipt.source, 'atena');
  assert.equal(sub!.event.type, 'task.completed');
  const revision = after.revision;
  assert.equal((await run(command, operationId, atena)).receipt.replayed, true);
  assert.equal((await state()).revision, revision);
});

// Mantém o tipo importado em uso para revisão de leitura (ProjectReview.completion.decisions).
export type ReviewWithDecisions = ProjectReview['completion'];
