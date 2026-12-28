import type { Transaction } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { studyToday } from './study-calendar';
import { learningScheduleConflicts } from './study-schedule';

/** Old entry points must honor the new learning records as well as their own children. */
export async function assertLearningIntegrity(tx: Transaction, owner: string, command: Command) {
  const c = command as unknown as Record<string, unknown>;
  const scope = command.scope;
  if (scope !== 'pessoal') return;
  if(c.type==='subject.delete'||c.type==='studyCurriculum.delete'){
    const id=c.type==='subject.delete'?c.subjectId:c.id;
    const paths=await tx.query(`SELECT 1 FROM study_paths WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND ${c.type==='subject.delete'?"(subject_id=$2 OR data->'prerequisiteSubjectIds' ? $2::text)":"data->'curriculumIds' ? $2::text"} LIMIT 1`,[owner,id]);
    if(paths.rows.length)throw new DomainError('DEPENDENCY_CONFLICT','Este registro participa de uma trilha. Preserve-o por arquivo ou ajuste os vínculos da trilha.');
  }
  const exists = async (sql: string, id: unknown, extra: unknown[] = []) =>
    (await tx.query(sql, [owner, scope, id, ...extra])).rows.length > 0;
  const dependent = () => {
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Há vínculos ou evidências de estudo. Preserve o registro por arquivo ou trate os vínculos antes de excluir.',
    );
  };
  if (c.type === 'reference.delete') {
    for (const table of [
      'study_materials',
      'study_curricula',
      'study_sessions',
      'study_evaluations',
      'study_reviews',
    ]) {
      if (
        await exists(
          `SELECT 1 FROM ${table} WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 AND deleted_at IS NULL LIMIT 1`,
          c.referenceId,
        )
      )
        dependent();
    }
    if (
      await exists(
        `SELECT 1 FROM study_activity_references r JOIN study_activities a ON a.id=r.activity_id AND a.owner_id=r.owner_id AND a.scope=r.scope WHERE r.owner_id=$1 AND r.scope=$2 AND r.reference_id=$3 AND a.deleted_at IS NULL LIMIT 1`,
        c.referenceId,
      )
    )
      dependent();
  }
  if (c.type === 'subject.delete') {
    if (c.cascade) {
      if (
        await exists(
          "SELECT 1 FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL LIMIT 1",
          c.subjectId,
        )
      )
        throw new DomainError(
          'INVALID_STATE',
          'Encerre ou descarte a sessão de estudo em andamento nesta matéria antes de excluir.',
        );
    } else {
      for (const table of [
        'study_materials',
        'study_curricula',
        'study_sessions',
        'study_evaluations',
        'study_reviews',
      ]) {
        if (
          await exists(
            `SELECT 1 FROM ${table} WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL LIMIT 1`,
            c.subjectId,
          )
        )
          dependent();
      }
    }
  }
  if (
    c.type === 'project.delete' &&
    (await exists(
      'SELECT 1 FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL LIMIT 1',
      c.projectId,
    ))
  )
    dependent();
  if (c.type === 'task.delete') {
    if (c.cascade) {
      if (
        await exists(
          `WITH RECURSIVE tree AS (
             SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL
             UNION ALL
             SELECT ch.id FROM tasks ch JOIN tree p ON ch.parent_task_id=p.id
             WHERE ch.owner_id=$1 AND ch.scope=$2 AND ch.deleted_at IS NULL
           )
           SELECT 1 FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND task_id IN (SELECT id FROM tree) AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL LIMIT 1`,
          c.taskId,
        )
      )
        throw new DomainError(
          'INVALID_STATE',
          'Encerre ou descarte a sessão de estudo ativa vinculada a esta tarefa ou suas subtarefas antes de excluir.',
        );
    } else {
      for (const table of ['study_sessions', 'study_blocks']) {
        if (
          await exists(
            `SELECT 1 FROM ${table} WHERE owner_id=$1 AND scope=$2 AND task_id=$3 AND deleted_at IS NULL LIMIT 1`,
            c.taskId,
          )
        )
          dependent();
      }
    }
  }
  if (
    c.type === 'subject.project.unlink' &&
    (await exists(
      'SELECT 1 FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND project_id=$4 AND deleted_at IS NULL LIMIT 1',
      c.subjectId,
      [c.projectId],
    ))
  )
    dependent();
  const endingProject =
    ['project.archive', 'project.complete'].includes(command.type) ||
    (c.type === 'project.configure' && c.lifecycle !== 'active');
  const endingTask =
    ['task.archive', 'task.study', 'task.move'].includes(command.type) ||
    (c.type === 'task.state' && ['completed', 'cancelled'].includes(String(c.status))) ||
    (c.type === 'task.progress' && c.kind === 'complete');
  const endingSubject = c.type === 'subject.archive';
  const endingReference = c.type === 'reference.archive';
  const batch =
    c.type === 'task.batch' &&
    command.type === 'task.batch' &&
    command.patch.status === 'cancelled';
  if (!endingProject && !endingTask && !endingSubject && !endingReference && !batch) return;
  const active = await tx.query<{
    subject_id: string;
    reference_id: string | null;
    task_id: string | null;
    task_project: string | null;
    curriculum_project: string | null;
  }>(
    `SELECT s.subject_id,s.reference_id,s.task_id,t.project_id AS task_project,c.project_id AS curriculum_project
     FROM study_sessions s LEFT JOIN tasks t ON t.id=s.task_id AND t.owner_id=s.owner_id AND t.scope=s.scope
     LEFT JOIN study_blocks b ON b.id=s.block_id AND b.owner_id=s.owner_id AND b.scope=s.scope
     LEFT JOIN study_curricula c ON c.id=b.curriculum_id AND c.owner_id=b.owner_id AND c.scope=b.scope
     WHERE s.owner_id=$1 AND s.scope=$2 AND s.status IN ('active','paused','recovery_required') AND s.deleted_at IS NULL`,
    [owner, scope],
  );
  const batchTasks = batch ? (c.items as Array<{ taskId: string }>).map((item) => item.taskId) : [];
  if (
    active.rows.some(
      (s) =>
        (endingProject &&
          (s.task_project === c.projectId || s.curriculum_project === c.projectId)) ||
        (endingTask && s.task_id === c.taskId) ||
        (endingSubject && s.subject_id === c.subjectId) ||
        (endingReference && s.reference_id === c.referenceId) ||
        (s.task_id !== null && batchTasks.includes(s.task_id)),
    )
  ) {
    throw new DomainError(
      'INVALID_STATE',
      'Encerre ou descarte a sessão em aberto antes de alterar esse vínculo ou ciclo.',
    );
  }
}

