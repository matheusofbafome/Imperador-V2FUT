// FOC-02..06 — Pomodoro configurável, finalização independente, lacuna amigável, meia-noite e tempo manual (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type { Command, FocusActive, FocusExecution, FocusReport } from '@imperador/contracts';
import { DomainError, confirmGap, cycleInfo, parseFocusCommand, splitByCivilDay, switchSegment, type StoredSegment } from '@imperador/domain';
import { rotFocStore } from './rot-foc-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const pomodoro = { longBreakMinutes: 15, cyclesBeforeLong: 2, targetCycles: 4, autoTransition: true, sound: false, notify: true };

async function fixture(t: TestContext) {
  let now = Date.parse('2030-02-15T09:00:00Z');
  const { store, owner } = await rotFocStore(t, 'foc', () => new Date(now));
  const run = (command: Record<string, unknown>) => store.execute(owner, { operationId: randomUUID(), command: command as Command });
  const query = <T>(input: Record<string, unknown>, scope: 'pessoal' | 'profissional' = 'pessoal') => store.queryFocus(owner, scope, input) as Promise<T>;
  const advance = (minutes: number) => {
    now += minutes * 60_000;
  };
  const active = async () => (await query<FocusActive>({ view: 'active' })).execution!;
  const act = async (patch: Record<string, unknown>) => {
    const e = await active();
    return run({ scope: 'pessoal', executionId: e.id, expectedVersion: e.version, ...patch });
  };
  const start = (patch: Record<string, unknown> = {}) =>
    run({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: null, label: '[Fictício] Estudo livre', focusMinutes: 25, breakMinutes: 5, ...patch });
  return { store, owner, run, query, advance, active, act, start, setNow: (iso: string) => (now = Date.parse(iso)) };
}

test('FOC-02: configuração do Pomodoro, ciclos concluídos, pausa longa sugerida e reinício consciente', async (t) => {
  const { start, active, act, advance } = await fixture(t);
  assert.throws(() => parseFocusCommand({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: null, label: 'x', focusMinutes: 25, breakMinutes: 5, pomodoro: { ...pomodoro, cyclesBeforeLong: 1 } }), code('VALIDATION_ERROR'));
  await start({ pomodoro });
  let e = await active();
  assert.deepEqual(e.pomodoro, pomodoro);
  assert.deepEqual([e.cyclesCompleted, e.nextBreak], [0, 'short_break']);
  advance(15);
  await act({ type: 'focus.heartbeat' });
  advance(10);
  await act({ type: 'focus.transition', to: 'short_break', note: '' });
  advance(5);
  await act({ type: 'focus.transition', to: 'focus', note: '' });
  e = await active();
  assert.deepEqual([e.cyclesCompleted, e.nextBreak], [1, 'long_break'], 'depois de 2 ciclos a pausa é longa');
  // Reiniciar o ciclo: o tempo decorrido vira "fora da medição" quando a pessoa decide não contá-lo.
  advance(10);
  await act({ type: 'focus.transition', to: 'focus', note: '', restart: { keepElapsed: false } });
  e = await active();
  assert.equal(e.totals.unmeasuredSeconds, 600);
  assert.equal(e.current, 'focus');
  advance(3);
  await act({ type: 'focus.transition', to: 'focus', note: '', restart: { keepElapsed: true } });
  e = await active();
  assert.equal(e.totals.focusSeconds, 25 * 60 + 3 * 60);
  await assert.rejects(act({ type: 'focus.transition', to: 'short_break', note: '', restart: { keepElapsed: true } }), code('VALIDATION_ERROR'));
  assert.deepEqual(cycleInfo([], null), { cyclesCompleted: 0, nextBreak: 'short_break' });
});

