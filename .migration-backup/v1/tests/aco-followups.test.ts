// ACO-01..04 (dados fictícios, banco temporário): intervalos livres, modos, ações na checagem, datas reais.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DomainError, nextFollowupCheck, parseCommandRequest } from '@imperador/domain';
import { acoFixture } from './aco-fixture';

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;

test('domínio: intervalos livres e modos (fixa não desloca; após contato conta do contato; data única encerra)', () => {
  const anchor = { date: '2026-12-01', time: null };
  const now = { date: '2026-12-03', time: '11:00' };
  assert.deepEqual(nextFollowupCheck({ mode: 'fixed', unit: 'weeks', value: 1, anchor, now }), { date: '2026-12-08', time: null });
  assert.deepEqual(nextFollowupCheck({ mode: 'after_contact', unit: 'weeks', value: 1, anchor, now }), { date: '2026-12-10', time: null });
  assert.equal(nextFollowupCheck({ mode: 'date', unit: 'days', value: 1, anchor, now }), null);
  // Atraso longo não gera fila retroativa: a próxima é a primeira ocorrência da série depois de hoje.
  assert.deepEqual(nextFollowupCheck({ mode: 'fixed', unit: 'days', value: 3, anchor: { date: '2026-01-01', time: null }, now })!.date, '2026-12-06');
  // Meses contam a partir da âncora (sem deriva do dia 31).
  assert.equal(nextFollowupCheck({ mode: 'fixed', unit: 'months', value: 1, anchor: { date: '2026-01-31', time: null }, now: { date: '2026-02-10', time: null } })!.date, '2026-02-28');
  assert.equal(nextFollowupCheck({ mode: 'fixed', unit: 'months', value: 1, anchor: { date: '2026-01-31', time: null }, now: { date: '2026-03-01', time: null } })!.date, '2026-03-31');
  assert.deepEqual(nextFollowupCheck({ mode: 'after_contact', unit: 'hours', value: 3, anchor, now }), { date: '2026-12-03', time: '14:00' });
});

test('parser: aceita qualquer intervalo, recusa unidade/valor inválidos e campos desconhecidos', () => {
  const base = { type: 'followup.create', scope: 'pessoal', title: '[Fictício] Retorno', projectId: null, nextCheckDate: '2026-12-04', externalDueDate: null };
  const ok = (extra: Record<string, unknown>) =>
    parseCommandRequest({ operationId: '11111111-1111-4111-8111-111111111111', command: { ...base, ...extra } }).command;
  assert.equal((ok({ intervalDays: 4 }) as { intervalDays: number }).intervalDays, 4);
  const weeks = ok({ intervalUnit: 'weeks', intervalValue: 2 }) as { intervalDays: number; intervalUnit: string };
  assert.equal(weeks.intervalDays, 14);
  assert.equal(weeks.intervalUnit, 'weeks');
  assert.throws(() => ok({ intervalDays: 0 }), code('VALIDATION_ERROR'));
  assert.throws(() => ok({ intervalUnit: 'years', intervalValue: 1 }), code('VALIDATION_ERROR'));
  assert.throws(() => ok({ intervalDays: 3, recurrenceMode: 'cron' }), code('VALIDATION_ERROR'));
  assert.throws(() => ok({ intervalDays: 3, surprise: true }), code('VALIDATION_ERROR'));
  assert.throws(() => ok({ intervalDays: 3, nextCheckTime: '25:00' }), code('VALIDATION_ERROR'));
});

async function setup(t: import('node:test').TestContext, extra: Record<string, unknown> = {}, start?: string) {
  const f = await acoFixture(t, start);
  const create = async (over: Record<string, unknown> = {}) =>
    (
      await f.run({
        type: 'followup.create',
        scope: 'pessoal',
        title: '[Fictício] Resposta do orçamento',
        projectId: null,
        intervalUnit: 'weeks',
        intervalValue: 1,
        recurrenceMode: 'after_contact',
        nextCheckDate: '2026-12-01',
        externalDueDate: null,
        ...extra,
        ...over,
      })
    ).receipt.entityId;
  const rule = async (id: string) => (await f.state()).followups.find((x) => x.id === id)!;
  const openTask = async (id: string) => {
    const r = await rule(id);
    return r.activeTaskId ? (await f.state()).tasks.find((x) => x.id === r.activeTaskId)! : null;
  };
  const check = async (id: string, action: string, more: Record<string, unknown> = {}) => {
    const r = await rule(id);
    return f.run({ type: 'followup.check', scope: 'pessoal', followupId: id, expectedVersion: r.version, action, note: '', until: null, untilTime: null, ...more });
  };
  return { ...f, create, rule, openTask, check };
}