const SCHEDULE_COMMAND = /^(?:task|activity|checklist|project|subject|studyProgram|studyCurriculum|dayPlan)\./;
const SNAPSHOT_LIMIT = 500;

interface LinkedStudyTaskPlan {
  blockId: string;
  taskId: string;
  taskDate: string | null;
  taskTime: string | null;
  taskMinutes: number | null;
  blockDate: string;
  blockTime: string | null;
  blockMinutes: number | null;
}
/** Capture only task planning, so unrelated edits never force repairs of legacy records. */
export async function snapshotLinkedStudyTaskPlans(tx: Transaction, owner: string, command: Command): Promise<Map<string, LinkedStudyTaskPlan> | null> {
  if (command.scope !== 'pessoal' || !/^(?:task|activity|checklist|project|focus|studySession|studyActivity|studyCurriculum|dayPlan)\./.test(command.type)) return null;
  const rows = await tx.query<LinkedStudyTaskPlan>(
    `SELECT b.id AS "blockId",t.id AS "taskId",t.planned_date::text AS "taskDate",t.planned_time AS "taskTime",t.estimate_minutes AS "taskMinutes",
      b.date::text AS "blockDate",b.data->>'time' AS "blockTime",coalesce((b.data->>'remainingMinutes')::integer,(b.data->>'reservedMinutes')::integer) AS "blockMinutes"
     FROM study_blocks b JOIN tasks t ON t.owner_id=b.owner_id AND t.scope=b.scope AND t.id=b.task_id
     WHERE b.owner_id=$1 AND b.scope='pessoal' AND b.status='planned' AND b.deleted_at IS NULL AND b.archived_at IS NULL AND t.deleted_at IS NULL`,
    [owner],
  );
  return new Map(rows.rows.map((row) => [row.blockId, row]));
}

/** Run once after the outer command: child effects may temporarily clear plans inside the transaction. */
export async function assertLinkedStudyTaskPlans(tx: Transaction, owner: string, command: Command, before: Map<string, LinkedStudyTaskPlan> | null) {
  if (!before) return;
  const after = await snapshotLinkedStudyTaskPlans(tx, owner, command);
  for (const [id, row] of after ?? []) {
    const old = before.get(id);
    const changed = !old || old.taskId !== row.taskId || old.taskDate !== row.taskDate || old.taskTime !== row.taskTime || old.taskMinutes !== row.taskMinutes;
    if (changed && (row.taskDate !== row.blockDate || row.taskTime !== row.blockTime || row.taskMinutes !== row.blockMinutes))
      throw new DomainError('DEPENDENCY_CONFLICT', 'Esta tarefa tem um bloco de estudo vinculado. Use Reagendar em Estudos para manter data, horário e duração sincronizados.');
  }
}

/** ARQ-06: fotografia das colisões ANTES do comando (contagem por tipo e dia). */
export async function snapshotLearningSchedule(
  tx: Transaction,
  owner: string,
  command: Command,
  now: string,
): Promise<Map<string, number> | null> {
  if (command.scope !== 'pessoal' || !SCHEDULE_COMMAND.test(command.type)) return null;
  const conflicts = await learningScheduleConflicts(tx, owner, {
    from: await studyToday(tx, owner, now),
    to: '9999-12-31',
    boundBlocks: false,
    includeProjected: false,
    limit: SNAPSHOT_LIMIT,
  });
  const counts = new Map<string, number>();
  for (const item of conflicts) {
    const key = item.kind + ':' + item.date;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Valida a transação resultante, para restauração, lotes e criação composta compartilharem a guarda.
 * ARQ-06: só recusa quando o comando INTRODUZ ou AGRAVA uma colisão (mais colisões do mesmo tipo e dia
 * que antes). Uma colisão antiga em outro registro não impede salvar algo sem relação.
 * L1: a colisão projetada (tarefa x reserva de programa ainda não materializada) vira aviso.
 */
export async function assertLearningSchedule(
  tx: Transaction,
  owner: string,
  command: Command,
  now: string,
  before: Map<string, number> | null,
) {
  if (!before) return;
  const after = await snapshotLearningSchedule(tx, owner, command, now);
  if (!after) return;
  for (const [key, count] of after)
    if (count > (before.get(key) ?? 0))
      throw new DomainError(
        'DEPENDENCY_CONFLICT',
        'O horário coincide com uma reserva de estudo. Revise a programação antes de salvar.',
      );
}
