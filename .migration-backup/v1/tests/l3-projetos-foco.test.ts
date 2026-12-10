// L3 (Rodada 3) — descarte em cascata, revisão tolerando pulsos de foco, tolerância de 20 min e
// descanso unificado nos Acompanhamentos. Banco PGlite em memória; dados [Fictício].
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import {
  DomainError,
  FOCUS_GAP_SECONDS,
  discardNameMatches,
  focusGapSeconds,
  parseCommandRequest,
  referenceSchedulingPolicy,
} from '@imperador/domain';
import { executeCommand, localUser } from '../apps/api/src/executor';
import { assertReviewRevision } from '../apps/api/src/review-revision';
import { reconcileFollowups } from '../apps/api/src/followups';
import { DISCARD_PROGRESS_MESSAGE } from '../apps/api/src/project-discard';
import { applyCurrentSchema } from './schema';

const now = '2030-02-04T12:00:00.000Z'; // segunda-feira
let db: PGlite;
before(async () => {
  db = await PGlite.create();
  await applyCurrentSchema(db);
});
after(async () => {
  await db?.close();
});
const code = (expected: string, message?: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected && (!message || error.message === message);

async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] Pessoa L3']);
  await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
  const core = (command: unknown, at = now) =>
    db.transaction((tx) =>
      executeCommand(tx, owner, parseCommandRequest({ operationId: randomUUID(), command }), localUser, new Date(at)),
    );
  const id = async (command: unknown) => (await core(command)).receipt.entityId;
  const project = (name = '[Fictício] Projeto criado por engano') =>
    id({ type: 'project.create', scope: 'pessoal', name, outcome: 'Resultado fictício' });
  const version = async (table: string, rowId: string) =>
    (await db.query<{ version: number }>(`SELECT version FROM ${table} WHERE id=$1`, [rowId])).rows[0].version;
  const revision = async () =>
    (await db.query<{ revision: number }>("SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope='pessoal'", [owner]))
      .rows[0].revision;
  return { owner, core, id, project, version, revision };
}

test('descarte: nome confere sem diferenciar caixa/espaços e o comando é fechado', () => {
  assert.equal(discardNameMatches('Projeto Alfa', '  projeto   alfa '), true);
  assert.equal(discardNameMatches('Projeto Alfa', 'Projeto Beta'), false);
  assert.equal(discardNameMatches('Projeto Alfa', '   '), false);
  const command = { type: 'project.discard', scope: 'pessoal', projectId: randomUUID(), expectedVersion: 1, confirmName: 'X' };
  assert.equal(parseCommandRequest({ operationId: randomUUID(), command }).command.type, 'project.discard');
  assert.throws(() => parseCommandRequest({ operationId: randomUUID(), command: { ...command, extra: 1 } }), code('VALIDATION_ERROR'));
  assert.throws(() => parseCommandRequest({ operationId: randomUUID(), command: { ...command, confirmName: '' } }), code('VALIDATION_ERROR'));
});

test('descarte em cascata: projeto sem progresso sai com tarefas, etapa, acompanhamento e relação numa operação auditada', async () => {
  const f = await fixture();
  const projectId = await f.project();
  const other = await f.project('[Fictício] Outro projeto');
  const first = await f.id({ type: 'task.create', scope: 'pessoal', projectId, title: '[Fictício] Tarefa 1', dueDate: '2030-03-01' });
  const second = await f.id({ type: 'task.create', scope: 'pessoal', projectId, title: '[Fictício] Tarefa 2', dueDate: '2030-03-02', dependencyIds: [first] });
  const stage = await f.id({ type: 'stage.create', scope: 'pessoal', projectId, name: '[Fictício] Etapa' });
  const followup = await f.id({
    type: 'followup.create', scope: 'pessoal', title: '[Fictício] Retorno', projectId, intervalDays: 7, nextCheckDate: '2030-03-01', externalDueDate: null,
  });
  await f.core({ type: 'project.relation.create', scope: 'pessoal', projectId, toProjectId: other, relationType: 'related_to', expectedVersion: await f.version('projects', projectId) });
  // A exclusão simples continua recusando com a mensagem de hoje.
  await assert.rejects(
    f.core({ type: 'project.delete', scope: 'pessoal', projectId, expectedVersion: await f.version('projects', projectId) }),
    code('DEPENDENCY_CONFLICT'),
  );
  const expectedVersion = await f.version('projects', projectId);
  await assert.rejects(
    f.core({ type: 'project.discard', scope: 'pessoal', projectId, expectedVersion, confirmName: 'Outro nome' }),
    code('VALIDATION_ERROR'),
  );
  const result = await f.core({ type: 'project.discard', scope: 'pessoal', projectId, expectedVersion, confirmName: '[fictício] projeto criado por engano' });
  assert.equal(result.receipt.commandType, 'project.discard');
  assert.equal(result.event.type, 'project.discarded');
  const deleted = async (table: string, rowId: string) =>
    Boolean((await db.query<{ deleted_at: string | null }>(`SELECT deleted_at FROM ${table} WHERE id=$1`, [rowId])).rows[0].deleted_at);
  for (const [table, rowId] of [['projects', projectId], ['tasks', first], ['tasks', second], ['project_stages', stage], ['followups', followup]] as const)
    assert.equal(await deleted(table, rowId), true, `${table} excluído`);
  assert.equal(await deleted('projects', other), false, 'o outro projeto permanece');
  const relations = await db.query("SELECT 1 FROM project_relations WHERE owner_id=$1 AND deleted_at IS NULL", [f.owner]);
  assert.equal(relations.rows.length, 0);
  const audit = (
    await db.query<{ target_type: string; before_state: { tasks: unknown[] }; after_state: { removed: { tasks: string[] } } }>(
      'SELECT target_type,before_state,after_state FROM mutation_audit WHERE owner_id=$1 AND operation_id=$2',
      [f.owner, result.receipt.operationId],
    )
  ).rows[0];
  assert.equal(audit.target_type, 'project');
  assert.equal(audit.before_state.tasks.length, 2);
  assert.deepEqual(new Set(audit.after_state.removed.tasks), new Set([first, second]));
});