test('ACO-01/02: série fixa não desloca por atraso; após o contato conta do contato', async (t) => {
  const s = await setup(t);
  const fixed = await s.create({ recurrenceMode: 'fixed', title: '[Fictício] Série fixa' });
  const after = await s.create({ recurrenceMode: 'after_contact', title: '[Fictício] Após contato' });
  await s.store.reconcile();
  assert.ok(await s.openTask(fixed), 'checagem gerada para a data prevista passada');
  assert.equal((await s.openTask(fixed))!.dueDate, '2026-12-03');
  await s.check(fixed, 'verified');
  await s.check(after, 'verified');
  assert.equal((await s.rule(fixed)).nextCheckDate, '2026-12-08', 'âncora 01/12 + 1 semana, sem deslocar');
  assert.equal((await s.rule(after)).nextCheckDate, '2026-12-10', 'hoje + 1 semana');
  assert.equal((await s.rule(fixed)).lastCheckedDate, '2026-12-03');
  assert.equal((await s.rule(fixed)).intervalUnit, 'weeks');
});

test('ACO-04: atraso grande gera uma única checagem, com a data originalmente prevista preservada', async (t) => {
  const s = await setup(t);
  const id = await s.create({ intervalUnit: 'days', intervalValue: 1, recurrenceMode: 'fixed', nextCheckDate: '2026-06-01' });
  await s.store.reconcile();
  await s.store.reconcile();
  const tasks = (await s.state()).tasks.filter((x) => x.followupId === id);
  assert.equal(tasks.length, 1);
  await s.check(id, 'verified');
  const next = (await s.rule(id)).nextCheckDate;
  assert.equal(next, '2026-12-04', 'próximo dia da série depois de hoje, sem 185 checagens retroativas');
  const log = await s.checks(id);
  assert.equal(log[0].scheduledDate, '2026-06-01');
  assert.equal(log[0].actualDate, '2026-12-03');
});

test('ACO-03: lembrar depois, adiar, pular, ainda aguardando, pausar e resolver direto na checagem', async (t) => {
  const s = await setup(t);
  const id = await s.create({ recurrenceMode: 'fixed', nextCheckDate: '2026-12-03', intervalUnit: 'days', intervalValue: 5 });
  await s.store.reconcile();
  const task = (await s.openTask(id))!;
  await s.check(id, 'remind_later');
  assert.equal((await s.openTask(id))!.dueDate, '2026-12-04', 'lembrar depois = amanhã por padrão');
  assert.equal((await s.rule(id)).nextCheckDate, '2026-12-03', 'a série não é deslocada');
  await assert.rejects(s.check(id, 'postpone'), code('VALIDATION_ERROR'));
  await s.check(id, 'postpone', { until: '2026-12-10', untilTime: '09:30' });
  const moved = (await s.openTask(id))!;
  assert.equal(moved.id, task.id);
  assert.equal(moved.dueDate, '2026-12-10');
  assert.equal(moved.dueTime, '09:30');
  await assert.rejects(s.check(id, 'postpone', { until: '2026-11-01' }), code('VALIDATION_ERROR'));
  await s.check(id, 'skip', { note: 'Não faz mais sentido hoje.' });
  assert.equal(await s.openTask(id), null);
  assert.equal((await s.rule(id)).status, 'active', 'pular não pausa a série');
  assert.equal((await s.rule(id)).nextCheckDate, '2026-12-08');
  assert.equal((await s.state()).tasks.find((x) => x.id === task.id)!.status, 'cancelled');
  await s.check(id, 'waiting');
  assert.equal((await s.rule(id)).status, 'active');
  await s.check(id, 'pause', { note: 'Aguardando férias do contato.' });
  assert.equal((await s.rule(id)).status, 'paused');
  assert.equal((await s.rule(id)).pausedReason, 'Aguardando férias do contato.');
  await assert.rejects(s.check(id, 'verified'), code('INVALID_STATE'));
  await s.check(id, 'resolve');
  const done = await s.rule(id);
  assert.equal(done.status, 'resolved');
  assert.equal(done.resolvedDate, '2026-12-03');
  const log = await s.checks(id);
  assert.deepEqual(log.map((x) => x.action).sort(), ['pause', 'postpone', 'remind_later', 'resolve', 'skip', 'waiting']);
});

test('ACO-03: resolver com checagem aberta fecha a tarefa; cancelar a checagem não pausa em silêncio sem motivo', async (t) => {
  const s = await setup(t);
  const id = await s.create({ nextCheckDate: '2026-12-03' });
  await s.store.reconcile();
  const task = (await s.openTask(id))!;
  await s.check(id, 'resolve', { note: 'Recebi a resposta.' });
  assert.equal((await s.state()).tasks.find((x) => x.id === task.id)!.status, 'completed');
  assert.equal((await s.rule(id)).status, 'resolved');
  // Exclusão da checagem continua pausando, mas agora com motivo visível.
  const other = await s.create({ nextCheckDate: '2026-12-03', title: '[Fictício] Outro' });
  await s.store.reconcile();
  const t2 = (await s.openTask(other))!;
  await s.run({ type: 'task.delete', scope: 'pessoal', taskId: t2.id, expectedVersion: t2.version });
  const paused = await s.rule(other);
  assert.equal(paused.status, 'paused');
  assert.match(paused.pausedReason ?? '', /excluída ou cancelada/);
});

