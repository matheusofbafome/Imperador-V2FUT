import assert from 'node:assert/strict';
import test from 'node:test';
import type { TaskRecurrenceRule } from '../packages/contracts/src/task-depth';
import { parseTaskDepth } from '../packages/domain/src/task-depth';
import { nextRecurrenceDate } from '../packages/domain/src/task-recurrence';
import { code, fixture, scope } from './tar-07-09-fixture';

const rule = (patch: Partial<TaskRecurrenceRule> = {}): TaskRecurrenceRule => ({
  mode: 'calendar',
  unit: 'day',
  interval: 1,
  weekdays: [],
  ...patch,
});

test('TAR-08: datas de recorrência por calendário, dias específicos, meses e exceções', () => {
  assert.equal(nextRecurrenceDate(rule({ interval: 3 }), '2026-12-01', '2026-12-01'), '2026-12-04');
  // Segunda (1) e quarta (3), a cada semana. 2026-12-07 é segunda-feira.
  const weekly = rule({ unit: 'week', weekdays: [1, 3] });
  assert.equal(nextRecurrenceDate(weekly, '2026-12-07', '2026-12-07'), '2026-12-09');
  assert.equal(nextRecurrenceDate(weekly, '2026-12-07', '2026-12-09'), '2026-12-14');
  // A cada 2 semanas: pula a semana intermediária.
  const biweekly = rule({ unit: 'week', interval: 2, weekdays: [1] });
  assert.equal(nextRecurrenceDate(biweekly, '2026-12-07', '2026-12-07'), '2026-12-21');
  // Dia 31 preserva a âncora e recua nos meses curtos sem derivar.
  const monthly = rule({ unit: 'month' });
  assert.equal(nextRecurrenceDate(monthly, '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(nextRecurrenceDate(monthly, '2026-01-31', '2026-02-28'), '2026-03-31');
  assert.equal(nextRecurrenceDate(rule({ unit: 'year' }), '2028-02-29', '2028-02-29'), '2029-02-28');
  // Exceção: a data pulada nunca é devolvida.
  assert.equal(
    nextRecurrenceDate(rule(), '2026-12-01', '2026-12-01', ['2026-12-02', '2026-12-03']),
    '2026-12-04',
  );
  // Após conclusão conta a partir do dia informado, não da âncora.
  const after = rule({ mode: 'after_completion', interval: 10 });
  assert.equal(nextRecurrenceDate(after, null, '2026-12-05'), '2026-12-15');
});

test('TAR-08: parser valida regra, intervalo e dias específicos', () => {
  const taskId = '11111111-1111-4111-8111-111111111111';
  const base = { type: 'task.recurrence.set', scope, taskId, expectedVersion: 1, exceptions: [], untilDate: null, maxOccurrences: null };
  assert.ok(parseTaskDepth({ ...base, rule: rule({ unit: 'week', weekdays: [1, 3] }) }));
  assert.throws(() => parseTaskDepth({ ...base, rule: rule({ interval: 0 }) }), code('VALIDATION_ERROR'));
  assert.throws(() => parseTaskDepth({ ...base, rule: rule({ unit: 'year', interval: 99 }) }), code('VALIDATION_ERROR'));
  assert.throws(() => parseTaskDepth({ ...base, rule: rule({ weekdays: [1] }) }), code('VALIDATION_ERROR'));
  assert.throws(
    () => parseTaskDepth({ ...base, rule: rule({ unit: 'week', weekdays: [9] }) }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(() => parseTaskDepth({ ...base, rule: rule(), extra: true }), code('VALIDATION_ERROR'));
});

async function series(f: Awaited<ReturnType<typeof fixture>>, input: Partial<{ rule: TaskRecurrenceRule; exceptions: string[]; untilDate: string | null; maxOccurrences: number | null }>, due: string | null = '2026-12-10') {
  const id = await f.create('[Fictício] Revisar relatório', due);
  const result = await f.run({
    type: 'task.recurrence.set',
    scope,
    taskId: id,
    expectedVersion: (await f.task(id)).version,
    rule: rule(),
    exceptions: [],
    untilDate: null,
    maxOccurrences: null,
    ...input,
  });
  return { taskId: id, recurrenceId: result.receipt.entityId };
}
const occurrences = async (f: Awaited<ReturnType<typeof fixture>>) =>
  (await f.state()).tasks.filter((t) => t.title === '[Fictício] Revisar relatório');
const current = async (f: Awaited<ReturnType<typeof fixture>>, id: string) =>
  (await f.state()).recurrences.find((r) => r.id === id)!;

test('TAR-08: concluir gera a próxima ocorrência, respeita exceções e preserva o histórico', async () => {
  const f = await fixture();
  try {
    const { taskId, recurrenceId } = await series(f, {
      rule: rule({ interval: 2 }),
      exceptions: ['2026-12-12'],
    });
    assert.equal((await current(f, recurrenceId)).openTaskId, taskId);
    await f.complete(taskId);
    const all = await occurrences(f);
    assert.equal(all.length, 2);
    const next = all.find((t) => t.id !== taskId)!;
    // 12-10 + 2 dias = 12-12 é exceção; pula para 12-14.
    assert.equal(next.dueDate, '2026-12-14');
    assert.equal(next.status, 'open');
    assert.equal((await f.task(taskId)).status, 'completed');
    const series1 = await current(f, recurrenceId);
    assert.equal(series1.generation, 2);
    assert.equal(series1.openTaskId, next.id);
    // Uma única ocorrência aberta por série (índice parcial).
    assert.equal((await occurrences(f)).filter((t) => t.status === 'open').length, 1);
  } finally {
    await f.close();
  }
});

test('TAR-08: após conclusão conta a partir do dia concluído; calendário não cria fila retroativa', async () => {
  const f = await fixture('2026-12-03T10:00:00Z');
  try {
    const a = await series(f, { rule: rule({ mode: 'after_completion', unit: 'week', interval: 1 }) }, null);
    await f.complete(a.taskId);
    const next = (await occurrences(f)).find((t) => t.id !== a.taskId)!;
    assert.equal(next.dueDate, '2026-12-10', 'hoje + 1 semana');
    // Calendário: prazo muito antigo, concluído hoje; a próxima ocorrência não nasce no passado.
    const f2 = await series(f, { rule: rule({ unit: 'day' }) }, '2026-11-20');
    await f.complete(f2.taskId);
    const later = (await f.state()).recurrences.find((r) => r.id === f2.recurrenceId)!;
    const nextTask = (await f.state()).tasks.find((t) => t.id === later.openTaskId)!;
    assert.equal(nextTask.dueDate, '2026-12-03');
  } finally {
    await f.close();
  }
});

test('TAR-08: pausa não gera; retomar gera a próxima; encerramento mantém o histórico', async () => {
  const f = await fixture();
  try {
    const { taskId, recurrenceId } = await series(f, { rule: rule({ unit: 'week' }) });
    let s = await current(f, recurrenceId);
    await f.run({ type: 'task.recurrence.pause', scope, recurrenceId, expectedVersion: s.version });
    await f.complete(taskId);
    s = await current(f, recurrenceId);
    assert.equal(s.status, 'paused');
    assert.equal(s.openTaskId, null);
    assert.equal((await occurrences(f)).length, 1);
    await assert.rejects(
      async () => f.run({ type: 'task.recurrence.pause', scope, recurrenceId, expectedVersion: s.version }),
      code('DEPENDENCY_CONFLICT'),
    );
    await f.run({ type: 'task.recurrence.resume', scope, recurrenceId, expectedVersion: s.version });
    s = await current(f, recurrenceId);
    assert.equal(s.status, 'active');
    assert.ok(s.openTaskId);
    assert.equal((await occurrences(f)).length, 2);
    await assert.rejects(
      async () => f.run({ type: 'task.recurrence.end', scope, recurrenceId, expectedVersion: 1 }),
      code('VERSION_CONFLICT'),
    );
    await f.run({ type: 'task.recurrence.end', scope, recurrenceId, expectedVersion: s.version });
    s = await current(f, recurrenceId);
    assert.equal(s.status, 'ended');
    assert.equal(s.endedReason, 'manual');
    await f.complete(s.openTaskId!);
    assert.equal((await occurrences(f)).length, 2, 'encerrada: não gera mais');
    await assert.rejects(
      async () => f.run({ type: 'task.recurrence.update', scope, recurrenceId, expectedVersion: s.version, rule: rule(), exceptions: [], untilDate: null, maxOccurrences: null }),
      code('DEPENDENCY_CONFLICT'),
    );
  } finally {
    await f.close();
  }
});

test('TAR-08: limite de ocorrências e data final encerram a série; reabrir a última a reativa', async () => {
  const f = await fixture();
  try {
    const { taskId, recurrenceId } = await series(f, { maxOccurrences: 2 });
    await f.complete(taskId);
    const second = (await current(f, recurrenceId)).openTaskId!;
    await f.complete(second);
    let s = await current(f, recurrenceId);
    assert.equal(s.status, 'ended');
    assert.equal(s.endedReason, 'limit');
    assert.equal((await occurrences(f)).length, 2);
    await f.run({ type: 'task.reopen', scope, taskId: second, expectedVersion: (await f.task(second)).version });
    s = await current(f, recurrenceId);
    assert.equal(s.status, 'active');
    const until = await series(f, { untilDate: '2026-12-10' });
    await f.complete(until.taskId);
    assert.equal((await current(f, until.recurrenceId)).endedReason, 'until');
  } finally {
    await f.close();
  }
});

test('TAR-08: reabrir remove a sucessora intocada e bloqueia quando ela já foi trabalhada', async () => {
  const f = await fixture();
  try {
    const { taskId, recurrenceId } = await series(f, {});
    await f.complete(taskId);
    const next = (await current(f, recurrenceId)).openTaskId!;
    await f.run({ type: 'task.reopen', scope, taskId, expectedVersion: (await f.task(taskId)).version });
    assert.equal((await occurrences(f)).length, 1, 'sucessora intocada removida');
    assert.equal((await current(f, recurrenceId)).generation, 1);
    assert.equal((await current(f, recurrenceId)).openTaskId, taskId);
    assert.equal((await f.state()).tasks.some((t) => t.id === next), false);
    await f.complete(taskId);
    const again = (await current(f, recurrenceId)).openTaskId!;
    await f.run({ type: 'task.progress', scope, taskId: again, expectedVersion: (await f.task(again)).version, kind: 'progress', note: 'Em andamento sintético.' });
    await assert.rejects(
      async () => f.run({ type: 'task.reopen', scope, taskId, expectedVersion: (await f.task(taskId)).version }),
      code('DEPENDENCY_CONFLICT'),
    );
  } finally {
    await f.close();
  }
});

test('TAR-08: cancelar a ocorrência gera a próxima; subtarefas e duplicidade são recusadas', async () => {
  const f = await fixture();
  try {
    const { taskId, recurrenceId } = await series(f, {});
    await f.run({ type: 'task.state', scope, taskId, expectedVersion: (await f.task(taskId)).version, status: 'cancelled', waitingReason: '' });
    const s = await current(f, recurrenceId);
    assert.equal(s.generation, 2);
    assert.ok(s.openTaskId && s.openTaskId !== taskId);
    const parent = await f.create('Principal', '2026-12-20');
    const child = await f.create('Filha', '2026-12-21');
    await f.configure(child, { parentTaskId: parent });
    await assert.rejects(
      async () => f.run({ type: 'task.recurrence.set', scope, taskId: child, expectedVersion: 2, rule: rule(), exceptions: [], untilDate: null, maxOccurrences: null }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(
      async () => f.run({ type: 'task.recurrence.set', scope, taskId: s.openTaskId!, expectedVersion: (await f.task(s.openTaskId!)).version, rule: rule(), exceptions: [], untilDate: null, maxOccurrences: null }),
      code('DEPENDENCY_CONFLICT'),
    );
    // Calendário exige data de referência.
    const undated = await f.create('Sem data');
    await assert.rejects(
      async () => f.run({ type: 'task.recurrence.set', scope, taskId: undated, expectedVersion: 1, rule: rule(), exceptions: [], untilDate: null, maxOccurrences: null }),
      code('VALIDATION_ERROR'),
    );
  } finally {
    await f.close();
  }
});

test('TAR-08: o lote concluir gera ocorrências e desfazer remove as intocadas', async () => {
  const f = await fixture();
  try {
    const { taskId, recurrenceId } = await series(f, {});
    const batch = await f.run({ type: 'task.batch', scope, items: [{ taskId, expectedVersion: (await f.task(taskId)).version }], patch: { status: 'completed' } });
    assert.equal((await occurrences(f)).length, 2);
    await f.run({ type: 'task.batch.undo', scope, batchId: batch.receipt.entityId, expectedVersion: 1 });
    assert.equal((await occurrences(f)).length, 1);
    assert.equal((await f.task(taskId)).status, 'open');
    assert.equal((await current(f, recurrenceId)).generation, 1);
  } finally {
    await f.close();
  }
});