test('descarte: projeto com progresso registrado continua recusado com mensagem clara', async () => {
  const f = await fixture();
  const projectId = await f.project();
  const task = await f.id({ type: 'task.create', scope: 'pessoal', projectId, title: '[Fictício] Já iniciada', dueDate: '2030-03-01' });
  await f.core({ type: 'task.progress', scope: 'pessoal', taskId: task, expectedVersion: await f.version('tasks', task), kind: 'progress', note: 'Avancei a leitura' });
  const before = await f.revision();
  await assert.rejects(
    f.core({ type: 'project.discard', scope: 'pessoal', projectId, expectedVersion: await f.version('projects', projectId), confirmName: '[Fictício] Projeto criado por engano' }),
    code('DEPENDENCY_CONFLICT', DISCARD_PROGRESS_MESSAGE),
  );
  assert.equal(await f.revision(), before, 'transação desfeita');
  const row = (await db.query<{ deleted_at: string | null }>('SELECT deleted_at FROM tasks WHERE id=$1', [task])).rows[0];
  assert.equal(row.deleted_at, null);
});

test('revisão do ciclo não muda com pulsos de foco (ARQ-03), mas muda com outras gravações', async () => {
  const f = await fixture();
  await f.core({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: null, label: '[Fictício] Leitura', focusMinutes: 25, breakMinutes: 5 });
  const execution = (await db.query<{ id: string }>('SELECT id FROM focus_executions WHERE owner_id=$1', [f.owner])).rows[0].id;
  const reviewed = await f.revision();
  for (let minute = 1; minute <= 2; minute += 1)
    await f.core(
      { type: 'focus.heartbeat', scope: 'pessoal', executionId: execution, expectedVersion: await f.version('focus_executions', execution) },
      new Date(Date.parse(now) + minute * 60_000).toISOString(),
    );
  const pulsed = await f.revision();
  assert.equal(pulsed, reviewed, 'pulso leve não cria revisão');
  await db.transaction((tx) => assertReviewRevision(tx, f.owner, 'pessoal', reviewed, pulsed));
  // ARQ-02: registro de saúde (domínio sem relação com a prévia) não invalida a revisão do projeto.
  await f.core({ type: 'healthCheckin.create', scope: 'pessoal', date: '2030-02-04', mood: null, energy: 3, sleepMinutes: null, trainingMinutes: null, note: '' });
  const unrelated = await f.revision();
  assert.equal(unrelated, reviewed + 1, 'o registro de saúde é uma revisão de negócio');
  await db.transaction((tx) => assertReviewRevision(tx, f.owner, 'pessoal', reviewed, unrelated));
  await f.project('[Fictício] Gravação real');
  const changed = await f.revision();
  await assert.rejects(
    db.transaction((tx) => assertReviewRevision(tx, f.owner, 'pessoal', reviewed, changed)),
    code('VERSION_CONFLICT'),
  );
});

test('foco: tolerância de 20 minutos sem sinal', () => {
  assert.equal(FOCUS_GAP_SECONDS, 1200);
  const signal = '2030-02-04T12:00:00.000Z';
  const later = (minutes: number) => new Date(Date.parse(signal) + minutes * 60_000).toISOString();
  assert.equal(focusGapSeconds(signal, later(3)), 0, '3 min não trava mais');
  assert.equal(focusGapSeconds(signal, later(20)), 0);
  assert.equal(focusGapSeconds(signal, later(21)), 21 * 60);
});

test('acompanhamentos: descanso e dia vêm da política salva (sem sábado/domingo fixos)', async () => {
  const f = await fixture();
  await f.core({
    type: 'followup.create', scope: 'pessoal', title: '[Fictício] Checagem', projectId: null, intervalDays: 3, nextCheckDate: '2030-02-01', externalDueDate: null,
  });
  // Descanso às segundas (fuso UTC): 04/02/2030 é segunda → nada é gerado.
  await f.core({ type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: 0, policy: { ...referenceSchedulingPolicy(), timezone: 'UTC', restDays: [1] } } as Command);
  assert.equal(await db.transaction((tx) => reconcileFollowups(tx, f.owner, 'pessoal', new Date(now))), 0);
  // Sábado 09/02/2030 deixou de ser descanso fixo: gera a checagem.
  assert.equal(await db.transaction((tx) => reconcileFollowups(tx, f.owner, 'pessoal', new Date('2030-02-09T12:00:00Z'))), 1);
  const task = (await db.query<{ due_date: string }>("SELECT to_char(due_date,'YYYY-MM-DD') AS due_date FROM tasks WHERE owner_id=$1", [f.owner])).rows[0];
  assert.equal(task.due_date, '2030-02-09');
});