test('ACO-02: data específica encerra ao verificar; "ainda aguardando" exige nova data', async (t) => {
  const s = await setup(t);
  const id = await s.create({ recurrenceMode: 'date', intervalUnit: 'days', intervalValue: 1, nextCheckDate: '2026-12-03' });
  await s.store.reconcile();
  await assert.rejects(s.check(id, 'waiting'), code('VALIDATION_ERROR'));
  await s.check(id, 'waiting', { until: '2026-12-20' });
  const r = await s.rule(id);
  assert.equal(r.nextCheckDate, '2026-12-20');
  assert.equal(r.status, 'active');
  s.setNow('2026-12-20T10:00:00Z');
  await s.store.reconcile();
  await s.check(id, 'verified');
  assert.equal((await s.rule(id)).status, 'resolved');
  assert.equal((await s.rule(id)).resolvedDate, '2026-12-20');
});

test('ACO-01: horas com horário; só gera a checagem quando o horário chega', async (t) => {
  const s = await setup(t, {}, '2026-12-03T08:00:00Z');
  const id = await s.create({ intervalUnit: 'hours', intervalValue: 3, recurrenceMode: 'after_contact', nextCheckDate: '2026-12-03', nextCheckTime: '12:00' });
  await s.store.reconcile();
  assert.equal(await s.openTask(id), null, '09:00 em Madrid: ainda não é 12:00');
  s.setNow('2026-12-03T11:30:00Z');
  await s.store.reconcile();
  const task = (await s.openTask(id))!;
  assert.equal(task.dueTime, '12:00');
  await s.check(id, 'verified');
  const r = await s.rule(id);
  assert.equal(r.nextCheckDate, '2026-12-03');
  assert.equal(r.nextCheckTime, '15:30', '12:30 em Madrid + 3 horas');
});

test('compatibilidade: comando antigo (só intervalDays) continua valendo e preserva a configuração salva', async (t) => {
  const s = await setup(t);
  const id = await s.create({ intervalUnit: 'weeks', intervalValue: 2, recurrenceMode: 'fixed', nextCheckDate: '2026-12-10' });
  const r = await s.rule(id);
  assert.equal(r.intervalDays, 14);
  await s.run({ type: 'followup.update', scope: 'pessoal', followupId: id, expectedVersion: r.version, title: r.title, projectId: null, intervalDays: r.intervalDays, nextCheckDate: r.nextCheckDate, externalDueDate: null, status: 'active' });
  const kept = await s.rule(id);
  assert.equal(kept.intervalUnit, 'weeks');
  assert.equal(kept.recurrenceMode, 'fixed');
  await s.run({ type: 'followup.update', scope: 'pessoal', followupId: id, expectedVersion: kept.version, title: r.title, projectId: null, intervalDays: 4, nextCheckDate: r.nextCheckDate, externalDueDate: null, status: 'active' });
  const changed = await s.rule(id);
  assert.equal(changed.intervalUnit, 'days');
  assert.equal(changed.intervalValue, 4);
  const legacy = (
    await s.run({ type: 'followup.create', scope: 'pessoal', title: '[Fictício] Legado', projectId: null, intervalDays: 3, nextCheckDate: '2026-12-09', externalDueDate: null })
  ).receipt.entityId;
  assert.equal((await s.rule(legacy)).recurrenceMode, 'after_contact');
});

test('ACO-05: a checagem aberta avisa pelo prazo da própria tarefa (aviso task_due), sem duplicar e sem tipo novo', async (t) => {
  const s = await setup(t);
  const id = await s.create({ nextCheckDate: '2026-12-03' });
  await s.store.reconcile();
  const task = (await s.openTask(id))!;
  const first = await s.store.generateNotices(new Date('2026-12-03T10:00:00Z'));
  assert.ok(first.created >= 1);
  assert.equal((await s.store.generateNotices(new Date('2026-12-03T10:00:00Z'))).created, 0);
  const list = await s.store.queryNotices(s.owner, 'pessoal', {});
  const notice = list.items.find((n) => n.sourceId === task.id);
  assert.ok(notice, 'o aviso aponta para a tarefa da checagem');
  assert.equal(notice!.kind, 'task_due');
  assert.equal(notice!.link, `/tarefas/${task.id}`);
});
