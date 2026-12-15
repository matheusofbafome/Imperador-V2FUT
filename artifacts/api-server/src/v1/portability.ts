import type { Transaction } from "@electric-sql/pglite";
import type {
  ExportFile,
  OperationSource,
  PortabilityCommand,
  PortabilityIssue,
  PortabilityPreview,
  Scope,
  ProjectRelation,
  TrashItem,
  TrashPurgePreview,
  TrashPage,
  TrashRestorePreview,
} from "@imperador/contracts";
import {
  assertTaskGraph,
  canonicalJson,
  DomainError,
  integer,
  parseId,
  parsePortabilityFile,
} from "@imperador/domain";
import { assertProjectRelation } from "@imperador/domain/src/project-depth";
import {
  buildExport,
  exportColumnAllowed,
  exportOwnerTable,
  exportTableAllowed,
  sha256,
  verifyExport,
} from "./export";
import {
  portabilitySchema,
  quoteIdent as qi,
  rowKey,
  type PortableTable,
} from "./portability-schema";
import { readTasks, type Queryable } from "./read-model";
import {
  assertLinkedStudyTaskPlans,
  assertLearningSchedule,
  snapshotLearningSchedule,
  snapshotLinkedStudyTaskPlans,
} from "./learning-guard";
import { assertWritable } from "./depth-guard";
import { assertAction } from "./task-planning";
import { recomputeTask } from "./task-activity-state";
import { assertStudyPaths } from "./advanced-studies";

type Row = Record<string, unknown>;
type Schema = Awaited<ReturnType<typeof portabilitySchema>>;
type Pending = { table: PortableTable; row: Row };
const clean = (value: unknown): unknown => {
  if (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  )
    return new Date(value).toISOString();
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, clean(v)]),
    );
  return value;
};
const same = (a: unknown, b: unknown) =>
  canonicalJson(clean(a)) === canonicalJson(clean(b));
const issue = (
  items: PortabilityIssue[],
  message: string,
  table?: string,
  key?: string,
) => {
  if (items.length < 100)
    items.push({
      message,
      ...(table ? { table } : {}),
      ...(key ? { key } : {}),
    });
};
const sourceRow = (raw: Row, owner: string): Row => ({
  ...raw,
  owner_id: owner,
});
const allowedTable = (t: PortableTable, scope: Scope) =>
  exportTableAllowed(t.name, scope) &&
  t.columns.some((c) => c.column_name === "owner_id") &&
  (t.columns.some((c) => c.column_name === "scope") ||
    exportOwnerTable(t.name));
const keyWhere = (table: PortableTable, row: Row, offset = 0) => ({
  sql: table.primaryKey
    .map((k, i) => `${qi(k)}=$${i + 1 + offset}`)
    .join(" AND "),
  values: table.primaryKey.map((k) => row[k]),
});
const auditSummary = (preview: PortabilityPreview) => ({
  newRecords: preview.newRecords,
  identicalRecords: preview.identicalRecords,
  tables: preview.tables,
});

/** Allocates the new operation after imported historical revisions, inside the executor transaction. */
export async function reservePortabilityRevision(
  tx: Queryable,
  owner: string,
  command: PortabilityCommand,
): Promise<void> {
  if (command.type !== "portability.import") return;
  const file = parsePortabilityFile(command.file);
  if (file.manifest.scope !== command.scope || !verifyExport(file).ok)
    throw new DomainError("VALIDATION_ERROR", "Arquivo ou âmbito inválido.");
  let max = 0;
  for (const name of [
    "command_receipts",
    "domain_events",
    "workspace_revisions",
  ])
    for (const raw of file.data[name] ?? []) {
      const n = (raw as Row)?.revision;
      if (
        !Number.isInteger(n) ||
        (n as number) < 0 ||
        (n as number) >= 2_147_483_646
      )
        throw new DomainError(
          "VALIDATION_ERROR",
          "Revisão histórica inválida.",
        );
      max = Math.max(max, n as number);
    }
  await tx.query(
    "UPDATE workspace_revisions SET revision=GREATEST(revision,$3) WHERE owner_id=$1 AND scope=$2",
    [owner, command.scope, max],
  );
}

