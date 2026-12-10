// Frente 1 — moldes reutilizáveis: persistência, leitura e geração de rascunho (sem gravar execução).
import { randomUUID } from 'node:crypto';
import type {
  ProjectDepthCommand,
  ProjectPreparationDraft,
  ProjectTemplate,
  ProjectTemplateContent,
  Scope,
  TaskPriority,
} from '@imperador/contracts';
import { DomainError, record } from '@imperador/domain';
import {
  buildTemplateContent,
  parseProjectTemplateDraftInput,
  projectTemplateDraft,
} from '../../../packages/domain/src/project-templates';
import { iso, type Queryable } from './read-model';

type Row = Record<string, unknown>;
const templateOf = (row: Row): ProjectTemplate => ({
  id: row.id as string,
  scope: row.scope as Scope,
  name: row.name as string,
  description: row.description as string,
  sourceProjectId: (row.source_project_id as string | null) ?? null,
  content: row.content as ProjectTemplateContent,
  version: row.version as number,
  createdAt: iso(row.created_at as string | Date),
  updatedAt: iso(row.updated_at as string | Date),
});
async function loadTemplate(tx: Queryable, owner: string, scope: Scope, id: string, lock = false) {
  const row = (
    await tx.query<Row>(
      `SELECT * FROM project_templates WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL${lock ? ' FOR UPDATE' : ''}`,
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Molde não encontrado neste âmbito.');
  return row;
}

/** Reads the project's current structure: stages, milestones and live top-level tasks. */
export async function snapshotProject(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string,
): Promise<ProjectTemplateContent> {
  const project = (
    await tx.query<{ outcome: string; criteria: string; description: string }>(
      'SELECT outcome,criteria,description FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
      [owner, scope, projectId],
    )
  ).rows[0];
  if (!project) throw new DomainError('NOT_FOUND', 'Projeto não encontrado neste âmbito.');
  const stages = (
    await tx.query<{ id: string; name: string }>(
      'SELECT id,name FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY position,id',
      [owner, scope, projectId],
    )
  ).rows;
  const milestones = (
    await tx.query<{ title: string; criteria: string; dueDate: string | null }>(
      `SELECT title,criteria,to_char(due_date,'YYYY-MM-DD') AS "dueDate" FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY created_at,id`,
      [owner, scope, projectId],
    )
  ).rows;
  const tasks = (
    await tx.query<{
      id: string;
      title: string;
      stageId: string | null;
      dueDate: string | null;
      priority: TaskPriority;
      estimateMinutes: number | null;
      parentId: string | null;
    }>(
      `SELECT id,parent_task_id AS "parentId",title,stage_id AS "stageId",to_char(due_date,'YYYY-MM-DD') AS "dueDate",priority,estimate_minutes AS "estimateMinutes"
       FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL AND archived_at IS NULL
       AND status<>'cancelled' AND followup_id IS NULL AND study_program_id IS NULL
       ORDER BY (parent_task_id IS NOT NULL),position,id`,
      [owner, scope, projectId],
    )
  ).rows;
  const checklist = tasks.length
    ? (
        await tx.query<{ taskId: string; text: string }>(
          `SELECT task_id AS "taskId",text FROM task_checklist WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND subtask_id IS NULL ORDER BY position,id`,
          [owner, scope, tasks.map((t) => t.id)],
        )
      ).rows
    : [];
  const dependencies = tasks.length
    ? (
        await tx.query<{ taskId: string; dependsOnId: string }>(
          'SELECT task_id AS "taskId",depends_on_id AS "dependsOnId" FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND depends_on_id=ANY($3::uuid[])',
          [owner, scope, tasks.map((t) => t.id)],
        )
      ).rows
    : [];
  const followups = (
    await tx.query<{ title: string; intervalDays: 3 | 5 | 7 | 15 | 30; nextCheckDate: string }>(
      `SELECT title,interval_days AS "intervalDays",to_char(next_check_date,'YYYY-MM-DD') AS "nextCheckDate" FROM followups WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL AND status='active' ORDER BY created_at,id`,
      [owner, scope, projectId],
    )
  ).rows;
  return buildTemplateContent({
    ...project,
    followups,
    stages,
    milestones,
    tasks: tasks.map((t) => ({
      ...t,
      dependsOnIds: dependencies.filter((d) => d.taskId === t.id).map((d) => d.dependsOnId),
      checklist: checklist.filter((c) => c.taskId === t.id).map((c) => c.text),
    })),
  });
}

export async function readProjectTemplates(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
): Promise<unknown> {
  const q = record(input, ['view'], ['id', 'draft']);
  if (q.view === 'templates') {
    const rows = (
      await tx.query<Row>(
        'SELECT * FROM project_templates WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY lower(name),id LIMIT 200',
        [owner, scope],
      )
    ).rows;
    return { items: rows.map(templateOf) };
  }
  if (typeof q.id !== 'string') throw new DomainError('VALIDATION_ERROR', 'Identificador inválido.');
  const template = templateOf(await loadTemplate(tx, owner, scope, q.id));
  if (q.view === 'template') return template;
  if (q.view === 'templateDraft') {
    // Pure: the draft goes to POST /api/v1/projects/preview and only project.prepare writes.
    const draft: ProjectPreparationDraft = projectTemplateDraft(
      template.content,
      parseProjectTemplateDraftInput(q.draft),
    );
    return { templateId: template.id, templateVersion: template.version, draft };
  }
  throw new DomainError('VALIDATION_ERROR', 'Consulta de moldes desconhecida.');
}

type TemplateCommand = Extract<
  ProjectDepthCommand,
  { type: 'projectTemplate.save' | 'projectTemplate.delete' }
>;
export async function executeProjectTemplate(
  tx: Queryable,
  owner: string,
  command: TemplateCommand,
  now: string,
  sourceProject?: { id: string; version: number },
) {
  const scope = command.scope;
  if (command.type === 'projectTemplate.delete') {
    const before = await loadTemplate(tx, owner, scope, command.templateId, true);
    if (before.version !== command.expectedVersion)
      throw new DomainError('VERSION_CONFLICT', 'O molde mudou. Reabra a lista antes de excluir.');
    const after = (
      await tx.query<Row>(
        'UPDATE project_templates SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1 RETURNING id,version,deleted_at',
        [before.id, now],
      )
    ).rows[0];
    return {
      entityId: before.id as string,
      projectId: null,
      eventType: 'projectTemplate.deleted' as const,
      before: { id: before.id, name: before.name, version: before.version },
      after,
    };
  }
  if (!sourceProject) throw new DomainError('NOT_FOUND', 'Projeto não encontrado neste âmbito.');
  const content = await snapshotProject(tx, owner, scope, sourceProject.id);
  if (!content.stages.length && !content.milestones.length && !content.tasks.length)
    throw new DomainError(
      'VALIDATION_ERROR',
      'O projeto ainda não tem etapas, marcos ou tarefas para guardar como molde.',
    );
  const duplicate = await tx.query(
    'SELECT 1 FROM project_templates WHERE owner_id=$1 AND scope=$2 AND lower(btrim(name))=lower(btrim($3)) AND deleted_at IS NULL',
    [owner, scope, command.name],
  );
  if (duplicate.rows.length)
    throw new DomainError('DEPENDENCY_CONFLICT', 'Já existe um molde com este nome neste âmbito.');
  const id = randomUUID();
  await tx.query(
    'INSERT INTO project_templates(id,owner_id,scope,name,description,source_project_id,content,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$8)',
    [id, owner, scope, command.name, command.description, sourceProject.id, JSON.stringify(content), now],
  );
  return {
    entityId: id,
    projectId: sourceProject.id,
    eventType: 'projectTemplate.saved' as const,
    before: { projectId: sourceProject.id, projectVersion: sourceProject.version },
    after: {
      id,
      name: command.name,
      counts: {
        stages: content.stages.length,
        milestones: content.milestones.length,
        tasks: content.tasks.length,
      },
    },
  };
}
