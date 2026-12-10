import { createHash, randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { OnboardingActionResult, OnboardingState, Scope } from '@imperador/contracts';
import { DomainError, parseOnboardingAction } from '@imperador/domain';
import { iso, type Queryable } from './read-model';
interface Run {
  id: string;
  scope: Scope;
  status: OnboardingState['status'];
  revision: number;
  invitation_dismissed: boolean;
  completed_at: string | Date | null;
}
export async function readOnboarding(
  tx: Queryable,
  ownerId: string,
  scope: Scope,
): Promise<OnboardingState> {
  const rows = await tx.query<Run>(
    'SELECT * FROM onboarding_runs WHERE owner_id=$1 AND scope=$2 AND tour_version=1',
    [ownerId, scope],
  );
  const run = rows.rows[0];
  const empty: OnboardingState = {
    id: run?.id ?? null,
    scope,
    tourVersion: 1,
    status: run?.status ?? 'not_started',
    revision: run?.revision ?? 0,
    invitationDismissed: run?.invitation_dismissed ?? false,
    projectId: null,
    taskId: null,
    progressOperationId: null,
    requiredWorkspaceRevision: 0,
    completedAt: run?.completed_at ? iso(run.completed_at) : null,
  };
  if (!run) return empty;
  const project = await tx.query<{ entity_id: string; revision: number }>(
    `SELECT r.entity_id,r.revision FROM command_receipts r JOIN projects p ON p.id=r.entity_id AND p.owner_id=r.owner_id AND p.scope=r.scope
    WHERE r.owner_id=$1 AND r.scope=$2 AND r.guide_run_id=$3 AND r.source='user' AND r.command_type IN ('project.create','project.prepare') ORDER BY r.revision LIMIT 1`,
    [ownerId, scope, run.id],
  );
  if (!project.rows[0]) return empty;
  empty.projectId = project.rows[0].entity_id;
  empty.requiredWorkspaceRevision = project.rows[0].revision;
  // Creation receipts preserve the original human journey even after a later move/deletion.
  // Current membership and deletion are checked below when validating usable progress.
  const task = await tx.query<{ entity_id: string; revision: number }>(
    `SELECT t.id AS entity_id,r.revision FROM command_receipts r JOIN tasks t ON t.id=CASE WHEN r.command_type='project.prepare' THEN (r.preparation->>'firstTaskId')::uuid ELSE r.entity_id END AND t.owner_id=r.owner_id AND t.scope=r.scope JOIN domain_events e ON e.owner_id=r.owner_id AND e.operation_id=r.operation_id
    WHERE r.owner_id=$1 AND r.scope=$2 AND r.guide_run_id=$3 AND r.source='user' AND r.command_type IN ('task.create','project.prepare') AND e.project_id=$4 ORDER BY r.revision LIMIT 1`,
    [ownerId, scope, run.id, empty.projectId],
  );
  if (!task.rows[0]) return empty;
  empty.taskId = task.rows[0].entity_id;
  empty.requiredWorkspaceRevision = task.rows[0].revision;
  const progress = await tx.query<{ operation_id: string; revision: number }>(
    `SELECT r.operation_id,GREATEST(r.revision,COALESCE((SELECT max(e.revision) FROM domain_events e WHERE e.owner_id=r.owner_id AND e.scope=r.scope AND e.entity_id IN (a.id,a.task_id,t.project_id)),r.revision)) AS revision FROM command_receipts r JOIN task_activity a ON a.id=r.activity_id AND a.owner_id=r.owner_id AND a.scope=r.scope JOIN tasks t ON t.id=a.task_id JOIN projects p ON p.id=t.project_id
    WHERE r.owner_id=$1 AND r.scope=$2 AND r.guide_run_id=$3 AND r.source='user' AND r.command_type='task.progress' AND r.entity_id=$4 AND a.task_id=$4 AND t.project_id=$5 AND a.deleted_at IS NULL AND t.deleted_at IS NULL AND p.deleted_at IS NULL
    AND COALESCE((SELECT changed.source FROM domain_events changed WHERE changed.owner_id=r.owner_id AND changed.scope=r.scope AND changed.entity_id=a.id AND changed.event_type='activity.updated' ORDER BY changed.revision DESC LIMIT 1),'user')='user' ORDER BY r.revision LIMIT 1`,
    [ownerId, scope, run.id, empty.taskId, empty.projectId],
  );
  if (progress.rows[0]) {
    empty.progressOperationId = progress.rows[0].operation_id;
    empty.requiredWorkspaceRevision = progress.rows[0].revision;
  }
  return empty;
}
export async function applyOnboardingAction(
  tx: Transaction,
  ownerId: string,
  input: unknown,
): Promise<OnboardingActionResult> {
  const request = parseOnboardingAction(input);
  const hash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  const prior = await tx.query<{ request_hash: string; result: OnboardingActionResult }>(
    'SELECT request_hash,result FROM onboarding_action_receipts WHERE owner_id=$1 AND operation_id=$2',
    [ownerId, request.operationId],
  );
  if (prior.rows[0]) {
    if (prior.rows[0].request_hash !== hash)
      throw new DomainError(
        'IDEMPOTENCY_CONFLICT',
        'Esta operação já identifica outra ação do percurso.',
      );
    return { ...prior.rows[0].result, replayed: true };
  }
  const business = await tx.query(
    'SELECT 1 FROM command_receipts WHERE owner_id=$1 AND operation_id=$2',
    [ownerId, request.operationId],
  );
  if (business.rows.length)
    throw new DomainError('IDEMPOTENCY_CONFLICT', 'Esta operação já foi usada em um registro.');
  const state = await readOnboarding(tx, ownerId, request.scope);
  const logicalStart = request.action === 'start' && state.status !== 'not_started';
  if (!logicalStart && state.revision !== request.expectedRevision)
    throw new DomainError(
      'VERSION_CONFLICT',
      'O percurso mudou em outra janela. Atualize antes de continuar.',
    );
  if (request.action === 'finish' && state.status !== 'completed') {
    if (
      state.status !== 'in_progress' ||
      !state.projectId ||
      !state.taskId ||
      !state.progressOperationId
    )
      throw new DomainError(
        'ONBOARDING_INCOMPLETE',
        'Crie seu projeto, a tarefa vinculada e um registro real de progresso antes de finalizar.',
      );
    const workspace = await tx.query<{ revision: number }>(
      'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2',
      [ownerId, request.scope],
    );
    if (
      request.observedWorkspaceRevision === undefined ||
      request.observedWorkspaceRevision < state.requiredWorkspaceRevision ||
      request.observedWorkspaceRevision > workspace.rows[0].revision
    )
      throw new DomainError(
        'ONBOARDING_INCOMPLETE',
        'Abra o painel atualizado antes de finalizar o percurso.',
      );
  }
  let status = state.status;
  let dismissed = state.invitationDismissed;
  if (state.status !== 'completed') {
    if (request.action === 'start') {
      status = state.status === 'not_started' ? 'in_progress' : state.status;
      dismissed = false;
    }
    if (request.action === 'pause') {
      if (state.status !== 'in_progress')
        throw new DomainError(
          'INVALID_STATE',
          'O percurso precisa estar em andamento para pausar.',
        );
      status = 'paused';
    }
    if (request.action === 'resume') {
      if (state.status === 'not_started')
        throw new DomainError('INVALID_STATE', 'Inicie o percurso antes de retomar.');
      status = 'in_progress';
    }
    if (request.action === 'defer') {
      dismissed = true;
      if (state.status === 'in_progress') status = 'paused';
    }
    if (request.action === 'finish') status = 'completed';
  }
  const changed = !state.id || status !== state.status || dismissed !== state.invitationDismissed;
  if (changed) {
    const id = state.id ?? randomUUID();
    const completedAt = status === 'completed' ? new Date().toISOString() : state.completedAt;
    await tx.query(
      `INSERT INTO onboarding_runs(id,owner_id,scope,status,revision,invitation_dismissed,created_at,completed_at) VALUES($1,$2,$3,$4,$5,$6,now(),$7)
      ON CONFLICT(owner_id,scope,tour_version) DO UPDATE SET status=EXCLUDED.status, revision=EXCLUDED.revision, invitation_dismissed=EXCLUDED.invitation_dismissed, completed_at=EXCLUDED.completed_at`,
      [id, ownerId, request.scope, status, state.revision + 1, dismissed, completedAt],
    );
  }
  const result: OnboardingActionResult = {
    state: await readOnboarding(tx, ownerId, request.scope),
    operationId: request.operationId,
    replayed: false,
  };
  await tx.query(
    'INSERT INTO onboarding_action_receipts(owner_id,operation_id,scope,request_hash,result,created_at) VALUES($1,$2,$3,$4,$5,now())',
    [ownerId, request.operationId, request.scope, hash, JSON.stringify(result)],
  );
  return result;
}