async function prepare(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
  now: Date,
) {
  const file = parsePortabilityFile(input);
  const schema = await portabilitySchema(tx);
  const current = await buildExport(tx, owner, scope, now);
  const errors: PortabilityIssue[] = [];
  const conflicts: PortabilityIssue[] = [];
  const pending: Pending[] = [];
  const stats: PortabilityPreview["tables"] = [];
  if (file.manifest.scope !== scope)
    issue(errors, "O âmbito do arquivo difere do âmbito escolhido.");
  for (const problem of verifyExport(file).problems) issue(errors, problem);
  if (file.manifest.schemaVersion > current.manifest.schemaVersion)
    issue(
      errors,
      "O arquivo usa um schema mais novo. Atualize o aplicativo antes de importar.",
    );
  const tokenData = { ...current.data };
  delete tokenData.workspace_revisions;
  // The target revision is intentionally not used: the executor reserves its own revision first.
  // Every mutable domain row (including versions/heartbeat/preferences) still binds this preview.
  const previewToken = sha256(
    canonicalJson({
      owner,
      scope,
      schema: current.manifest.schemaVersion,
      file,
      state: tokenData,
    }),
  );
  for (const [name, rows] of Object.entries(file.data)) {
    const table = schema.tables.get(name);
    if (!table || !allowedTable(table, scope) || !table.primaryKey.length) {
      issue(errors, "Tabela não permitida para recuperação.", name);
      continue;
    }
    if (name === "workspace_revisions") continue; // Monotonic runtime clock, never overwritten from a file.
    const count = {
      table: name,
      newRecords: 0,
      identicalRecords: 0,
      conflicts: 0,
    };
    stats.push(count);
    const seen = new Set<string>();
    const actualByKey = new Map(
      (current.data[name] ?? []).map((r) => [
        rowKey(table, r as Row),
        r as Row,
      ]),
    );
    for (const raw of rows) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        issue(errors, "Registro deve ser um objeto.", name);
        continue;
      }
      const original = raw as Row;
      if (
        original.owner_id !== file.manifest.ownerId ||
        ("scope" in original && original.scope !== scope)
      ) {
        issue(
          errors,
          "Registro fora do proprietário ou âmbito declarado.",
          name,
        );
        continue;
      }
      if (
        Object.keys(original).some(
          (key) =>
            !table.columns.some(
              (c) =>
                c.column_name === key && exportColumnAllowed(key, c.data_type),
            ),
        )
      ) {
        issue(errors, "Coluna desconhecida ou sensível no arquivo.", name);
        continue;
      }
      if (
        table.primaryKey.some(
          (k) => original[k] === undefined || original[k] === null,
        )
      ) {
        issue(errors, "Identidade do registro incompleta.", name);
        continue;
      }
      const row = sourceRow(original, owner);
      const key = rowKey(table, row);
      if (seen.has(key)) {
        issue(errors, "Identidade repetida no arquivo.", name, key);
        continue;
      }
      seen.add(key);
      const missing = table.columns.filter(
        (c) =>
          c.is_nullable === "NO" &&
          c.column_default === null &&
          !Object.hasOwn(row, c.column_name),
      );
      if (missing.length) {
        issue(
          errors,
          `Campos obrigatórios ausentes: ${missing.map((c) => c.column_name).join(", ")}.`,
          name,
          key,
        );
        continue;
      }
      let actual = actualByKey.get(key);
      if (!actual) {
        const where = keyWhere(table, row);
        const collision = (
          await tx.query<{ row: Row }>(
            `SELECT to_jsonb(t) AS row FROM ${qi(name)} t WHERE ${where.sql}`,
            where.values,
          )
        ).rows[0];
        if (collision) {
          issue(
            conflicts,
            "A identidade já existe fora desta seleção. Nenhum registro será substituído.",
            name,
            key,
          );
          count.conflicts++;
          continue;
        }
      }
      if (actual) {
        const differing = Object.keys(row).filter(
          (k) => !same(row[k], actual![k]),
        );
        if (differing.length) {
          issue(
            conflicts,
            `Mesmo ID com conteúdo diferente (${differing.join(", ")}).`,
            name,
            key,
          );
          count.conflicts++;
        } else count.identicalRecords++;
      } else {
        count.newRecords++;
        pending.push({ table, row });
      }
    }
  }
  const preview: PortabilityPreview = {
    scope,
    previewToken,
    canImport: false,
    newRecords: stats.reduce((n, t) => n + t.newRecords, 0),
    identicalRecords: stats.reduce((n, t) => n + t.identicalRecords, 0),
    conflicts,
    errors,
    tables: stats,
    warnings: [
      "Credenciais, sessões de autenticação e arquivos binários não são importados. A revisão do espaço só avança; registros existentes nunca são substituídos.",
    ],
  };
  return { file, schema, pending, preview };
}

async function insertRows(tx: Queryable, schema: Schema, pending: Pending[]) {
  const remaining = new Set(pending);
  const byTable = new Map<string, Pending[]>();
  for (const item of pending) {
    if (!byTable.has(item.table.name)) byTable.set(item.table.name, []);
    byTable.get(item.table.name)!.push(item);
  }
  const indexes = new Map<string, Map<string, Pending>>();
  const signature = (cols: string[], row: Row) =>
    canonicalJson(cols.map((k) => row[k]));
  for (const fk of schema.fks) {
    const key = fk.target + ":" + fk.targetColumns.join(",");
    if (!indexes.has(key))
      indexes.set(
        key,
        new Map(
          (byTable.get(fk.target) ?? []).map((n) => [
            signature(fk.targetColumns, n.row),
            n,
          ]),
        ),
      );
  }
  const deferred: Array<{ item: Pending; patch: Row }> = [];
  const waiting = (item: Pending) =>
    schema.fks
      .filter(
        (f) =>
          f.table === item.table.name &&
          !f.deferrable &&
          f.columns.every(
            (c) => item.row[c] !== null && item.row[c] !== undefined,
          ),
      )
      .filter((f) => {
        const target = indexes
          .get(f.target + ":" + f.targetColumns.join(","))
          ?.get(signature(f.columns, item.row));
        return target && remaining.has(target);
      });
  while (remaining.size) {
    let ready = [...remaining].filter((n) => waiting(n).length === 0);
    let patch: Row | undefined;
    if (!ready.length) {
      const candidate = [...remaining].find((n) =>
        waiting(n).every((f) =>
          f.columns.some(
            (k) =>
              k !== "owner_id" &&
              k !== "scope" &&
              n.table.columns.find((c) => c.column_name === k)?.is_nullable ===
                "YES",
          ),
        ),
      );
      if (!candidate)
        throw new DomainError(
          "DEPENDENCY_CONFLICT",
          "O arquivo contém vínculos cíclicos que exigem revisão.",
        );
      patch = {};
      for (const fk of waiting(candidate))
        for (const col of fk.columns)
          if (
            col !== "owner_id" &&
            col !== "scope" &&
            candidate.table.columns.find((c) => c.column_name === col)
              ?.is_nullable === "YES"
          )
            patch[col] = candidate.row[col];
      deferred.push({ item: candidate, patch });
      ready = [candidate];
    }
    for (const item of ready) {
      const row = patch
        ? {
            ...item.row,
            ...Object.fromEntries(Object.keys(patch).map((k) => [k, null])),
          }
        : item.row;
      const fields = Object.keys(row).map(qi).join(",");
      await tx.query(
        `INSERT INTO ${qi(item.table.name)} (${fields}) SELECT ${fields} FROM jsonb_populate_record(NULL::${qi(item.table.name)},$1::jsonb)`,
        [JSON.stringify(row)],
      );
      remaining.delete(item);
    }
  }
  for (const { item, patch } of deferred) {
    const cols = Object.keys(patch);
    const where = keyWhere(item.table, item.row, cols.length);
    await tx.query(
      `UPDATE ${qi(item.table.name)} SET ${cols.map((c, i) => `${qi(c)}=$${i + 1}`).join(",")} WHERE ${where.sql}`,
      [...cols.map((c) => patch[c]), ...where.values],
    );
  }
  await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
  // Verify content, including IDs, states, dates and versions, before the enclosing transaction commits.
  for (const item of pending) {
    const where = keyWhere(item.table, item.row);
    const actual = (
      await tx.query<{ row: Row }>(
        `SELECT to_jsonb(t) AS row FROM ${qi(item.table.name)} t WHERE ${where.sql}`,
        where.values,
      )
    ).rows[0]?.row;
    if (
      !actual ||
      Object.keys(item.row).some((k) => !same(item.row[k], actual[k]))
    )
      throw new DomainError(
        "DEPENDENCY_CONFLICT",
        `A conferência de conteúdo falhou em ${item.table.name}.`,
      );
  }
  await tx.query("SET CONSTRAINTS ALL DEFERRED");
}

