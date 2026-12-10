// Item 4 — Pomodoro / Lazer: execução única, segmentos medidos, lacuna sem sinal e relatório (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type { Command, FocusActive, FocusExecution, FocusReport } from '@imperador/contracts';
import { DomainError, confirmGap, focusGapSeconds, focusSegments, focusTotals, parseFocusCommand, switchSegment, type StoredSegment } from '@imperador/domain';
import { rotFocStore } from './rot-foc-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const at = (minutes: number) => new Date(Date.parse('2030-02-15T09:00:00Z') + minutes * 60_000).toISOString();

test('segmentos: foco, pausa e interrupção separados; lacuna nunca vira foco sem confirmação', () => {
  let s: StoredSegment[] = [{ kind: 'focus', startedAt: at(0), endedAt: null, note: '' }];
  s = switchSegment(s, at(25), 'short_break');
  s = switchSegment(s, at(30), 'focus');
  // Último sinal aos 32 min; agora 60 → 28 min sem sinal (tolerância de 20 min, Rodada 3).
  assert.equal(focusGapSeconds(at(32), at(33)), 0);
  assert.equal(focusGapSeconds(at(32), at(52)), 0, '20 min ainda é tolerado');
  assert.equal(focusGapSeconds(at(32), at(60)), 28 * 60);
  const pending = focusTotals(focusSegments(s, at(32), at(60)));
  assert.deepEqual(pending, { focusSeconds: 27 * 60, breakSeconds: 300, interruptionSeconds: 0, leisureSeconds: 0, unmeasuredSeconds: 0 }, 'conta só até o último sinal');
  const confirmed = confirmGap(s, at(32), at(60), 3, 'Continuei lendo');
  const totals = focusTotals(focusSegments(confirmed, at(68), at(70)));
  assert.deepEqual(totals, { focusSeconds: (25 + 5 + 10) * 60, breakSeconds: 300, interruptionSeconds: 0, leisureSeconds: 0, unmeasuredSeconds: 25 * 60 });
  assert.throws(() => confirmGap(s, at(32), at(60), 29, 'excesso'), code('VALIDATION_ERROR'));
  assert.ok(parseFocusCommand({ type: 'focus.confirmGap', scope: 'pessoal', executionId: randomUUID(), expectedVersion: 1, countedMinutes: 3, note: '' }), 'FOC-05: sem justificativa obrigatória');
  assert.throws(() => parseFocusCommand({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: randomUUID(), label: 'x', focusMinutes: 25, breakMinutes: 5 }), code('VALIDATION_ERROR'));
  assert.throws(() => parseFocusCommand({ type: 'focus.start', scope: 'pessoal', activity: 'leisure', taskId: null, label: '', focusMinutes: 25, breakMinutes: 5 }), code('VALIDATION_ERROR'));
});

async function fixture(t: TestContext) {
  let now = Date.parse('2030-02-15T09:00:00Z');
  const { store, owner } = await rotFocStore(t, 'focus', () => new Date(now));
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>, scope: 'pessoal' | 'profissional' = 'pessoal') => store.queryFocus(owner, scope, input) as Promise<T>;
  const advance = (minutes: number) => {
    now += minutes * 60_000;
  };
  return { store, owner, run, query, advance };
}
const start = (scope: 'pessoal' | 'profissional', activity: 'task' | 'free' | 'leisure', taskId: string | null = null, label = '[Fictício] Foco livre') =>
  ({ type: 'focus.start', scope, activity, taskId, label: activity === 'task' ? '' : label, focusMinutes: 25, breakMinutes: 5 }) as Command;

