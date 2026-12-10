// EST-28 — Cronograma na matéria: agendar atividade gera tarefa vinculada, sem exigir projeto/programa.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command, Task } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

const clock = () => new Date('2026-12-09T12:00:00Z');

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-est28-'));
  const store = await createStore({ dataDir: directory, clock });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-est28-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
  const state = () => store.getState(owner, 'pessoal');
  return { store, run, state };
}

test('agendar atividade na matéria cria atividade, bloco e tarefa vinculada (sem projeto)', async (t) => {
  const f = await fixture(t);
  const subject = (await f.run({ type: 'subject.create', scope: 'pessoal', name: 'Matemática Zero', objective: 'Básico' } as Command)).receipt.entityId;
  const result = await f.run({
    type: 'studyActivity.schedule', scope: 'pessoal', subjectId: subject, activityId: null,
    title: 'Aula 1 — Operações básicas', kind: 'lesson', date: '2026-12-09', time: '09:00', minutes: 60, notes: '',
  } as Command);
  assert.equal(result.receipt.replayed, false);
  const st = await f.state();
  const task = st.tasks.find((item: Task) => item.studySubjectId === subject);
  assert.ok(task, 'a tarefa vinculada foi gerada');
  assert.equal(task.title, 'Aula 1 — Operações básicas');
  assert.equal(task.plannedDate, '2026-12-09');
  assert.equal(task.plannedTime, '09:00');
  assert.equal(task.estimateMinutes, 60);
  assert.equal(task.projectId, null, 'nenhum projeto é exigido');
  assert.equal(task.studyProgramId, null, 'não há programa');
});

test('agendar duas atividades gera duas tarefas distintas com identidade estável', async (t) => {
  const f = await fixture(t);
  const subject = (await f.run({ type: 'subject.create', scope: 'pessoal', name: 'Matemática Zero', objective: '' } as Command)).receipt.entityId;
  const a = await f.run({ type: 'studyActivity.schedule', scope: 'pessoal', subjectId: subject, activityId: null, title: 'Aula 1', kind: 'lesson', date: '2026-12-09', time: null, minutes: 45, notes: '' } as Command);
  const b = await f.run({ type: 'studyActivity.schedule', scope: 'pessoal', subjectId: subject, activityId: null, title: 'Aula 2', kind: 'lesson', date: '2026-12-10', time: null, minutes: 45, notes: '' } as Command);
  assert.notEqual(a.receipt.entityId, b.receipt.entityId);
  const tasks = (await f.state()).tasks.filter((item: Task) => item.studySubjectId === subject);
  assert.equal(tasks.length, 2, 'uma tarefa por atividade agendada');
  assert.deepEqual(new Set(tasks.map((item: Task) => item.title)), new Set(['Aula 1', 'Aula 2']));
});