async function checkDomain(
  tx: Queryable,
  owner: string,
  scope: Scope,
  pending: Pending[],
) {
  if (pending.some((p) => p.table.name === "project_relations")) {
    const relations = (
      await tx.query<
        Pick<ProjectRelation, "id" | "fromProjectId" | "toProjectId" | "type">
      >(
        'SELECT id,from_project_id AS "fromProjectId",to_project_id AS "toProjectId",type FROM project_relations WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL',
        [owner, scope],
      )
    ).rows;
    const introduced = new Set(
      pending
        .filter((p) => p.table.name === "project_relations")
        .map((p) => p.row.id),
    );
    for (const relation of relations.filter((r) => introduced.has(r.id)))
      assertProjectRelation(
        relations.filter((r) => r.id !== relation.id),
        relation.fromProjectId,
        relation.toProjectId,
        relation.type,
      );
  }
  if (pending.some((p) => p.table.name === "study_paths"))
    await assertStudyPaths(tx, owner);
  if (
    pending.some(
      (p) => p.table.name === "tasks" || p.table.name === "task_dependencies",
    )
  )
    assertTaskGraph(await readTasks(tx, owner, scope));
  if (
    scope === "pessoal" &&
    pending.some(
      (p) => p.table.name === "tasks" || p.table.name === "study_blocks",
    )
  ) {
    const command = { type: "task.create", scope } as never;
    const unchanged = await snapshotLinkedStudyTaskPlans(
      tx as Transaction,
      owner,
      command,
    );
    const introduced = new Set(
      pending
        .filter(
          (p) => p.table.name === "tasks" || p.table.name === "study_blocks",
        )
        .map((p) => p.row.id),
    );
    for (const [id, item] of unchanged ?? [])
      if (introduced.has(item.blockId) || introduced.has(item.taskId))
        unchanged!.delete(id);
    await assertLinkedStudyTaskPlans(
      tx as Transaction,
      owner,
      command,
      unchanged,
    );
  }
  // IDs in study evidence JSON also carry relationships; SQL FKs only cover projected columns.
  const targets: Record<string, string> = {
    subjectId: "study_subjects",
    subjectIds: "study_subjects",
    relatedSubjectIds: "study_subjects",
    prerequisiteSubjectIds: "study_subjects",
    curriculumId: "study_curricula",
    curriculumIds: "study_curricula",
    activityId: "study_activities",
    activityIds: "study_activities",
    blockId: "study_blocks",
    taskId: "tasks",
    taskIds: "tasks",
    referenceId: "knowledge_references",
    referenceIds: "knowledge_references",
    sessionId: "study_sessions",
    evaluationId: "study_evaluations",
    correctsReportId: "study_reports",
  };
  const checked = new Set<string>();
  async function check(value: unknown, key = ""): Promise<void> {
    if (targets[key] && typeof value === "string" && value) {
      const target = targets[key];
      const cache = target + ":" + value;
      if (!checked.has(cache)) {
        if (
          !/^[a-f0-9-]{36}$/i.test(value) ||
          (
            await tx.query(
              `SELECT 1 FROM ${qi(target)} WHERE owner_id=$1 AND scope=$2 AND id=$3`,
              [owner, scope, value],
            )
          ).rows.length === 0
        )
          throw new DomainError(
            "DEPENDENCY_CONFLICT",
            `Vínculo de estudo ausente em ${target}.`,
          );
        checked.add(cache);
      }
    } else if (Array.isArray(value)) {
      for (const item of value) await check(item, key);
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) await check(v, k);
    }
  }
  for (const item of pending.filter((p) => p.table.name.startsWith("study_"))) {
    await check(item.row.data);
    await check(item.row.groups);
    await check(item.row.related_subject_ids, "subjectIds");
    if (
      item.table.name === "study_reviews" &&
      (item.row.data as Row)?.questionId
    ) {
      const data = item.row.data as Row;
      const evaluation = (
        await tx.query<{ data: Row }>(
          "SELECT data FROM study_evaluations WHERE owner_id=$1 AND scope=$2 AND id=$3",
          [owner, scope, item.row.evaluation_id],
        )
      ).rows[0];
      const question = (evaluation?.data.responses as Row[] | undefined)?.find(
        (q) => q.id === data.questionId,
      );
      if (
        !question ||
        (data.activityId && question.activityId !== data.activityId)
      )
        throw new DomainError(
          "DEPENDENCY_CONFLICT",
          "A revisão aponta para uma questão ausente ou de outra atividade.",
        );
    }
    if (item.table.name === "study_sessions") {
      const data = (item.row.data ?? {}) as Row;
      if (data.curriculumId) {
        const curriculum = (
          await tx.query<{ subject_id: string }>(
            `SELECT subject_id FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND id=$3`,
            [owner, scope, data.curriculumId],
          )
        ).rows[0];
        if (!curriculum || curriculum.subject_id !== item.row.subject_id)
          throw new DomainError(
            "DEPENDENCY_CONFLICT",
            "A matéria da sessão diverge do currículo.",
          );
        for (const activityId of Array.isArray(data.activityIds)
          ? data.activityIds
          : []) {
          const activity = (
            await tx.query<{ curriculum_id: string }>(
              `SELECT curriculum_id FROM study_activities WHERE owner_id=$1 AND scope=$2 AND id=$3`,
              [owner, scope, activityId],
            )
          ).rows[0];
          if (activity?.curriculum_id !== data.curriculumId)
            throw new DomainError(
              "DEPENDENCY_CONFLICT",
              "A sessão contém atividade de outro currículo.",
            );
        }
      }
    }
  }
  // SQL has separate uniqueness indexes; the shared focus/study execution invariant spans both.
  if (
    pending.some(
      (p) =>
        p.table.name === "study_sessions" ||
        p.table.name === "focus_executions",
    )
  ) {
    const count =
      (
        await tx.query<{ n: number }>(
          `SELECT ((SELECT count(*) FROM study_sessions WHERE owner_id=$1 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL)+(SELECT count(*) FROM focus_executions WHERE owner_id=$1 AND status='active'))::integer n`,
          [owner],
        )
      ).rows[0]?.n ?? 0;
    if (count > 1)
      throw new DomainError(
        "DEPENDENCY_CONFLICT",
        "A recuperação criaria duas sessões de foco simultâneas.",
      );
  }
}
async function trial(
  tx: Queryable,
  work: () => Promise<void>,
): Promise<string | null> {
  await tx.query("SAVEPOINT portability_validation");
  try {
    await work();
    await tx.query("ROLLBACK TO SAVEPOINT portability_validation");
    await tx.query("RELEASE SAVEPOINT portability_validation");
    return null;
  } catch (error) {
    await tx.query("ROLLBACK TO SAVEPOINT portability_validation");
    await tx.query("RELEASE SAVEPOINT portability_validation");
    if (error instanceof DomainError) return error.message;
    const e = error as { code?: string; constraint?: string };
    if (e.code && /^(22|23)/.test(e.code))
      return `Os dados violam uma regra de integridade${e.constraint ? ` (${e.constraint})` : ""}. Confira vínculos, versões e valores no arquivo.`;
    throw error;
  }
}
export async function previewPortability(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
  now = new Date(),
): Promise<PortabilityPreview> {
  const prepared = await prepare(tx, owner, scope, input, now);
  const { preview } = prepared;
  if (!preview.errors.length && !preview.conflicts.length) {
    const problem = await trial(tx, async () => {
      await insertRows(tx, prepared.schema, prepared.pending);
      await checkDomain(tx, owner, scope, prepared.pending);
    });
    if (problem) issue(preview.errors, problem);
  }
  preview.canImport = !preview.errors.length && !preview.conflicts.length;
  return preview;
}

