import { randomUUID, createHash } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { Scope } from '@imperador/contracts';
import type { StudiesEvent } from '@imperador/contracts/src/studies';
import { DomainError } from '@imperador/domain';
import type { Queryable } from './read-model';
export type StudyTable =
  | 'study_paths'
  | 'study_materials'
  | 'study_curricula'
  | 'study_activities'
  | 'study_blocks'
  | 'study_sessions'
  | 'study_evaluations'
  | 'study_reviews';
export interface StudiesExecutionResult {
  entityId: string;
  projectId: string | null;
  eventType: StudiesEvent;
  before: unknown;
  after: unknown;
}
export interface StudyRow extends Record<string, unknown> {
  id: string;
  owner_id: string;
  scope: Scope;
  data: Record<string, unknown>;
  version: number;
  archived_at: Date | string | null;
  deleted_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  subject_id?: string;
  curriculum_id?: string;
  reference_id?: string | null;
  project_id?: string | null;
  task_id?: string | null;
  status?: string;
  date?: Date | string;
  position?: number;
  planned_date?: Date | string;
}
export const failStudy = (
  code: ConstructorParameters<typeof DomainError>[0],
  message: string,
): never => {
  throw new DomainError(code, message);
};
export const stamp = (value: unknown): string | null =>
  value == null ? null : value instanceof Date ? value.toISOString() : String(value);
export const civil = (value: unknown): string | null => stamp(value)?.slice(0, 10) ?? null;
export const studyHash = (value: unknown) =>
  createHash('sha256').update(stable(value)).digest('hex');
function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable((value as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}
export function studyEntity<T>(row: StudyRow): T {
  return {
    ...row.data,
    ...Object.fromEntries(
      Object.entries({ subject_id: 'subjectId', curriculum_id: 'curriculumId', task_id: 'taskId', block_id: 'blockId', reference_id: 'referenceId', project_id: 'projectId', status: 'status' })
        .filter(([column]) => Object.hasOwn(row, column))
        .map(([column, field]) => [field, (row as unknown as Record<string, unknown>)[column]]),
    ),
    id: row.id,
    scope: row.scope,
    version: row.version,
    archivedAt: stamp(row.archived_at),
    createdAt: stamp(row.created_at),
    updatedAt: stamp(row.updated_at),
  } as T;
}
export async function studyLoad(
  tx: Queryable,
  owner: string,
  table: string,
  id: string,
  version?: number,
): Promise<StudyRow> {
  const row = (
    await tx.query<StudyRow>(
      `SELECT * FROM ${table} WHERE owner_id=$1 AND scope='pessoal' AND id=$2 AND deleted_at IS NULL`,
      [owner, id],
    )
  ).rows[0];
  if (!row) failStudy('NOT_FOUND', 'Registro de Estudos não encontrado neste âmbito.');
  if (version !== undefined && row.version !== version)
    failStudy('VERSION_CONFLICT', 'O registro mudou. Confira a versão atual.');
  return row;
}
export function studyActive(row: StudyRow) {
  if (row.archived_at || row.deleted_at)
    failStudy('INVALID_STATE', 'Restaure o registro antes de usá-lo.');
}
export async function studyParent(
  tx: Queryable,
  owner: string,
  table: string,
  id: string | null | undefined,
) {
  if (!id) return null;
  const row = await studyLoad(tx, owner, table, id);
  studyActive(row);
  if (table === 'projects' && ['paused', 'abandoned', 'completed'].includes(String(row.lifecycle)))
    failStudy('INVALID_STATE', 'O projeto precisa estar ativo.');
  if (table === 'tasks' && ['completed', 'cancelled'].includes(String(row.status)))
    failStudy('INVALID_STATE', 'Reabra a tarefa antes de iniciar um estudo vinculado.');
  return row;
}
export async function studyInsert(
  tx: Transaction,
  owner: string,
  table: StudyTable,
  data: object,
  columns: Record<string, unknown>,
  now: Date,
  id = randomUUID(),
) {
  const entries = Object.entries(columns),
    names = entries.map(([key]) => key),
    values = entries.map(([, value]) => value);
  await tx.query(
    `INSERT INTO ${table}(id,owner_id,scope,data,created_at,updated_at${names.length ? ',' + names.join(',') : ''}) VALUES($1,$2,'pessoal',$3::jsonb,$4,$4${values.map((_, i) => ',$' + (i + 5)).join('')})`,
    [id, owner, JSON.stringify(data), now.toISOString(), ...values],
  );
  return studyLoad(tx, owner, table, id);
}
export async function studySave(
  tx: Transaction,
  owner: string,
  table: StudyTable,
  row: StudyRow,
  data: object,
  columns: Record<string, unknown>,
  now: Date,
) {
  const entries = Object.entries(columns);
  const saved = (
    await tx.query<StudyRow>(
      `UPDATE ${table} SET data=$3::jsonb,version=version+1,updated_at=$4${entries.map(([k], i) => ',' + k + '=$' + (i + 5)).join('')} WHERE owner_id=$1 AND scope='pessoal' AND id=$2 AND version=$${entries.length + 5} RETURNING *`,
      [
        owner,
        row.id,
        JSON.stringify(data),
        now.toISOString(),
        ...entries.map(([, v]) => v),
        row.version,
      ],
    )
  ).rows[0];
  if (!saved) failStudy('VERSION_CONFLICT', 'O registro mudou. Confira a versão atual.');
  return saved;
}
export async function studyRevision(tx: Queryable, owner: string) {
  return (
    (
      await tx.query<{ revision: number }>(
        "SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope='pessoal'",
        [owner],
      )
    ).rows[0]?.revision ?? 0
  );
}
export async function assertStudyProjectSubject(
  tx: Queryable,
  owner: string,
  subjectId: string,
  projectId: string | null,
) {
  await studyParent(tx, owner, 'study_subjects', subjectId);
  if (projectId) {
    await studyParent(tx, owner, 'projects', projectId);
    const linked = (
      await tx.query(
        "SELECT 1 FROM study_subject_projects WHERE owner_id=$1 AND scope='pessoal' AND subject_id=$2 AND project_id=$3",
        [owner, subjectId, projectId],
      )
    ).rows.length;
    if (!linked)
      failStudy(
        'DEPENDENCY_CONFLICT',
        'Vincule esta matéria ao projeto antes de planejar o currículo.',
      );
  }
}
export async function assertStudyReferences(tx: Queryable, owner: string, ids: string[]) {
  for (const id of new Set(ids)) await studyParent(tx, owner, 'knowledge_references', id);
}
