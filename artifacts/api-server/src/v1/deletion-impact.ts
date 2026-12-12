import type { Transaction } from '@electric-sql/pglite';
import type {
  DeletionImpactEntity,
  DeletionImpactItem,
  DeletionImpactPreview,
  Scope,
} from '@imperador/contracts';
import { DomainError, parseId } from '@imperador/domain';
import { projectHasProgress } from './project-discard';

type Queryable = Pick<Transaction, 'query'>;

const VALID_ENTITIES = new Set<DeletionImpactEntity>([
  'task',
  'project',
  'subject',
  'curriculum',
  'studyActivity',
]);

async function count(tx: Queryable, sql: string, params: unknown[]): Promise<number> {
  const row = (await tx.query<{ total: number | string }>(sql, params)).rows[0];
  return Number(row?.total ?? 0);
}

function pushImpact(
  impacts: DeletionImpactItem[],
  kind: string,
  label: string,
  n: number,
  effect: 'delete' | 'unlink',
) {
  if (n > 0) impacts.push({ kind, label, count: n, effect });
}

export async function previewDeletionImpact(
  tx: Queryable,
  owner: string,
  scope: Scope,
  rawEntity: string,
  rawId: string,
): Promise<DeletionImpactPreview> {
  if (!VALID_ENTITIES.has(rawEntity as DeletionImpactEntity))
    throw new DomainError('VALIDATION_ERROR', 'Tipo de registro inválido para prévia de exclusão.');
  const entity = rawEntity as DeletionImpactEntity;
  const id = parseId(rawId, 'Registro');

  if (entity === 'task') {
    const row = (
      await tx.query<{
        id: string;
        title: string;
        version: number;
        status: string;
        archived_at: unknown;
        parent_task_id: string | null;
      }>(
        'SELECT id,title,version,status,archived_at,parent_task_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
        [owner, scope, id],
      )
    ).rows[0];
    if (!row) throw new DomainError('NOT_FOUND', 'Tarefa não encontrada neste âmbito.');

    const blockers: string[] = [];
    const warnings: string[] = [];
    const impacts: DeletionImpactItem[] = [];

    const treeIds = (
      await tx.query<{ id: string }>(
        `WITH RECURSIVE tree AS (
           SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL
           UNION ALL
           SELECT c.id FROM tasks c JOIN tree p ON c.parent_task_id=p.id
           WHERE c.owner_id=$1 AND c.scope=$2 AND c.deleted_at IS NULL
         ) SELECT id FROM tree`,
        [owner, scope, id],
      )
    ).rows.map((r) => r.id);

    const activeStudy = await count(
      tx,
      "SELECT count(*)::integer total FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL",
      [owner, scope, treeIds],
    );
    if (activeStudy > 0)
      blockers.push('Encerre ou descarte a sessão de estudo ativa vinculada a esta tarefa ou suas subtarefas antes de excluir.');

    const activeFocus = await count(
      tx,
      "SELECT count(*)::integer total FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND status IN ('active','paused','recovery_required')",
      [owner, scope, treeIds],
    );
    if (activeFocus > 0)
      blockers.push('Encerre ou descarte a sessão de foco em andamento vinculada a esta tarefa ou suas subtarefas antes de excluir.');

    const subtasks = Math.max(0, treeIds.length - 1);
    const deps = await count(
      tx,
      'SELECT count(*)::integer total FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND (task_id=ANY($3::uuid[]) OR depends_on_id=ANY($3::uuid[]))',
      [owner, scope, treeIds],
    );
    const blocks = await count(
      tx,
      'SELECT count(*)::integer total FROM study_blocks WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND deleted_at IS NULL',
      [owner, scope, treeIds],
    );
    const sessions = await count(
      tx,
      'SELECT count(*)::integer total FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND deleted_at IS NULL',
      [owner, scope, treeIds],
    );
    const refs = await count(
      tx,
      'SELECT count(*)::integer total FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[])',
      [owner, scope, treeIds],
    );
    const activities = await count(
      tx,
      'SELECT count(*)::integer total FROM task_activity WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND deleted_at IS NULL',
      [owner, scope, treeIds],
    );
    const focusHistory = await count(
      tx,
      "SELECT count(*)::integer total FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND status<>'discarded'",
      [owner, scope, treeIds],
    );

    pushImpact(impacts, 'subtasks', 'Subtarefas vinculadas', subtasks, 'delete');
    pushImpact(impacts, 'parent', 'Vínculo com tarefa principal', row.parent_task_id ? 1 : 0, 'unlink');
    pushImpact(impacts, 'dependencies', 'Dependências entre tarefas', deps, 'unlink');
    pushImpact(impacts, 'study_blocks', 'Blocos planejados no cronograma de estudos', blocks, 'delete');
    pushImpact(impacts, 'study_sessions', 'Sessões de estudo (histórico preservado, vínculo removido)', sessions, 'unlink');
    pushImpact(impacts, 'references', 'Vínculos com referências', refs, 'unlink');

    const hasHistory = row.status === 'completed' || activities > 0 || focusHistory > 0 || sessions > 0;
    if (hasHistory)
      warnings.push('Esta tarefa possui histórico registrado. Arquivar mantém tudo intacto; excluir envia para a Lixeira.');

    const requiresCascade = impacts.length > 0;
    return {
      scope,
      entity,
      id: row.id,
      title: row.title,
      version: row.version,
      canArchive: true,
      archived: Boolean(row.archived_at),
      canDeleteDirect: blockers.length === 0 && !requiresCascade,
      canDeleteCascade: blockers.length === 0,
      requiresCascade,
      requiresNameConfirm: false,
      hasHistory,
      blockers,
      warnings,
      impacts,
    };
  }

  if (entity === 'project') {
    const row = (
      await tx.query<{ id: string; name: string; version: number; archived_at: unknown }>(
        'SELECT id,name,version,archived_at FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
        [owner, scope, id],
      )
    ).rows[0];
    if (!row) throw new DomainError('NOT_FOUND', 'Projeto não encontrado neste âmbito.');

    const blockers: string[] = [];
    const warnings: string[] = [];
    const impacts: DeletionImpactItem[] = [];

    const activeStudy = await count(
      tx,
      `SELECT count(*)::integer total FROM study_sessions s
       WHERE s.owner_id=$1 AND s.scope=$2 AND s.status IN ('active','paused','recovery_required') AND s.deleted_at IS NULL
         AND (s.task_id IN (SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)
              OR s.data->>'curriculumId' IN (SELECT id::text FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL))`,
      [owner, scope, id],
    );
    if (activeStudy > 0)
      blockers.push('Há uma sessão de estudo ativa vinculada a este projeto. Encerre-a antes de excluir.');

    const activeFocus = await count(
      tx,
      `SELECT count(*)::integer total FROM focus_executions f
       WHERE f.owner_id=$1 AND f.scope=$2 AND f.status IN ('active','paused','recovery_required')
         AND f.task_id IN (SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)`,
      [owner, scope, id],
    );
    if (activeFocus > 0)
      blockers.push('Há uma sessão de foco em andamento vinculada a uma tarefa deste projeto. Encerre-a antes de excluir.');

    const tasks = await count(
      tx,
      'SELECT count(*)::integer total FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const stages = await count(
      tx,
      'SELECT count(*)::integer total FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const milestones = await count(
      tx,
      'SELECT count(*)::integer total FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const followups = await count(
      tx,
      'SELECT count(*)::integer total FROM followups WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const relations = await count(
      tx,
      'SELECT count(*)::integer total FROM project_relations WHERE owner_id=$1 AND scope=$2 AND (from_project_id=$3 OR to_project_id=$3) AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const curricula = await count(
      tx,
      'SELECT count(*)::integer total FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const programs = await count(
      tx,
      'SELECT count(*)::integer total FROM study_programs WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const subjectLinks = await count(
      tx,
      'SELECT count(*)::integer total FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND project_id=$3',
      [owner, scope, id],
    );
    const refs = await count(
      tx,
      `SELECT count(*)::integer total FROM knowledge_reference_links
       WHERE owner_id=$1 AND scope=$2 AND (project_id=$3
         OR task_id IN (SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)
         OR milestone_id IN (SELECT id FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL))`,
      [owner, scope, id],
    );
    const financeLinks = await count(
      tx,
      `SELECT ((SELECT count(*) FROM finance_obligations WHERE owner_id=$1 AND scope=$2 AND $3::uuid = ANY(project_ids))
              + (SELECT count(*) FROM finance_series WHERE owner_id=$1 AND scope=$2 AND $3::uuid = ANY(project_ids)))::integer total`,
      [owner, scope, id],
    );
    const extDeps = await count(
      tx,
      `SELECT (
         (SELECT count(*) FROM tasks o WHERE o.owner_id=$1 AND o.scope=$2 AND o.deleted_at IS NULL AND o.project_id IS DISTINCT FROM $3::uuid
            AND o.parent_task_id IN (SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL))
         + (SELECT count(*) FROM task_dependencies d JOIN tasks o ON o.owner_id=d.owner_id AND o.scope=d.scope AND o.id=d.task_id
            WHERE d.owner_id=$1 AND d.scope=$2 AND o.deleted_at IS NULL AND o.project_id IS DISTINCT FROM $3::uuid
              AND d.depends_on_id IN (SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL))
       )::integer total`,
      [owner, scope, id],
    );

    const hasProgress = await projectHasProgress(tx as Transaction, owner, scope, id);

    pushImpact(impacts, 'tasks', 'Tarefas do projeto', tasks, 'delete');
    pushImpact(impacts, 'stages', 'Etapas', stages, 'delete');
    pushImpact(impacts, 'milestones', 'Marcos', milestones, 'delete');
    pushImpact(impacts, 'followups', 'Acompanhamentos', followups, 'delete');
    pushImpact(impacts, 'relations', 'Relações com outros projetos', relations, 'delete');
    pushImpact(impacts, 'external_deps', 'Vínculos com tarefas de outros projetos', extDeps, 'unlink');
    pushImpact(impacts, 'study_curricula', 'Cronogramas de estudo (preservados sem vínculo de projeto)', curricula, 'unlink');
    pushImpact(impacts, 'study_programs', 'Programas de estudo (preservados sem vínculo de projeto)', programs, 'unlink');
    pushImpact(impacts, 'subject_links', 'Vínculos com matérias de estudo', subjectLinks, 'unlink');
    pushImpact(impacts, 'references', 'Vínculos com referências', refs, 'unlink');
    pushImpact(impacts, 'finance', 'Lançamentos/séries financeiras (preservados, apenas desvinculados)', financeLinks, 'unlink');

    if (hasProgress)
      warnings.push('Este projeto já possui progresso ou histórico registrado. Para preservar o ciclo normalmente, prefira Arquivar.');
    if (financeLinks > 0)
      warnings.push('Registros financeiros nunca são apagados: apenas o vínculo com este projeto será removido.');

    return {
      scope,
      entity,
      id: row.id,
      title: row.name,
      version: row.version,
      canArchive: true,
      archived: Boolean(row.archived_at),
      canDeleteDirect: blockers.length === 0 && !hasProgress && impacts.length === 0,
      canDeleteCascade: blockers.length === 0,
      requiresCascade: impacts.length > 0 || hasProgress,
      requiresNameConfirm: true,
      hasHistory: hasProgress,
      blockers,
      warnings,
      impacts,
    };
  }

  if (entity === 'subject') {
    if (scope !== 'pessoal')
      throw new DomainError('VALIDATION_ERROR', 'Estudos pertencem ao âmbito pessoal.');
    const row = (
      await tx.query<{ id: string; name: string; version: number; archived_at: unknown }>(
        'SELECT id,name,version,archived_at FROM study_subjects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
        [owner, scope, id],
      )
    ).rows[0];
    if (!row) throw new DomainError('NOT_FOUND', 'Matéria não encontrada.');

    const blockers: string[] = [];
    const warnings: string[] = [];
    const impacts: DeletionImpactItem[] = [];

    const activeStudy = await count(
      tx,
      "SELECT count(*)::integer total FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL",
      [owner, scope, id],
    );
    if (activeStudy > 0)
      blockers.push('Há uma sessão de estudo em andamento nesta matéria. Encerre-a antes de excluir.');

    const inPaths = await count(
      tx,
      "SELECT count(*)::integer total FROM study_paths WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND (subject_id=$2 OR data->'prerequisiteSubjectIds' ? $2::text)",
      [owner, id],
    );
    if (inPaths > 0)
      blockers.push('Esta matéria participa de uma trilha de estudo. Preserve-a por arquivo ou ajuste os vínculos da trilha antes de excluir.');

    const curricula = await count(
      tx,
      'SELECT count(*)::integer total FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const activities = await count(
      tx,
      `SELECT count(*)::integer total FROM study_activities a
       JOIN study_curricula c ON c.id=a.curriculum_id AND c.owner_id=a.owner_id
       WHERE a.owner_id=$1 AND a.scope=$2 AND c.subject_id=$3 AND a.deleted_at IS NULL AND c.deleted_at IS NULL`,
      [owner, scope, id],
    );
    const blocks = await count(
      tx,
      `SELECT count(*)::integer total FROM study_blocks b
       JOIN study_curricula c ON c.id=b.curriculum_id AND c.owner_id=b.owner_id
       WHERE b.owner_id=$1 AND b.scope=$2 AND c.subject_id=$3 AND b.deleted_at IS NULL AND c.deleted_at IS NULL`,
      [owner, scope, id],
    );
    const programs = await count(
      tx,
      'SELECT count(*)::integer total FROM study_programs WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const linkedTasks = await count(
      tx,
      `SELECT count(*)::integer total FROM tasks t
       WHERE t.owner_id=$1 AND t.scope=$2 AND t.deleted_at IS NULL
         AND (t.study_subject_id=$3 OR t.id IN (
           SELECT b.task_id FROM study_blocks b
           JOIN study_curricula c ON c.id=b.curriculum_id AND c.owner_id=b.owner_id
           WHERE b.owner_id=$1 AND b.scope=$2 AND c.subject_id=$3 AND b.task_id IS NOT NULL AND b.deleted_at IS NULL
         ))`,
      [owner, scope, id],
    );
    const reviews = await count(
      tx,
      'SELECT count(*)::integer total FROM study_reviews WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const evaluations = await count(
      tx,
      'SELECT count(*)::integer total FROM study_evaluations WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const sessions = await count(
      tx,
      'SELECT count(*)::integer total FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const materials = await count(
      tx,
      'SELECT count(*)::integer total FROM study_materials WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const projectLinks = await count(
      tx,
      'SELECT count(*)::integer total FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3',
      [owner, scope, id],
    );
    const refs = await count(
      tx,
      'SELECT count(*)::integer total FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND subject_id=$3',
      [owner, scope, id],
    );

    pushImpact(impacts, 'curricula', 'Cronogramas de estudo', curricula, 'delete');
    pushImpact(impacts, 'activities', 'Aulas e atividades dos cronogramas', activities, 'delete');
    pushImpact(impacts, 'blocks', 'Blocos planejados', blocks, 'delete');
    pushImpact(impacts, 'tasks', 'Tarefas vinculadas no módulo de Tarefas', linkedTasks, 'delete');
    pushImpact(impacts, 'programs', 'Programas de prática', programs, 'delete');
    pushImpact(impacts, 'reviews', 'Cartões de revisão (FSRS)', reviews, 'delete');
    pushImpact(impacts, 'evaluations', 'Avaliações e provas', evaluations, 'delete');
    pushImpact(impacts, 'sessions', 'Sessões de estudo registradas', sessions, 'delete');
    pushImpact(impacts, 'materials', 'Materiais de estudo', materials, 'delete');
    pushImpact(impacts, 'projects', 'Vínculos com projetos', projectLinks, 'unlink');
    pushImpact(impacts, 'references', 'Vínculos com referências', refs, 'unlink');

    const hasHistory = sessions > 0 || evaluations > 0 || reviews > 0;
    if (impacts.length > 0)
      warnings.push('Todos os itens listados como exclusão serão enviados para a Lixeira junto com esta matéria.');

    const requiresCascade = impacts.length > 0;
    return {
      scope,
      entity,
      id: row.id,
      title: row.name,
      version: row.version,
      canArchive: true,
      archived: Boolean(row.archived_at),
      canDeleteDirect: blockers.length === 0 && !requiresCascade,
      canDeleteCascade: blockers.length === 0,
      requiresCascade,
      requiresNameConfirm: curricula > 0 || linkedTasks > 0 || hasHistory,
      hasHistory,
      blockers,
      warnings,
      impacts,
    };
  }

  if (entity === 'curriculum') {
    if (scope !== 'pessoal')
      throw new DomainError('VALIDATION_ERROR', 'Estudos pertencem ao âmbito pessoal.');
    const row = (
      await tx.query<{ id: string; title: string; version: number; archived_at: unknown }>(
        "SELECT id, data->>'title' AS title, version, archived_at FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL",
        [owner, scope, id],
      )
    ).rows[0];
    if (!row) throw new DomainError('NOT_FOUND', 'Cronograma não encontrado.');

    const blockers: string[] = [];
    const warnings: string[] = [];
    const impacts: DeletionImpactItem[] = [];

    const activeStudy = await count(
      tx,
      "SELECT count(*)::integer total FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND data->>'curriculumId'=$3 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL",
      [owner, scope, id],
    );
    if (activeStudy > 0)
      blockers.push('Há uma sessão de estudo ativa neste cronograma. Encerre-a antes de excluir.');

    const inPaths = await count(
      tx,
      "SELECT count(*)::integer total FROM study_paths WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND data->'curriculumIds' ? $2::text",
      [owner, id],
    );
    if (inPaths > 0)
      blockers.push('Este cronograma participa de uma trilha de estudo. Preserve-o por arquivo ou ajuste os vínculos da trilha antes de excluir.');

    const activities = await count(
      tx,
      'SELECT count(*)::integer total FROM study_activities WHERE owner_id=$1 AND scope=$2 AND curriculum_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const doneActivities = await count(
      tx,
      "SELECT count(*)::integer total FROM study_activities WHERE owner_id=$1 AND scope=$2 AND curriculum_id=$3 AND status IN ('done','partial') AND deleted_at IS NULL",
      [owner, scope, id],
    );
    const blocks = await count(
      tx,
      'SELECT count(*)::integer total FROM study_blocks WHERE owner_id=$1 AND scope=$2 AND curriculum_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );
    const linkedTasks = await count(
      tx,
      `SELECT count(*)::integer total FROM tasks WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
         AND id IN (SELECT task_id FROM study_blocks WHERE owner_id=$1 AND scope=$2 AND curriculum_id=$3 AND task_id IS NOT NULL AND deleted_at IS NULL)`,
      [owner, scope, id],
    );
    const reviews = await count(
      tx,
      `SELECT count(*)::integer total FROM study_reviews WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
         AND data->>'activityId' IN (SELECT id::text FROM study_activities WHERE owner_id=$1 AND scope=$2 AND curriculum_id=$3 AND deleted_at IS NULL)`,
      [owner, scope, id],
    );
    const evaluations = await count(
      tx,
      'SELECT count(*)::integer total FROM study_evaluations WHERE owner_id=$1 AND scope=$2 AND curriculum_id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    );

    pushImpact(impacts, 'activities', 'Aulas e atividades do cronograma', activities, 'delete');
    pushImpact(impacts, 'blocks', 'Blocos planejados', blocks, 'delete');
    pushImpact(impacts, 'tasks', 'Tarefas vinculadas no módulo de Tarefas', linkedTasks, 'delete');
    pushImpact(impacts, 'reviews', 'Cartões de revisão das aulas', reviews, 'delete');
    pushImpact(impacts, 'evaluations', 'Avaliações vinculadas', evaluations, 'delete');

    const hasHistory = doneActivities > 0 || evaluations > 0 || reviews > 0;
    if (hasHistory)
      warnings.push('Este cronograma já tem progresso registrado. Se quiser guardar o histórico, escolha Arquivar.');

    const requiresCascade = impacts.length > 0;
    return {
      scope,
      entity,
      id: row.id,
      title: row.title || 'Cronograma',
      version: row.version,
      canArchive: true,
      archived: Boolean(row.archived_at),
      canDeleteDirect: blockers.length === 0 && !requiresCascade,
      canDeleteCascade: blockers.length === 0,
      requiresCascade,
      requiresNameConfirm: false,
      hasHistory,
      blockers,
      warnings,
      impacts,
    };
  }

  // entity === 'studyActivity'
  if (scope !== 'pessoal')
    throw new DomainError('VALIDATION_ERROR', 'Estudos pertencem ao âmbito pessoal.');
  const row = (
    await tx.query<{
      id: string;
      curriculum_id: string;
      title: string;
      status: string;
      version: number;
      archived_at: unknown;
    }>(
      "SELECT id, curriculum_id, data->>'title' AS title, status, version, archived_at FROM study_activities WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL",
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Aula ou atividade de estudo não encontrada.');

  const blockers: string[] = [];
  const warnings: string[] = [];
  const impacts: DeletionImpactItem[] = [];

  const activeStudy = await count(
    tx,
    "SELECT count(*)::integer total FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND data->>'curriculumId'=$3 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL",
    [owner, scope, row.curriculum_id],
  );
  if (activeStudy > 0)
    blockers.push('Há uma sessão de estudo ativa neste cronograma. Encerre-a antes de excluir a aula.');

  const soleBlocks = await count(
    tx,
    `SELECT count(*)::integer total FROM study_blocks b
     WHERE b.owner_id=$1 AND b.scope=$2 AND b.deleted_at IS NULL
       AND EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id=$3)
       AND NOT EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id<>$3)`,
    [owner, scope, id],
  );
  const sharedBlocks = await count(
    tx,
    `SELECT count(*)::integer total FROM study_blocks b
     WHERE b.owner_id=$1 AND b.scope=$2 AND b.deleted_at IS NULL
       AND EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id=$3)
       AND EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id<>$3)`,
    [owner, scope, id],
  );
  const linkedTasks = await count(
    tx,
    `SELECT count(*)::integer total FROM tasks t
     WHERE t.owner_id=$1 AND t.scope=$2 AND t.deleted_at IS NULL
       AND t.id IN (
         SELECT b.task_id FROM study_blocks b
         WHERE b.owner_id=$1 AND b.scope=$2 AND b.deleted_at IS NULL AND b.task_id IS NOT NULL
           AND EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id=$3)
           AND NOT EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id<>$3)
       )`,
    [owner, scope, id],
  );
  const reviews = await count(
    tx,
    "SELECT count(*)::integer total FROM study_reviews WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND data->>'activityId'=$3",
    [owner, scope, id],
  );

  pushImpact(impacts, 'blocks', 'Blocos exclusivos desta aula', soleBlocks, 'delete');
  pushImpact(impacts, 'shared_blocks', 'Blocos compartilhados (apenas desvinculada)', sharedBlocks, 'unlink');
  pushImpact(impacts, 'tasks', 'Tarefas vinculadas em Tarefas', linkedTasks, 'delete');
  pushImpact(impacts, 'reviews', 'Cartões de revisão gerados desta aula', reviews, 'delete');

  const hasHistory = row.status === 'done' || row.status === 'partial';
  if (hasHistory)
    warnings.push('Esta aula já tem progresso registrado.');

  const requiresCascade = impacts.length > 0;
  return {
    scope,
    entity,
    id: row.id,
    title: row.title || 'Aula',
    version: row.version,
    canArchive: false,
    archived: Boolean(row.archived_at),
    canDeleteDirect: blockers.length === 0 && !requiresCascade,
    canDeleteCascade: blockers.length === 0,
    requiresCascade,
    requiresNameConfirm: false,
    hasHistory,
    blockers,
    warnings,
    impacts,
  };
}