/** Only soft-deleted domain rows with original identity/version are eligible; no permanent-delete API. */
function recoverable(t: PortableTable, scope: Scope) {
  return (
    allowedTable(t, scope) &&
    ["id", "version", "deleted_at", "updated_at"].every((k) =>
      t.columns.some((c) => c.column_name === k),
    ) &&
    !["command_receipts", "domain_events"].includes(t.name)
  );
}
function trashItem(table: string, row: Row): TrashItem {
  const data =
    row.data && typeof row.data === "object" ? (row.data as Row) : {};
  return {
    table,
    id: String(row.id),
    title: String(
      row.title ??
        row.name ??
        row.description ??
        data.title ??
        data.name ??
        table,
    ),
    version: Number(row.version),
    deletedAt: String(row.deleted_at),
  };
}
export async function readTrash(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: Record<string, unknown>,
): Promise<TrashPage> {
  const offset =
    input.offset === undefined
      ? 0
      : integer(Number(input.offset), "Posição", 0);
  const limit =
    input.limit === undefined
      ? 50
      : Math.min(200, integer(Number(input.limit), "Limite", 1));
  const { tables } = await portabilitySchema(tx);
  const items: TrashItem[] = [];
  for (const t of tables.values())
    if (recoverable(t, scope)) {
      const rows = (
        await tx.query<{ row: Row }>(
          `SELECT to_jsonb(t) row FROM ${qi(t.name)} t WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NOT NULL`,
          [owner, scope],
        )
      ).rows;
      items.push(...rows.map((r) => trashItem(t.name, r.row)));
    }
  items.sort(
    (a, b) =>
      b.deletedAt.localeCompare(a.deletedAt) ||
      a.table.localeCompare(b.table) ||
      a.id.localeCompare(b.id),
  );
  return {
    scope,
    items: items.slice(offset, offset + limit),
    offset,
    nextOffset: offset + limit < items.length ? offset + limit : null,
    total: items.length,
  };
}

