// Fixture compartilhada dos testes TAR-07/08/09 (dados fictícios, banco temporário).
// Enquanto o coordenador não registra 036/037 em store.ts, aplica as migrações aqui; depois é no-op.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { Command, Task, TaskPlan } from '@imperador/contracts';
import type { TaskDepthCommand } from '../packages/contracts/src/task-depth';
import { createStore } from '../apps/api/src/store';

export const scope = 'pessoal' as const;
/** Migrações 036+ ainda não registradas em store.ts (o coordenador registra na integração). */
async function pendingMigrations(): Promise<string[]> {
  const store = await readFile(new URL('../apps/api/src/store.ts', import.meta.url), 'utf8');
  return (await readdir(new URL('../database/', import.meta.url)))
    .filter((name) => /^0(3[6-9]|[4-9][0-9])_.*[.]sql$/.test(name) && !store.includes(name))
    .sort();
}
/** Abre o store com as migrações 036/037 aplicadas (útil também para reaproveitar suítes antigas). */
export async function openStore(directory: string, clock: () => Date) {
  let store = await createStore({ dataDir: directory, clock });
  const pending = await pendingMigrations();
  if (pending.length) {
    await store.close();
    const db = await PGlite.create(join(directory, 'postgres'), { relaxedDurability: false });
    const applied = await db.query<{ name: string | null }>("SELECT to_regclass('public.task_recurrences')::text AS name");
    if (!applied.rows[0].name) {
      for (const file of pending)
        await db.exec(await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8'));
      // O store atual só reconhece até a versão registrada; volta o marcador até o coordenador integrar.
      await db.exec('UPDATE schema_version SET version = 35 WHERE singleton = true');
    }
    await db.close();
    store = await createStore({ dataDir: directory, clock });
  }
  return store;
}
export async function fixture(startAt = '2026-12-03T10:00:00Z') {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-tar0709-'));
  let now = new Date(startAt);
  const clock = () => now;
  const store = await openStore(directory, clock);
  const owner = store.owner.id;
  const run = (command: Command | TaskDepthCommand, operationId: string = randomUUID()) =>
    store.execute(owner, { operationId, command });
  const state = () => store.getState(owner, scope);
  const task = async (id: string): Promise<Task> => (await state()).tasks.find((item) => item.id === id)!;
  const create = async (title: string, dueDate: string | null = null, projectId: string | null = null) =>
    (await run({ type: 'task.create', scope, title, projectId, dueDate })).receipt.entityId;
  const configure = async (id: string, patch: Partial<TaskPlan>) => {
    const row = await task(id);
    return run({
      type: 'task.configure',
      scope,
      taskId: id,
      expectedVersion: row.version,
      priority: row.priority,
      dueDate: row.dueDate,
      estimateMinutes: row.estimateMinutes,
      parentTaskId: row.parentTaskId,
      dependencyIds: row.dependencyIds,
      ...patch,
    });
  };
  const complete = async (id: string) =>
    run({
      type: 'task.progress',
      scope,
      taskId: id,
      expectedVersion: (await task(id)).version,
      kind: 'complete',
      note: 'Registro sintético.',
    });
  const project = async (name = 'Projeto fictício') =>
    (await run({ type: 'project.create', scope, name, outcome: 'Resultado fictício do projeto.' })).receipt.entityId;
  const close = async () => {
    await store.close();
    const absolute = await realpath(directory);
    assert.equal(dirname(absolute), root);
    assert.equal(resolve(directory), absolute);
    await rm(absolute, { recursive: true, force: true });
  };
  return {
    store,
    owner,
    directory,
    run,
    state,
    task,
    create,
    configure,
    complete,
    project,
    close,
    setNow: (value: string) => {
      now = new Date(value);
    },
  };
}
export const code = (expected: string) => (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === expected;