test('FOC-05: lacuna contada como pausa, sem justificativa; trecho corrigido depois com rastro', async (t) => {
  const { start, active, act, advance, run, query } = await fixture(t);
  await start();
  advance(30); // 30 min sem sinal (> 20 de tolerância)
  assert.ok((await active()).gapSeconds > 0);
  await assert.rejects(act({ type: 'focus.transition', to: 'short_break', note: '' }), code('INVALID_STATE'));
  await act({ type: 'focus.confirmGap', countedMinutes: 10, note: '', classify: 'break' });
  const e = await active();
  assert.deepEqual([e.totals.focusSeconds, e.totals.breakSeconds, e.totals.unmeasuredSeconds], [0, 600, 1200]);
  advance(5);
  await act({ type: 'focus.heartbeat' });
  const finished = await act({ type: 'focus.finish' });
  // Corrigir depois: o primeiro trecho de pausa era, na verdade, interrupção. A duração não muda.
  const done = await query<FocusExecution>({ view: 'execution', id: finished.receipt.entityId });
  const index = done.segments.findIndex((s) => s.kind === 'short_break');
  await run({ type: 'focus.reclassify', scope: 'pessoal', executionId: done.id, expectedVersion: done.version, segmentIndex: index, to: 'interruption', note: 'Atendi visita' });
  const fixed = await query<FocusExecution>({ view: 'execution', id: done.id });
  assert.equal(fixed.totals.interruptionSeconds, 600);
  assert.equal(fixed.version, done.version + 1);
  await assert.rejects(run({ type: 'focus.reclassify', scope: 'pessoal', executionId: done.id, expectedVersion: done.version, segmentIndex: 99, to: 'focus', note: '' }), code('VERSION_CONFLICT'));
  // Domínio puro: trecho confirmado como pausa nunca vira foco.
  const s: StoredSegment[] = [{ kind: 'focus', startedAt: '2030-02-15T09:00:00.000Z', endedAt: null, note: '' }];
  const out = confirmGap(s, '2030-02-15T09:05:00.000Z', '2030-02-15T09:40:00.000Z', 10, '', 'break');
  assert.deepEqual(out.map((x) => x.kind), ['focus', 'short_break', 'unmeasured', 'focus']);
  void switchSegment;
});

test('FOC-06: sessão que cruza a meia-noite é dividida nos dias civis; filtros por tarefa e projeto', async (t) => {
  assert.deepEqual(splitByCivilDay('2030-02-15T22:30:00.000Z', '2030-02-15T23:30:00.000Z', 'Europe/Madrid'), [
    { date: '2030-02-15', seconds: 1800 },
    { date: '2030-02-16', seconds: 1800 },
  ]);
  assert.deepEqual(splitByCivilDay('2030-02-15T10:00:00.000Z', '2030-02-15T11:00:00.000Z', 'Europe/Madrid'), [{ date: '2030-02-15', seconds: 3600 }]);
  const { run, start, act, advance, query, setNow } = await fixture(t);
  const project = (await run({ type: 'project.create', scope: 'profissional', name: '[Fictício] Projeto Alfa' })).receipt.entityId;
  const task = (await run({ type: 'task.create', scope: 'profissional', title: '[Fictício] Revisar contrato', projectId: project, dueDate: '2030-03-01', estimateMinutes: 90 })).receipt.entityId;
  setNow('2030-02-15T22:30:00Z');
  await start({ scope: 'profissional', activity: 'task', taskId: task, label: '' });
  const act2 = async (patch: Record<string, unknown>) => {
    const e = (await query<FocusActive>({ view: 'active' }, 'profissional')).execution!;
    return run({ scope: 'profissional', executionId: e.id, expectedVersion: e.version, ...patch });
  };
  void act;
  for (let i = 0; i < 4; i += 1) {
    advance(15);
    await act2({ type: 'focus.heartbeat' });
  }
  await act2({ type: 'focus.finish' }); // 23:30Z = 00:30 local, 60 min
  const report = await query<FocusReport>({ view: 'report', from: '2030-02-15', to: '2030-02-16' }, 'profissional');
  assert.deepEqual(report.days.map((d) => [d.date, d.focusSeconds, d.executions]), [['2030-02-15', 1800, 1], ['2030-02-16', 1800, 1]]);
  assert.equal(report.totals.focusSeconds, 3600, 'sem contagem dupla');
  assert.deepEqual(report.byTask.map((x) => [x.taskId, x.focusSeconds, x.estimateMinutes]), [[task, 3600, 90]]);
  assert.deepEqual(report.byProject, [{ projectId: project, focusSeconds: 3600 }]);
  const onlyOne = await query<FocusReport>({ view: 'report', from: '2030-02-16', to: '2030-02-16', projectId: project }, 'profissional');
  assert.equal(onlyOne.totals.focusSeconds, 1800);
  const none = await query<FocusReport>({ view: 'report', from: '2030-02-15', to: '2030-02-16', activity: 'leisure' }, 'profissional');
  assert.equal(none.executions.length, 0);
});