const MAX_PURGE_ITEMS = 500;

async function selectedPurgeTargets(
  tx: Queryable,
  schema: Schema,
  owner: string,
  scope: Scope,
  items: Array<{ table: string; id: string }>,
) {
  if (!items.length || items.length > MAX_PURGE_ITEMS)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Selecione de 1 a 500 registros para exclusão permanente.",
    );
  const targets: Array<{ table: PortableTable; row: Row }> = [];
  const seen = new Set<string>();
  for (const item of items) {
    const table = schema.tables.get(item.table);
    if (!table || !purgeable(table, scope))
      throw new DomainError(
        "VALIDATION_ERROR",
        `Registro em ${item.table} não admite exclusão permanente pela lixeira.`,
      );
    const row = (
      await tx.query<{ row: Row }>(
        `SELECT to_jsonb(t) row FROM ${qi(table.name)} t WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NOT NULL`,
        [owner, scope, item.id],
      )
    ).rows[0]?.row;
    if (!row)
      throw new DomainError(
        "NOT_FOUND",
        `Registro em ${table.name} não foi encontrado na lixeira deste âmbito.`,
      );
    const key = `${table.name}:${rowKey(table, row)}`;
    if (seen.has(key))
      throw new DomainError(
        "VALIDATION_ERROR",
        "A seleção contém registros repetidos.",
      );
    seen.add(key);
    targets.push({ table, row });
  }
  return targets;
}

/** Read-only mirror of hardDeleteRow's cascade rules for a selective purge. */
async function collectPurgeDependencies(
  tx: Queryable,
  schema: Schema,
  table: PortableTable,
  row: Row,
  selected: Set<string>,
  visited: Set<string>,
  items: TrashPurgePreview["items"],
): Promise<void> {
  const key = `${table.name}:${rowKey(table, row)}`;
  if (visited.has(key)) return;
  visited.add(key);
  for (const fk of schema.fks.filter((f) => f.target === table.name)) {
    const childTable = schema.tables.get(fk.table);
    if (!childTable) continue;
    // Task dependency rows are removed as part of purging a task, not as
    // independently selected trash records.
    if (childTable.name === "task_dependencies") continue;
    if (
      PURGE_PROTECTED_TABLES.has(childTable.name) ||
      PURGE_PROTECTED_PREFIXES.some((p) => childTable.name.startsWith(p))
    )
      continue;
    const values = fk.targetColumns.map((column) => row[column]);
    if (values.some((value) => value === null || value === undefined)) continue;
    const where = fk.columns
      .map((column, index) => `${qi(column)}=$${index + 1}`)
      .join(" AND ");
    const children = (
      await tx.query<{ row: Row }>(
        `SELECT to_jsonb(t) row FROM ${qi(childTable.name)} t WHERE ${where}`,
        values,
      )
    ).rows.map((result) => result.row);
    const refCols = fk.columns.filter(
      (column) => column !== "owner_id" && column !== "scope",
    );
    const columnMap = new Map(
      childTable.columns.map((column) => [column.column_name, column]),
    );
    const allRefNullable =
      refCols.length > 0 &&
      refCols.every((column) => columnMap.get(column)?.is_nullable === "YES");
    const hasDeletedAt = columnMap.has("deleted_at");
    for (const child of children) {
      if (
        childTable.name === table.name &&
        rowKey(childTable, child) === rowKey(table, row)
      )
        continue;
      if (allRefNullable && (!hasDeletedAt || child.deleted_at === null))
        continue;
      const childKey = `${childTable.name}:${rowKey(childTable, child)}`;
      if (!visited.has(childKey)) {
        await collectPurgeDependencies(
          tx,
          schema,
          childTable,
          child,
          selected,
          visited,
          items,
        );
        if (!selected.has(childKey))
          items.push({
            table: childTable.name,
            id: String(child.id),
            title: trashItem(childTable.name, child).title,
          });
      }
    }
  }
}

