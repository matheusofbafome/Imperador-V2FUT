// Item 4 — Saúde: séries com lacunas explícitas, sem diagnóstico; só âmbito pessoal (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test from 'node:test';
import type { Command, HealthCheckin, HealthSeries } from '@imperador/contracts';
import { DomainError, healthSeries, parseHealthCommand } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const checkin = (patch: Partial<HealthCheckin>): HealthCheckin => ({
  id: randomUUID(), scope: 'pessoal', date: '2030-02-10', mood: null, energy: null, sleepMinutes: null, trainingMinutes: null, note: '', recordedAt: '2030-02-10T08:00:00.000Z', version: 1, ...patch,
});

test('série diária: último valor por campo, ausência é null (nunca zero)', () => {
  const s = healthSeries({
    from: '2030-02-10',
    to: '2030-02-13',
    checkins: [
      checkin({ sleepMinutes: 420, energy: 3 }),
      checkin({ energy: 4, recordedAt: '2030-02-10T20:00:00.000Z' }),
      checkin({ date: '2030-02-12', trainingMinutes: 0, mood: 'good' }),
    ],
    routine: new Map([['2030-02-11', { done: 0, planned: 2 }]]),
  });
  assert.deepEqual(s.sleepHours, [7, null, null, null], 'campo vazio posterior não apaga o anterior');
  assert.deepEqual(s.energy, [4, null, null, null]);
  assert.deepEqual(s.trainingMinutes, [null, null, 0, null], 'zero informado continua zero');
  assert.deepEqual(s.mood, [null, null, 4, null]);
  assert.deepEqual(s.routineDone, [null, 0, null, null]);
  assert.deepEqual(s.routinePlanned, [null, 2, null, null]);
  assert.equal(s.recordedDays, 2);
  assert.ok(!Object.keys(s).some((k) => /score|diagn|risk|alert/i.test(k)));
});

test('parser: pessoal apenas, sono em minutos precisos, ao menos um campo', () => {
  const base = { type: 'healthCheckin.create', scope: 'pessoal', date: '2030-02-10', mood: null, energy: 3, sleepMinutes: null, trainingMinutes: null, note: '' };
  assert.ok(parseHealthCommand(base));
  assert.throws(() => parseHealthCommand({ ...base, scope: 'profissional' }), code('VALIDATION_ERROR'));
  assert.ok(parseHealthCommand({ ...base, sleepMinutes: 427 }), 'sono preciso (7h07) é aceito');
  assert.throws(() => parseHealthCommand({ ...base, sleepMinutes: 1441 }), code('VALIDATION_ERROR'));
  assert.throws(() => parseHealthCommand({ ...base, energy: 6 }), code('VALIDATION_ERROR'));
  assert.throws(() => parseHealthCommand({ ...base, energy: null }), code('VALIDATION_ERROR'));
  assert.throws(() => parseHealthCommand({ ...base, mood: 'sad' }), code('VALIDATION_ERROR'));
});

test('fluxo no store: registrar, editar, remover; série com Rotina; futuro e profissional recusados', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-health-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-02-15T10:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-health-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
  const query = <T>(input: Record<string, unknown>, scope: 'pessoal' | 'profissional' = 'pessoal') => store.queryHealth(owner, scope, input) as Promise<T>;
  const entry = (date: string, patch: Record<string, unknown> = {}) =>
    ({ type: 'healthCheckin.create', scope: 'pessoal', date, mood: null, energy: null, sleepMinutes: 450, trainingMinutes: null, note: '', ...patch }) as Command;
  const a = (await run(entry('2030-02-13'))).receipt.entityId;
  await run(entry('2030-02-15', { energy: 2 }));
  await assert.rejects(run(entry('2030-02-16')), code('VALIDATION_ERROR'));
  await run({ type: 'healthCheckin.update', scope: 'pessoal', checkinId: a, expectedVersion: 1, date: '2030-02-13', mood: 'neutral', energy: null, sleepMinutes: 480, trainingMinutes: 30, note: '' });
  await assert.rejects(run({ type: 'healthCheckin.delete', scope: 'pessoal', checkinId: a, expectedVersion: 1 }), code('VERSION_CONFLICT'));
  await run({
    type: 'routine.create', scope: 'pessoal', title: '[Fictício] Alongar', kind: 'habit', steps: [], minutes: 10, time: null,
    recurrence: { startDate: '2030-02-11', untilDate: null, excludedDates: [], weekly: { interval: 1, weekdays: [1, 2, 3, 4, 5] }, monthly: null },
    quantityUnit: null, quantityTarget: null,
  });
  const s = await query<HealthSeries>({ view: 'series', from: '2030-02-12', to: '2030-02-16' });
  assert.deepEqual(s.sleepHours, [null, 8, null, 7.5, null]);
  assert.deepEqual(s.trainingMinutes, [null, 30, null, null, null]);
  assert.deepEqual(s.routinePlanned, [1, 1, 1, 1, null], 'sábado é descanso; futuro não entra');
  assert.deepEqual(s.routineDone, [0, 0, 0, 0, null]);
  await run({ type: 'healthCheckin.delete', scope: 'pessoal', checkinId: a, expectedVersion: 2 });
  assert.equal((await query<HealthCheckin[]>({ view: 'checkins' })).length, 1);
  await assert.rejects(query({ view: 'series' }, 'profissional'), code('VALIDATION_ERROR'));
});