test('fluxo: uma execução por pessoa entre âmbitos, lacuna e relatório', async (t) => {
  const { run, query, advance } = await fixture(t);
  const task = (await run({ type: 'task.create', scope: 'profissional', title: '[Fictício] Relatório trimestral', dueDate: '2030-02-20' } as Command)).receipt.entityId;
  const started = await run(start('profissional', 'task', task));
  const id = started.receipt.entityId;
  // Outro âmbito só sabe que há algo rodando, sem conteúdo.
  const other = await query<FocusActive>({ view: 'active' }, 'pessoal');
  assert.equal(other.execution, null);
  assert.equal(other.otherScope, true);
  await assert.rejects(run(start('pessoal', 'leisure', null, '[Fictício] Caminhada no parque')), (e: unknown) => code('INVALID_STATE')(e) && /outro âmbito/.test((e as Error).message));
  const own = (await query<FocusActive>({ view: 'active' }, 'profissional')).execution!;
  assert.equal(own.label, '[Fictício] Relatório trimestral');
  assert.equal(own.current, 'focus');

  const exec = () => query<FocusExecution>({ view: 'execution', id }, 'profissional');
  const act = async (command: Record<string, unknown>) => run({ scope: 'profissional', executionId: id, expectedVersion: (await exec()).version, ...command } as Command);
  // The client signals every minute; here every 2 min (below the 20-min tolerance).
  const live = async (minutes: number, signal = act) => {
    for (let left = minutes; left > 0; left -= 2) {
      advance(Math.min(2, left));
      await signal({ type: 'focus.heartbeat' });
    }
  };
  await live(25);
  await act({ type: 'focus.transition', to: 'short_break', note: '' });
  await assert.rejects(act({ type: 'focus.transition', to: 'leisure', note: '' }), code('VALIDATION_ERROR'), 'lazer não entra em execução de foco');
  await live(5);
  await act({ type: 'focus.transition', to: 'focus', note: '' });
  await live(2);
  await act({ type: 'focus.transition', to: 'interruption', note: 'Ligação' });
  await live(3);
  await act({ type: 'focus.transition', to: 'focus', note: '' });
  // Sem sinal por 30 min (acima da tolerância de 20): nada continua sem confirmação.
  advance(30);
  const uncertain = await exec();
  assert.equal(uncertain.gapSeconds, 30 * 60);
  await assert.rejects(act({ type: 'focus.heartbeat' }), code('INVALID_STATE'));
  await assert.rejects(act({ type: 'focus.finish' }), code('INVALID_STATE'));
  await act({ type: 'focus.confirmGap', countedMinutes: 5, note: 'Segui no rascunho' });
  await live(10);
  await act({ type: 'focus.finish' });
  const done = await exec();
  assert.equal(done.status, 'finished');
  assert.deepEqual(done.totals, { focusSeconds: (25 + 2 + 5 + 10) * 60, breakSeconds: 5 * 60, interruptionSeconds: 3 * 60, leisureSeconds: 0, unmeasuredSeconds: 25 * 60 });

  // Lazer intencional no Pessoal, separado do foco.
  const leisure = (await run(start('pessoal', 'leisure', null, '[Fictício] Música'))).receipt.entityId;
  const leisureAct = async (command: Record<string, unknown>) =>
    run({ scope: 'pessoal', executionId: leisure, expectedVersion: (await query<FocusExecution>({ view: 'execution', id: leisure })).version, ...command } as Command);
  await live(30, leisureAct);
  const lv = (await query<FocusExecution>({ view: 'execution', id: leisure })).version;
  await run({ type: 'focus.finish', scope: 'pessoal', executionId: leisure, expectedVersion: lv });
  const report = await query<FocusReport>({ view: 'report' });
  assert.equal(report.totals.leisureSeconds, 30 * 60);
  assert.equal(report.totals.focusSeconds, 0, 'foco profissional não aparece no pessoal');
  assert.equal(report.days.at(-1)!.date, '2030-02-15');
  const pro = await query<FocusReport>({ view: 'report', from: '2030-02-15', to: '2030-02-15' }, 'profissional');
  assert.equal(pro.days[0].focusSeconds, 42 * 60);

  // Descartada não conta; versão antiga é recusada.
  const free = (await run(start('pessoal', 'free'))).receipt.entityId;
  await assert.rejects(run({ type: 'focus.heartbeat', scope: 'pessoal', executionId: free, expectedVersion: 9 }), code('VERSION_CONFLICT'));
  advance(10);
  await run({ type: 'focus.discard', scope: 'pessoal', executionId: free, expectedVersion: 1 });
  assert.equal((await query<FocusReport>({ view: 'report' })).executions.length, 1);
  assert.equal((await query<FocusActive>({ view: 'active' })).execution, null);
});
