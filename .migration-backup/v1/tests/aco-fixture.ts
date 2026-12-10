// Apoio dos testes ACO/CEN/CAL: aplica as migrações 045/046 num banco temporário sem registrá-las em store.ts
// (o coordenador registra na integração). Dados fictícios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import type { TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, FollowupCheckRecord, Scope } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

const withoutVersionBump = (sql: string) => sql.replace(/UPDATE schema_version[^;]*;/g, '');

export async function acoFixture(t: TestContext, start = '2026-12-03T10:00:00Z', prefix = 'imperador-aco-') {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  let now = new Date(start);
  const clock = () => now;
  // 1) cria o schema registrado; 2) aplica as migrações novas; 3) reabre.
  const first = await createStore({ dataDir: dir, clock });
  await first.close();
  const raw = new PGlite(join(dir, 'postgres'));
  // Todas as migrações ainda não registradas em store.ts (043+), em ordem; o coordenador as registra na integração.
  const pending = (await readdir(new URL('../database/', import.meta.url))).filter((name) => /^0(4[3-9]|5[0-9])_.*.sql$/.test(name)).sort();
  const registered = ((await raw.query('SELECT version FROM schema_version')).rows[0] as { version: number }).version;
  for (const file of pending.filter((name) => Number(name.slice(0, 3)) > registered))
    await raw.exec(withoutVersionBump(await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8')));
  await raw.close();
  const store = await createStore({ dataDir: dir, clock });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(dir).startsWith(resolve(tmpdir()) + sep) && basename(dir).startsWith(prefix));
    await rm(dir, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: unknown, operationId = randomUUID()) =>
    store.execute(owner, { operationId, command: command as Command });
  const state = (scope: Scope = 'pessoal') => store.getState(owner, scope);
  const checks = async (followupId: string) =>
    (await store.queryPlanning(owner, 'pessoal', { kind: 'followupChecks', followupId })) as FollowupCheckRecord[];
  // Política fixa e sem dias de descanso: os testes não dependem do fuso da máquina.
  await run({
    type: 'schedulingPolicy.save',
    scope: 'pessoal',
    expectedVersion: 0,
    policy: {
      timezone: 'Europe/Madrid',
      restDays: [],
      planningStart: '08:00',
      planningEnd: '22:00',
      workWindowStart: '12:00',
      workWindowEnd: '20:00',
      workMinutes: 120,
      breakMinutes: 0,
      restDayExceptions: [],
    },
  });
  return {
    store,
    checks,
    owner,
    run,
    state,
    setNow: (value: string) => {
      now = new Date(value);
    },
  };
}
