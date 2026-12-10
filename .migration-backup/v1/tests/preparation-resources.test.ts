import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { applyCurrentSchema } from './schema';
import test, { after, before } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Scope } from '@imperador/contracts';
import type {
  PreparationResourceCommand,
  StudyProgramInput,
} from '../packages/contracts/src/preparation-resources';
import { DomainError } from '@imperador/domain';
import {
  nextStudyDate,
  parsePreparationResource,
  parseReferenceInput,
  parseStudyProgramInput,
} from '../packages/domain/src/preparation-resources';
import {
  assertPreparationTargetDeletion,
  assertStudyTaskReopen,
  createProgramOccurrence,
  executePreparationResource,
  pauseStudyTask,
  readPreparationResources,
  reconcileStudyPrograms,
  settleStudyTask,
} from '../apps/api/src/preparation-resources';

const now = new Date('2030-02-04T12:00:00Z');
let db: PGlite;
before(async () => {
  db = await PGlite.create();
  await applyCurrentSchema(db);
});
after(async () => {
  await db?.close();
});
const error = (code: string) => (value: unknown) =>
  value instanceof DomainError && value.code === code;
async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Recursos sintéticos']);
  await db.query(
    "INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')",
    [owner],
  );
  const project = async (scope: Scope = 'pessoal') => {
    const id = randomUUID();
    await db.query(
      'INSERT INTO projects(id,owner_id,scope,name,outcome,created_at,updated_at,position) VALUES($1,$2,$3,$4,$5,$6,$6,0)',
      [id, owner, scope, 'Projeto sintético', 'Resultado verificável', now.toISOString()],
    );
    return id;
  };
  const command = async (input: unknown) => {
    const parsed = parsePreparationResource(input);
    assert.ok(parsed);
    return db.transaction(async (tx) => {
      const revision = (
        await tx.query<{ revision: number }>(
          'UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope=$2 RETURNING revision',
          [owner, parsed.scope],
        )
      ).rows[0].revision;
      return executePreparationResource(tx, owner, parsed, now.toISOString(), revision, 'dot');
    });
  };
  const version = async (table: string, id: string) =>
    (
      await db.query<{ version: number }>(
        `SELECT version FROM ${table} WHERE owner_id=$1 AND id=$2`,
        [owner, id],
      )
    ).rows[0].version;
  const subject = async (name = 'Matéria de teste') =>
    (
      await command({
        type: 'subject.create',
        scope: 'pessoal',
        name,
        objective: 'Objetivo original',
      })
    ).entityId;
  const input = (
    projectId: string,
    subjectId: string,
    patch: Partial<StudyProgramInput> = {},
  ): StudyProgramInput => ({
    title: 'Praticar conteúdo',
    subjectId,
    projectId,
    stageId: null,
    goal: 'Resolver exercícios de revisão',
    startDate: '2030-02-04',
    endDate: '2030-03-01',
    weekdays: [1, 3, 5],
    minutes: 25,
    time: '10:00',
    ...patch,
  });
  const state = () => readPreparationResources(db, owner, 'pessoal', now);
  return { owner, project, command, version, subject, input, state };
}
test('resource contracts keep consent opt-in, civil dates and weekday-only finite practice', () => {
  const ref = parseReferenceInput({ title: 'Origem', kind: 'text', locator: 'Anotação pessoal' });
  assert.equal(ref.atenaAllowed, false);
  assert.throws(
    () => parseReferenceInput({ title: 'Origem', kind: 'url', locator: 'javascript:alert(1)' }),
    error('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseReferenceInput({
        title: 'Origem',
        kind: 'url',
        locator: 'https://user:secret@example.com',
      }),
    error('VALIDATION_ERROR'),
  );
  const base = {
    title: 'Prática',
    subjectId: randomUUID(),
    projectId: randomUUID(),
    stageId: null,
    goal: '',
    startDate: '2030-02-01',
    endDate: '2030-03-01',
    weekdays: [1, 3, 5],
    minutes: 25,
    time: null,
  };
  assert.equal(nextStudyDate(parseStudyProgramInput(base), '2030-02-02'), '2030-02-04');
  assert.equal(nextStudyDate({ ...base, endDate: '2030-02-01' }, '2030-02-02'), null);
  for (const patch of [
    { weekdays: [7] },
    { weekdays: [] },
    { weekdays: [1, 1] },
    { minutes: 241 },
    { time: '23:50', minutes: 25 },
    { endDate: '2030-01-30' },
  ])
    assert.throws(() => parseStudyProgramInput({ ...base, ...patch }), error('VALIDATION_ERROR'));
  assert.throws(
    () =>
      parsePreparationResource({ type: 'subject.create', scope: 'profissional', name: 'Pessoal' }),
    error('VALIDATION_ERROR'),
  );
});
test('one reference has real shared links, independent consent and guarded archival/deletion', async () => {
  const f = await fixture(),
    a = await f.project(),
    b = await f.project(),
    foreign = await f.project('profissional');
  const ref = (
    await f.command({
      type: 'reference.create',
      scope: 'pessoal',
      title: 'Fonte sintética',
      kind: 'url',
      locator: 'https://example.com/material',
    })
  ).entityId;
  for (const id of [a, b])
    await f.command({
      type: 'reference.link',
      scope: 'pessoal',
      referenceId: ref,
      expectedVersion: await f.version('knowledge_references', ref),
      targetType: 'project',
      targetId: id,
    });
  const state = await f.state();
  assert.equal(state.references.length, 1);
  assert.equal(state.referenceLinks.length, 2);
  assert.equal(state.references[0].atenaAllowed, false);
  await assert.rejects(
    f.command({
      type: 'reference.link',
      scope: 'pessoal',
      referenceId: ref,
      expectedVersion: state.references[0].version,
      targetType: 'project',
      targetId: foreign,
    }),
    error('NOT_FOUND'),
  );
  await assert.rejects(
    assertPreparationTargetDeletion(db, f.owner, 'pessoal', 'project', a),
    error('DEPENDENCY_CONFLICT'),
  );
  await f.command({
    type: 'reference.archive',
    scope: 'pessoal',
    referenceId: ref,
    expectedVersion: await f.version('knowledge_references', ref),
  });
  assert.equal((await f.state()).referenceLinks.length, 2);
  await assert.rejects(
    f.command({
      type: 'reference.delete',
      scope: 'pessoal',
      referenceId: ref,
      expectedVersion: await f.version('knowledge_references', ref),
    }),
    error('DEPENDENCY_CONFLICT'),
  );
  assert.ok((await f.state()).references[0].archivedAt);
});
test('subject links preserve its objective and restore refuses an active duplicate', async () => {
  const f = await fixture(),
    a = await f.project(),
    b = await f.project(),
    s = await f.subject('Álgebra');
  await assert.rejects(f.subject('  ÁLGEBRA  '), error('DEPENDENCY_CONFLICT'));
  for (const id of [a, b])
    await f.command({
      type: 'subject.project.link',
      scope: 'pessoal',
      subjectId: s,
      expectedVersion: await f.version('study_subjects', s),
      projectId: id,
    });
  let state = await f.state();
  assert.equal(state.subjectProjects.length, 2);
  assert.equal(state.subjects[0].objective, 'Objetivo original');
  await f.command({
    type: 'subject.archive',
    scope: 'pessoal',
    subjectId: s,
    expectedVersion: await f.version('study_subjects', s),
  });
  await f.subject('Álgebra');
  await assert.rejects(
    f.command({
      type: 'subject.restore',
      scope: 'pessoal',
      subjectId: s,
      expectedVersion: await f.version('study_subjects', s),
    }),
    error('DEPENDENCY_CONFLICT'),
  );
  state = await f.state();
  assert.equal(state.subjects.length, 2);
  assert.equal(state.subjectProjects.length, 2);
});
test('program creates one dated task, exact links and no fabricated activities; later edits preserve it', async () => {
  const f = await fixture(),
    p = await f.project(),
    s = await f.subject(),
    input = f.input(p, s);
  const created = await f.command({ type: 'studyProgram.create', scope: 'pessoal', ...input });
  let state = await f.state();
  const rule = state.studyPrograms[0];
  assert.ok(rule.activeTaskId);
  assert.equal(rule.source, 'dot');
  assert.equal(rule.generation, 1);
  assert.equal(state.subjectProjects.length, 1);
  const rows = (
    await db.query<{ id: string; due: string; subject: string; program: string }>(
      "SELECT id,to_char(due_date,'YYYY-MM-DD') AS due,study_subject_id AS subject,study_program_id AS program FROM tasks WHERE owner_id=$1",
      [f.owner],
    )
  ).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].due, '2030-02-04');
  assert.equal(rows[0].subject, s);
  assert.equal(rows[0].program, created.entityId);
  assert.equal(
    (await db.query('SELECT 1 FROM task_activity WHERE owner_id=$1', [f.owner])).rows.length,
    0,
  );
  await f.command({
    type: 'studyProgram.update',
    scope: 'pessoal',
    programId: rule.id,
    expectedVersion: rule.version,
    ...input,
    time: '11:00',
    goal: 'Resultado do programa atualizado',
  });
  state = await f.state();
  assert.equal(state.studyPrograms[0].activeTaskId, rows[0].id);
  assert.equal(state.subjects[0].objective, 'Objetivo original');
  assert.equal(
    (
      await db.query<{ planned_time: string }>('SELECT planned_time FROM tasks WHERE id=$1', [
        rows[0].id,
      ])
    ).rows[0].planned_time,
    '10:00',
  );
  assert.equal(
    await db.transaction((tx) => reconcileStudyPrograms(tx, f.owner, 'pessoal', now)),
    0,
  );
});
test('completion schedules one future practice, missed days do not form debt and older reopening is rejected', async () => {
  const f = await fixture(),
    p = await f.project(),
    s = await f.subject();
  await f.command({ type: 'studyProgram.create', scope: 'pessoal', ...f.input(p, s) });
  const first = (await f.state()).studyPrograms[0].activeTaskId!;
  await db.transaction(async (tx) => {
    await tx.query("UPDATE tasks SET status='completed' WHERE id=$1", [first]);
    await settleStudyTask(tx, f.owner, 'pessoal', first, 'open', new Date('2030-02-12T12:00:00Z'));
  });
  assert.equal(
    await db.transaction((tx) =>
      reconcileStudyPrograms(tx, f.owner, 'pessoal', new Date('2030-02-12T12:00:00Z')),
    ),
    1,
  );
  assert.equal(
    await db.transaction((tx) =>
      reconcileStudyPrograms(tx, f.owner, 'pessoal', new Date('2030-02-12T12:00:00Z')),
    ),
    0,
  );
  const state = await f.state();
  assert.notEqual(state.studyPrograms[0].activeTaskId, first);
  const tasks = (
    await db.query<{ due: string }>(
      "SELECT to_char(due_date,'YYYY-MM-DD') AS due FROM tasks WHERE owner_id=$1 ORDER BY due_date",
      [f.owner],
    )
  ).rows;
  assert.deepEqual(
    tasks.map((t) => t.due),
    ['2030-02-04', '2030-02-13'],
  );
  await assert.rejects(
    assertStudyTaskReopen(db, f.owner, 'pessoal', first),
    error('DEPENDENCY_CONFLICT'),
  );
  const events = (
    await db.query<{ actor_id: string }>('SELECT actor_id FROM domain_events WHERE owner_id=$1', [
      f.owner,
    ])
  ).rows;
  assert.equal(events[0].actor_id, 'automation:study-program');
});
test('cancel pauses generation; resume uses a new occurrence and never reuses cancelled history', async () => {
  const f = await fixture(),
    p = await f.project(),
    s = await f.subject();
  await f.command({ type: 'studyProgram.create', scope: 'pessoal', ...f.input(p, s) });
  let rule = (await f.state()).studyPrograms[0];
  const first = rule.activeTaskId!;
  await db.transaction(async (tx) => {
    await tx.query("UPDATE tasks SET status='cancelled' WHERE id=$1", [first]);
    await pauseStudyTask(tx, f.owner, 'pessoal', first, now.toISOString());
  });
  assert.equal(
    await db.transaction((tx) => reconcileStudyPrograms(tx, f.owner, 'pessoal', now)),
    0,
  );
  rule = (await f.state()).studyPrograms[0];
  assert.equal(rule.status, 'paused');
  await f.command({
    type: 'studyProgram.state',
    scope: 'pessoal',
    programId: rule.id,
    expectedVersion: rule.version,
    status: 'active',
  });
  rule = (await f.state()).studyPrograms[0];
  assert.notEqual(rule.activeTaskId, first);
  assert.equal(rule.generation, 2);
  assert.equal(
    (
      await db.query<{ date: string }>(
        "SELECT to_char(study_occurrence_date,'YYYY-MM-DD') AS date FROM tasks WHERE id=$1",
        [rule.activeTaskId],
      )
    ).rows[0].date,
    '2030-02-06',
  );
});
test('blocked parents, horizon and expired period explain absence without completing a program', async () => {
  const f = await fixture(),
    p = await f.project(),
    s = await f.subject();
  await db.query("UPDATE projects SET lifecycle='paused' WHERE id=$1", [p]);
  await f.command({ type: 'studyProgram.create', scope: 'pessoal', ...f.input(p, s) });
  let state = await f.state();
  assert.equal(state.studyPrograms[0].activeTaskId, null);
  assert.match(state.studyPrograms[0].generationIssue!, /projeto/);
  await db.query(
    "UPDATE projects SET lifecycle='active',target_precision='day',target_value='2030-02-01' WHERE id=$1",
    [p],
  );
  const rule = state.studyPrograms[0];
  assert.equal(
    await db.transaction((tx) => createProgramOccurrence(tx, f.owner, rule.id, now)),
    null,
  );
  state = await f.state();
  assert.match(state.studyPrograms[0].generationIssue!, /meta/);
  const later = await readPreparationResources(
    db,
    f.owner,
    'pessoal',
    new Date('2031-02-01T12:00:00Z'),
  );
  assert.equal(later.studyPrograms[0].nextDate, null);
  assert.equal(later.studyPrograms[0].status, 'active');
  assert.match(later.studyPrograms[0].generationIssue!, /período/);
});
test('fixed collision keeps the task datable and unscheduled with an observable issue', async () => {
  const f = await fixture(),
    p = await f.project(),
    s = await f.subject();
  await f.command({ type: 'studyProgram.create', scope: 'pessoal', ...f.input(p, s) });
  await f.command({
    type: 'studyProgram.create',
    scope: 'pessoal',
    ...f.input(p, s, { title: 'Outra prática' }),
  });
  const state = await f.state();
  assert.equal(state.studyPrograms.length, 2);
  assert.equal(state.studyPrograms.filter((x) => x.generationIssue?.includes('horário')).length, 1);
  const tasks = (
    await db.query<{ planned_time: string | null; estimate_minutes: number }>(
      'SELECT planned_time,estimate_minutes FROM tasks WHERE owner_id=$1',
      [f.owner],
    )
  ).rows;
  assert.equal(tasks.filter((t) => t.planned_time === null).length, 1);
  assert.ok(tasks.every((t) => t.estimate_minutes === 25));
});
test('a deleted program without practices does not permanently lock a subject-project link', async () => {
  const f = await fixture(),
    p = await f.project(),
    s = await f.subject();
  await db.query("UPDATE projects SET lifecycle='paused' WHERE id=$1", [p]);
  const created = await f.command({
    type: 'studyProgram.create',
    scope: 'pessoal',
    ...f.input(p, s),
  });
  await f.command({
    type: 'studyProgram.delete',
    scope: 'pessoal',
    programId: created.entityId,
    expectedVersion: await f.version('study_programs', created.entityId),
  });
  await f.command({
    type: 'subject.project.unlink',
    scope: 'pessoal',
    subjectId: s,
    projectId: p,
    expectedVersion: await f.version('study_subjects', s),
  });
  assert.equal((await f.state()).subjectProjects.length, 0);
  const old = (
    await db.query<{ deleted_at: unknown; subject_id: string; project_id: string }>(
      'SELECT deleted_at,subject_id,project_id FROM study_programs WHERE id=$1',
      [created.entityId],
    )
  ).rows[0];
  assert.ok(old.deleted_at);
  assert.equal(old.subject_id, s);
  assert.equal(old.project_id, p);
});
test('blocked programs cannot starve the next eligible rule after the first scheduler page', async () => {
  const f = await fixture(),
    blocked = await f.project(),
    available = await f.project(),
    s = await f.subject();
  await db.query("UPDATE projects SET lifecycle='paused' WHERE id=ANY($1::uuid[])", [
    [blocked, available],
  ]);
  for (let n = 0; n < 50; n++)
    await f.command({
      type: 'studyProgram.create',
      scope: 'pessoal',
      ...f.input(blocked, s, { title: `Programa impedido ${n}` }),
    });
  const last = await f.command({
    type: 'studyProgram.create',
    scope: 'pessoal',
    ...f.input(available, s, { startDate: '2030-02-05', weekdays: [2, 4] }),
  });
  await db.query("UPDATE projects SET lifecycle='active' WHERE id=$1", [available]);
  assert.equal(
    await db.transaction((tx) => reconcileStudyPrograms(tx, f.owner, 'pessoal', now)),
    1,
  );
  const state = await f.state();
  assert.ok(state.studyPrograms.find((p) => p.id === last.entityId)?.activeTaskId);
  assert.equal(state.studyPrograms.filter((p) => p.activeTaskId).length, 1);
});