test('FOC-06: tempo manual entra no dia informado; futuro é recusado', async (t) => {
  const { run, query } = await fixture(t);
  await run({ type: 'focus.record', scope: 'pessoal', activity: 'free', taskId: null, label: '[Fictício] Leitura', date: '2030-02-14', minutes: 45, note: '' });
  await assert.rejects(run({ type: 'focus.record', scope: 'pessoal', activity: 'free', taskId: null, label: 'x', date: '2030-02-16', minutes: 10, note: '' }), code('VALIDATION_ERROR'));
  const report = await query<FocusReport>({ view: 'report', from: '2030-02-14', to: '2030-02-15' });
  assert.deepEqual(report.days.map((d) => d.focusSeconds), [2700, 0]);
  assert.equal(report.executions[0].manual, true);
});

test('FOC-03/04: finalizar com avanço; falha da conclusão complementar preserva o tempo trabalhado', async (t) => {
  const { store, owner, run, start, active, act, advance, query } = await fixture(t);
  const taskOf = async (id: string) => (await store.getState(owner, 'pessoal')).tasks.find((x) => x.id === id)!;
  const task = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Declarar imposto', dueDate: '2030-03-01' })).receipt.entityId;
  await start({ activity: 'task', taskId: task, label: '' });
  advance(10);
  await act({ type: 'focus.heartbeat' });
  // Versão da tarefa desatualizada de propósito: a conclusão falha, o foco não.
  const result = await act({ type: 'focus.finish', completeTask: { expectedVersion: 999, note: 'Pronto' } });
  const saved = await query<FocusExecution>({ view: 'execution', id: result.receipt.entityId });
  assert.equal(saved.status, 'finished');
  assert.notEqual((await taskOf(task)).status, 'completed', 'a conclusão falhou, a tarefa segue aberta');
  const report = await query<FocusReport>({ view: 'report', from: '2030-02-15', to: '2030-02-15' });
  assert.equal(report.totals.focusSeconds, 600, 'o fato temporal foi salvo');
  assert.equal(report.byTask[0].taskId, task);
  assert.equal((await query<FocusActive>({ view: 'active' })).execution, null);
  // Finalizar registrando avanço (sem concluir) com a versão correta.
  advance(1);
  await start({ activity: 'task', taskId: task, label: '' });
  advance(5);
  await act({ type: 'focus.heartbeat' });
  await act({ type: 'focus.finish', recordProgress: { expectedVersion: (await taskOf(task)).version, note: 'Fiz a primeira parte' } });
  assert.notEqual((await taskOf(task)).status, 'completed', 'avanço não conclui');
  assert.throws(() => parseFocusCommand({ type: 'focus.finish', scope: 'pessoal', executionId: randomUUID(), expectedVersion: 1, completeTask: { expectedVersion: 1, note: '' }, recordProgress: { expectedVersion: 1, note: '' } }), code('VALIDATION_ERROR'));
  void active;
});

test('EST-15: um só cronômetro por pessoa; trocar de estudo para trabalho preserva o tempo estudado', async (t) => {
  const { run, query, advance, start } = await fixture(t);
  const study = await run({ type: 'studySession.start', scope: 'pessoal', subjectId: null, taskId: null, blockId: null, referenceId: null, topic: '[Fictício] Direito administrativo' });
  advance(10);
  await assert.rejects(start(), code('INVALID_STATE'), 'sem troca explícita, estudo e foco não coexistem');
  const active = await query<FocusActive & { study?: { id: string; version: number } | null }>({ view: 'active' }, 'profissional');
  assert.equal(active.studySession, true);
  assert.equal(active.study?.id, study.receipt.entityId);
  await run({
    type: 'focus.start', scope: 'profissional', activity: 'free', taskId: null, label: '[Fictício] Reunião de planejamento', focusMinutes: 25, breakMinutes: 5,
    endStudy: { sessionId: active.study!.id, expectedVersion: active.study!.version, note: '' },
  });
  const after = await query<FocusActive>({ view: 'active' }, 'profissional');
  assert.equal(after.execution?.label, '[Fictício] Reunião de planejamento');
  assert.equal(after.studySession, false, 'o estudo foi finalizado, não perdido');
});