async function prepareTrashPurge(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
  schema: Schema,
): Promise<{
  targets: Array<{ table: PortableTable; row: Row }>;
  preview: TrashPurgePreview;
}> {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_PURGE_ITEMS)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Selecione de 1 a 500 registros para conferir a exclusão permanente.",
    );
  const items = input.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new DomainError("VALIDATION_ERROR", "Item da lixeira inválido.");
    const item = entry as Record<string, unknown>;
    if (typeof item.table !== "string" || !/^[a-z_][a-z0-9_]*$/.test(item.table))
      throw new DomainError("VALIDATION_ERROR", "Tipo de registro inválido.");
    return { table: item.table, id: parseId(item.id, "Registro") };
  });
  const targets = await selectedPurgeTargets(tx, schema, owner, scope, items);
  const selected = new Set(
    targets.map(({ table, row }) => `${table.name}:${rowKey(table, row)}`),
  );
  const visited = new Set<string>();
  const dependencies: TrashPurgePreview["items"] = [];
  for (const { table, row } of targets)
    await collectPurgeDependencies(
      tx,
      schema,
      table,
      row,
      selected,
      visited,
      dependencies,
    );
  const selectedItems = targets
    .map(({ table, row }) => ({
      table: table.name,
      key: rowKey(table, row),
    }))
    .sort((a, b) => a.table.localeCompare(b.table) || a.key.localeCompare(b.key));
  const previewItems = [...dependencies].sort(
    (a, b) => a.table.localeCompare(b.table) || a.id.localeCompare(b.id),
  );
  const previewToken = sha256(
    canonicalJson({
      owner,
      scope,
      selectedItems,
      dependencies: previewItems,
    }),
  );
  return {
    targets,
    preview: { scope, previewToken, items: previewItems },
  };
}

export async function previewTrashPurge(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
): Promise<TrashPurgePreview> {
  const schema = await portabilitySchema(tx);
  return (await prepareTrashPurge(tx, owner, scope, input, schema)).preview;
}

async function restorePreparation(
  tx: Queryable,
  owner: string,
  scope: Scope,
  tableName: string,
  id: string,
  now: Date,
) {
  const schema = await portabilitySchema(tx);
  const table = schema.tables.get(tableName);
  if (!table || !recoverable(table, scope))
    throw new DomainError(
      "VALIDATION_ERROR",
      "Este tipo de registro não admite restauração pela lixeira.",
    );
  const row = (
    await tx.query<{ row: Row }>(
      `SELECT to_jsonb(t) row FROM ${qi(table.name)} t WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NOT NULL`,
      [owner, scope, parseId(id, "Registro")],
    )
  ).rows[0]?.row;
  if (!row)
    throw new DomainError(
      "NOT_FOUND",
      "Registro não encontrado na lixeira deste âmbito.",
    );
  const dependencies: TrashRestorePreview["dependencies"] = [];
  const problems: string[] = [];
  for (const fk of schema.fks.filter(
    (f) =>
      f.table === table.name &&
      f.target !== "owners" &&
      f.target !== "workspace_revisions" &&
      f.columns.every((c) => row[c] !== null && row[c] !== undefined),
  )) {
    const parent = (
      await tx.query<{ row: Row }>(
        `SELECT to_jsonb(t) row FROM ${qi(fk.target)} t WHERE ${fk.targetColumns.map((c, i) => `${qi(c)}=$${i + 1}`).join(" AND ")}`,
        fk.columns.map((c) => row[c]),
      )
    ).rows[0]?.row;
    if (!parent || parent.deleted_at)
      problems.push(`Restaure primeiro o vínculo em ${fk.target}.`);
    if (parent)
      dependencies.push({
        table: fk.target,
        id: String(parent.id ?? parent.operation_id ?? ""),
        title: String(parent.name ?? parent.title ?? fk.target),
      });
  }
  const current = await buildExport(tx, owner, scope, now);
  delete current.data.workspace_revisions;
  const preview: TrashRestorePreview = {
    scope,
    item: trashItem(table.name, row),
    previewToken: sha256(
      canonicalJson({
        owner,
        scope,
        table: table.name,
        id,
        row,
        state: current.data,
      }),
    ),
    canRestore: false,
    problems,
    dependencies,
  };
  return { schema, table, row, preview };
}
async function restoreRow(
  tx: Queryable,
  owner: string,
  scope: Scope,
  table: PortableTable,
  row: Row,
  now: Date,
) {
  const scheduleCommand = { type: "task.create", scope } as never;
  const before = await snapshotLearningSchedule(
    tx as Transaction,
    owner,
    scheduleCommand,
    now.toISOString(),
  );
  if (table.name === "task_activity") {
    await assertWritable(tx as Transaction, owner, {
      type: "activity.update",
      scope,
      activityId: String(row.id),
      expectedVersion: Number(row.version),
    });
    if (row.kind === "complete")
      await assertAction(
        tx as Transaction,
        owner,
        scope,
        String(row.task_id),
        true,
      );
  }
  await tx.query(
    `UPDATE ${qi(table.name)} SET deleted_at=NULL,version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
    [owner, scope, row.id, now.toISOString()],
  );
  if (table.name === "task_activity")
    await recomputeTask(
      tx as Transaction,
      owner,
      scope,
      String(row.task_id),
      now.toISOString(),
    );
  await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
  await checkDomain(tx, owner, scope, [{ table, row }]);
  await assertLearningSchedule(
    tx as Transaction,
    owner,
    scheduleCommand,
    now.toISOString(),
    before,
  );
  if (table.name === "task_checklist") {
    const bad = (
      await tx.query(
        `SELECT 1 FROM task_checklist c JOIN tasks t ON t.owner_id=c.owner_id AND t.scope=c.scope AND t.id=c.task_id WHERE c.owner_id=$1 AND c.scope=$2 AND c.id=$3 AND NOT c.done AND t.status='completed'`,
        [owner, scope, row.id],
      )
    ).rows.length;
    if (bad)
      throw new DomainError(
        "DEPENDENCY_CONFLICT",
        "Reabra a tarefa antes de restaurar um item pendente do checklist.",
      );
  }
  await tx.query("SET CONSTRAINTS ALL DEFERRED");
  if (table.name === "task_activity")
    return (
      await tx.query<{ id: string; status: string; version: number }>(
        "SELECT id,status,version FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3",
        [owner, scope, row.task_id],
      )
    ).rows[0];
  return undefined;
}
export async function previewTrashRestore(
  tx: Queryable,
  owner: string,
  scope: Scope,
  table: string,
  id: string,
  now = new Date(),
): Promise<TrashRestorePreview> {
  const p = await restorePreparation(tx, owner, scope, table, id, now);
  if (!p.preview.problems.length) {
    const error = await trial(tx, async () => {
      p.preview.taskEffect = await restoreRow(
        tx,
        owner,
        scope,
        p.table,
        p.row,
        now,
      );
    });
    if (error) p.preview.problems.push(error);
  }
  p.preview.canRestore = !p.preview.problems.length;
  return p.preview;
}
const PURGE_PROTECTED_PREFIXES = ["finance_"];
const PURGE_PROTECTED_TABLES = new Set([
  "owners",
  "owner_credentials",
  "owner_sessions",
  "workspace_revisions",
  "command_receipts",
  "domain_events",
  "audit_entries",
]);

function purgeable(table: PortableTable, scope: Scope): boolean {
  if (PURGE_PROTECTED_TABLES.has(table.name)) return false;
  if (PURGE_PROTECTED_PREFIXES.some((p) => table.name.startsWith(p)))
    return false;
  return recoverable(table, scope);
}

async function hardDeleteRow(
  tx: Queryable,
  schema: Schema,
  table: PortableTable,
  row: Row,
  visited: Set<string>,
  removedTables = new Set<string>(),
): Promise<number> {
  const key = `${table.name}:${rowKey(table, row)}`;
  if (visited.has(key)) return 0;
  visited.add(key);

  let removed = 0;
  if (table.name === "tasks") {
    await tx.query(
      "DELETE FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND (task_id=$3 OR depends_on_id=$3)",
      [row.owner_id, row.scope, row.id],
    );
  }
  const incoming = schema.fks.filter((f) => f.target === table.name);
  for (const fk of incoming) {
    const childTable = schema.tables.get(fk.table);
    if (!childTable) continue;
    const matchValues = fk.targetColumns.map((tc) => row[tc]);
    if (matchValues.some((v) => v === null || v === undefined)) continue;

    const where = fk.columns
      .map((c, i) => `${qi(c)}=$${i + 1}`)
      .join(" AND ");
    if (PURGE_PROTECTED_TABLES.has(childTable.name)) {
      // Keep audit history, but detach its nullable project reference before
      // purging that project. Protected records must never be recursively deleted.
      if (childTable.name === "domain_events" && fk.columns.includes("project_id")) {
        await tx.query(
          `UPDATE ${qi(childTable.name)} SET "project_id"=NULL WHERE ${where}`,
          matchValues,
        );
      }
      continue;
    }
    if (PURGE_PROTECTED_PREFIXES.some((p) => childTable.name.startsWith(p)))
      continue;

    const children = (
      await tx.query<{ row: Row }>(
        `SELECT to_jsonb(t) row FROM ${qi(childTable.name)} t WHERE ${where}`,
        matchValues,
      )
    ).rows.map((r) => r.row);
    if (!children.length) continue;

    const refCols = fk.columns.filter(
      (c) => c !== "owner_id" && c !== "scope",
    );
    const colMap = new Map(childTable.columns.map((c) => [c.column_name, c]));
    const allRefNullable =
      refCols.length > 0 &&
      refCols.every((c) => colMap.get(c)?.is_nullable === "YES");
    const hasDeletedAt = colMap.has("deleted_at");

    for (const child of children) {
      const childIsSelf =
        childTable.name === table.name &&
        rowKey(childTable, child) === rowKey(table, row);
      if (childIsSelf) continue;

      const pkWhere = childTable.primaryKey
        .map((c, i) => `${qi(c)}=$${i + 1}`)
        .join(" AND ");
      const pkValues = childTable.primaryKey.map((c) => child[c]);

      if (allRefNullable && (!hasDeletedAt || child.deleted_at === null)) {
        // Preserva registros ativos: apenas limpa a coluna de vínculo anulável.
        await tx.query(
          `UPDATE ${qi(childTable.name)} SET ${refCols.map((c) => `${qi(c)}=NULL`).join(", ")} WHERE ${pkWhere}`,
          pkValues,
        );
      } else {
        removed += await hardDeleteRow(
          tx,
          schema,
          childTable,
          child,
          visited,
          removedTables,
        );
      }
    }
  }

  const pkWhere = table.primaryKey
    .map((c, i) => `${qi(c)}=$${i + 1}`)
    .join(" AND ");
  const pkValues = table.primaryKey.map((c) => row[c]);
  const del = await tx.query(
    `DELETE FROM ${qi(table.name)} WHERE ${pkWhere}`,
    pkValues,
  );
  const deletedRows = del.affectedRows ?? 1;
  if (deletedRows > 0) removedTables.add(table.name);
  return removed + deletedRows;
}

export async function executePortability(
  tx: Queryable,
  owner: string,
  command: PortabilityCommand,
  now: string,
  source: OperationSource,
) {
  if (source !== "user")
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "Importação, restauração e exclusão permanente exigem confirmação humana nas Configurações.",
    );
  if (command.type === "portability.purge") {
    const schema = await portabilitySchema(tx);
    const table = schema.tables.get(command.table);
    if (!table || !purgeable(table, command.scope))
      throw new DomainError(
        "VALIDATION_ERROR",
        "Este tipo de registro não admite exclusão permanente pela lixeira.",
      );
    const row = (
      await tx.query<{ row: Row }>(
        `SELECT to_jsonb(t) row FROM ${qi(table.name)} t WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NOT NULL`,
        [owner, command.scope, command.id],
      )
    ).rows[0]?.row;
    if (!row)
      throw new DomainError(
        "NOT_FOUND",
        "Registro não encontrado na lixeira deste âmbito.",
      );
    if (Number(row.version) !== command.expectedVersion)
      throw new DomainError(
        "VERSION_CONFLICT",
        "Este registro mudou. Atualize a lixeira antes de excluir permanentemente.",
      );
    const before = trashItem(table.name, row);
    const removedRows = await hardDeleteRow(
      tx,
      schema,
      table,
      row,
      new Set<string>(),
    );
    await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
    await tx.query("SET CONSTRAINTS ALL DEFERRED");
    return {
      entityId: command.id,
      projectId: typeof row.project_id === "string" ? row.project_id : null,
      eventType: "portability.purged" as const,
      before,
      after: {
        table: table.name,
        id: command.id,
        purged: true,
        removedRows,
      },
    };
  }
  if (command.type === "portability.purgeAll") {
    const schema = await portabilitySchema(tx);
    let targets: Array<{ table: PortableTable; row: Row }> = [];
    if (command.items !== undefined) {
      const prepared = await prepareTrashPurge(
        tx,
        owner,
        command.scope,
        command.items,
        schema,
      );
      if (prepared.preview.previewToken !== command.previewToken)
        throw new DomainError(
          "DEPENDENCY_CONFLICT",
          "Os vínculos mudaram desde a prévia. Confira a lista atualizada e confirme novamente.",
        );
      targets = prepared.targets;
    } else {
      for (const table of schema.tables.values()) {
        if (!purgeable(table, command.scope)) continue;
        const rows = (
          await tx.query<{ row: Row }>(
            `SELECT to_jsonb(t) row FROM ${qi(table.name)} t WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NOT NULL`,
            [owner, command.scope],
          )
        ).rows;
        for (const r of rows) targets.push({ table, row: r.row });
      }
    }
    const visited = new Set<string>();
    let purgedCount = 0;
    let removedRows = 0;
    const removedTables = new Set<string>();
    for (const { table, row } of targets) {
      const key = `${table.name}:${rowKey(table, row)}`;
      if (visited.has(key)) continue;
      const stillThere = (
        await tx.query<{ row: Row }>(
          `SELECT to_jsonb(t) row FROM ${qi(table.name)} t WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NOT NULL`,
          [owner, command.scope, row.id],
        )
      ).rows[0]?.row;
      if (!stillThere) continue;
      removedRows += await hardDeleteRow(
        tx,
        schema,
        table,
        stillThere,
        visited,
        removedTables,
      );
      purgedCount += 1;
    }
    await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
    await tx.query("SET CONSTRAINTS ALL DEFERRED");
    return {
      entityId: owner,
      projectId: null,
      eventType: "portability.purged_all" as const,
      before: { scope: command.scope, requested: targets.length },
      after: {
        scope: command.scope,
        purgedCount,
        removedRows,
        tables: [...removedTables].sort(),
      },
    };
  }
  if (command.type === "portability.import") {
    const prepared = await prepare(
      tx,
      owner,
      command.scope,
      command.file,
      new Date(now),
    );
    const p = prepared.preview;
    if (p.previewToken !== command.previewToken)
      throw new DomainError(
        "VERSION_CONFLICT",
        "Os dados ou o arquivo mudaram. Confira uma nova prévia.",
      );
    if (p.errors.length || p.conflicts.length)
      throw new DomainError(
        "DEPENDENCY_CONFLICT",
        "A prévia contém erros ou conflitos. Nada foi importado.",
      );
    const problem = await trial(tx, async () => {
      await insertRows(tx, prepared.schema, prepared.pending);
      await checkDomain(tx, owner, command.scope, prepared.pending);
    });
    if (problem) throw new DomainError("DEPENDENCY_CONFLICT", problem);
    await insertRows(tx, prepared.schema, prepared.pending);
    await checkDomain(tx, owner, command.scope, prepared.pending);
    return {
      entityId: owner,
      projectId: null,
      eventType: "portability.imported" as const,
      before: null,
      after: {
        ...auditSummary(p),
        verified: true,
        sha256: command.file.manifest.sha256,
      },
    };
  }
  const p = await restorePreparation(
    tx,
    owner,
    command.scope,
    command.table,
    command.id,
    new Date(now),
  );
  if (
    p.preview.previewToken !== command.previewToken ||
    Number(p.row.version) !== command.expectedVersion
  )
    throw new DomainError(
      "VERSION_CONFLICT",
      "O registro ou seus vínculos mudaram. Confira uma nova prévia.",
    );
  if (p.preview.problems.length)
    throw new DomainError("DEPENDENCY_CONFLICT", p.preview.problems.join(" "));
  const taskEffect = await restoreRow(
    tx,
    owner,
    command.scope,
    p.table,
    p.row,
    new Date(now),
  );
  return {
    entityId: command.id,
    projectId: typeof p.row.project_id === "string" ? p.row.project_id : null,
    eventType: "portability.restored" as const,
    before: {
      table: command.table,
      id: command.id,
      version: p.row.version,
      deletedAt: p.row.deleted_at,
    },
    after: {
      table: command.table,
      id: command.id,
      version: Number(p.row.version) + 1,
      deletedAt: null,
      verified: true,
      ...(taskEffect ? { taskEffect } : {}),
    },
  };
}
