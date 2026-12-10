// V2 — Restauração e verificação profunda de dados exportados em ambiente descartável.
// Não presume sucesso pela contagem de linhas: valida SHA-256, compara campos/versões registro a registro
// e verifica integridade relacional (FKs e vínculos lógicos entre entidades).
import { createHash } from 'node:crypto';
import type { ExportFile, Scope } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import type { Transaction } from '@electric-sql/pglite';
import { verifyExport } from './export';
import type { Queryable } from './read-model';

const SAFE_IDENT = /^[a-z_][a-z0-9_]*$/;

interface ColumnMeta {
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: 'YES' | 'NO';
}

interface ForeignKeyEdge {
  table_name: string;
  column_name: string;
  ref_table: string;
}

export interface RestoreResult {
  scope: Scope;
  restoredTables: string[];
  restoredRows: number;
  skippedTables: string[];
}

export interface RecoveryVerificationResult {
  ok: boolean;
  verifiedTables: string[];
  verifiedRecords: number;
  verifiedRelations: number;
  mismatches: string[];
}

async function loadTableColumns(tx: Queryable): Promise<Map<string, ColumnMeta[]>> {
  const { rows } = await tx.query<ColumnMeta & { table_name: string }>(
    `SELECT c.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      ORDER BY c.table_name, c.ordinal_position`,
  );
  const map = new Map<string, ColumnMeta[]>();
  for (const row of rows) {
    const list = map.get(row.table_name) ?? [];
    list.push({
      column_name: row.column_name,
      data_type: row.data_type,
      udt_name: row.udt_name,
      is_nullable: row.is_nullable,
    });
    map.set(row.table_name, list);
  }
  return map;
}

async function loadForeignKeys(tx: Queryable): Promise<ForeignKeyEdge[]> {
  const { rows } = await tx.query<ForeignKeyEdge>(
    `SELECT tc.table_name, kcu.column_name, ccu.table_name AS ref_table
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'`,
  );
  return rows;
}

function topologicalOrder(tables: string[], fks: ForeignKeyEdge[]): string[] {
  const tableSet = new Set(tables);
  const deps = new Map<string, Set<string>>();
  for (const t of tables) deps.set(t, new Set());
  for (const fk of fks) {
    if (!tableSet.has(fk.table_name) || !tableSet.has(fk.ref_table)) continue;
    if (fk.table_name === fk.ref_table) continue;
    deps.get(fk.table_name)!.add(fk.ref_table);
  }
  const ordered: string[] = [];
  const remaining = new Set(tables);
  while (remaining.size > 0) {
    const ready = [...remaining]
      .filter((t) => [...deps.get(t)!].every((d) => !remaining.has(d)))
      .sort();
    if (ready.length === 0) {
      // Quebra ciclos determinísticamente (ex.: tasks <-> task_recurrences).
      const next = [...remaining].sort()[0]!;
      ordered.push(next);
      remaining.delete(next);
    } else {
      for (const t of ready) {
        ordered.push(t);
        remaining.delete(t);
      }
    }
  }
  return ordered;
}

function normalizeComparable(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    // Normaliza timestamps ISO (com +00:00 vs Z e zeros de milissegundos) para comparação exata.
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
      const ms = Date.parse(value);
      if (!Number.isNaN(ms)) return new Date(ms).toISOString();
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(normalizeComparable);
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, normalizeComparable(v)]);
    return Object.fromEntries(entries);
  }
  return value;
}

function formatParamValue(col: ColumnMeta, raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  if (col.data_type === 'jsonb' || col.data_type === 'json') {
    return typeof raw === 'string' ? raw : JSON.stringify(raw);
  }
  return raw;
}

/**
 * Restaura um ExportFile verificado dentro de uma transação em banco descartável.
 * Verifica o SHA-256 do manifesto antes de gravar qualquer linha.
 */
export async function restoreScopeExport(
  tx: Transaction,
  targetOwnerId: string,
  exportFile: ExportFile,
): Promise<RestoreResult> {
  const check = verifyExport(exportFile);
  if (!check.ok) {
    throw new DomainError('VALIDATION_ERROR', `Exportação inválida para restauração: ${check.problems.join(' ')}`);
  }

  const colMap = await loadTableColumns(tx);
  const fks = await loadForeignKeys(tx);
  const exportTables = Object.keys(exportFile.data).filter((t) => SAFE_IDENT.test(t) && colMap.has(t));
  const ordered = topologicalOrder(exportTables, fks);

  const restoredTables: string[] = [];
  const skippedTables: string[] = [];
  let restoredRows = 0;

  // Deferimos colunas auto-referenciadas (como tasks.parent_task_id) para um segundo passe.
  const selfFkColsByTable = new Map<string, Set<string>>();
  for (const fk of fks) {
    if (fk.table_name === fk.ref_table) {
      const set = selfFkColsByTable.get(fk.table_name) ?? new Set<string>();
      set.add(fk.column_name);
      selfFkColsByTable.set(fk.table_name, set);
    }
  }
  const deferredUpdates: Array<{ table: string; id: string; col: string; value: unknown }> = [];

  for (const table of ordered) {
    const rawRows = exportFile.data[table] as Array<Record<string, unknown>>;
    if (!Array.isArray(rawRows) || rawRows.length === 0) continue;
    const cols = colMap.get(table)!;
    const colByName = new Map(cols.map((c) => [c.column_name, c]));

    // Em command_receipts, request_hash é removido pela política de privacidade da exportação:
    // sintetizamos um hash determinístico para restaurar a integridade referencial de domain_events e task_activity.
    const synthesizeReceiptHash =
      table === 'command_receipts' &&
      !Object.hasOwn(rawRows[0]!, 'request_hash') &&
      colByName.has('request_hash');

    const sample = rawRows[0]!;
    const missingRequired = cols.filter(
      (c) =>
        c.is_nullable === 'NO' &&
        !Object.hasOwn(sample, c.column_name) &&
        c.column_name !== 'owner_id' &&
        !(synthesizeReceiptHash && c.column_name === 'request_hash'),
    );
    if (missingRequired.length > 0) {
      skippedTables.push(table);
      continue;
    }

    const selfCols = selfFkColsByTable.get(table) ?? new Set<string>();
    for (const rawRow of rawRows) {
      const row: Record<string, unknown> = { ...rawRow };
      if (colByName.has('owner_id')) row.owner_id = targetOwnerId;
      if (synthesizeReceiptHash) {
        row.request_hash = createHash('sha256')
          .update(`restored-from-export:${String(row.operation_id ?? '')}`)
          .digest('hex');
      }

      const insertCols: string[] = [];
      const placeholders: string[] = [];
      const values: unknown[] = [];

      for (const col of cols) {
        if (!Object.hasOwn(row, col.column_name)) continue;
        let val = row[col.column_name];
        if (
          col.is_nullable === 'YES' &&
          selfCols.has(col.column_name) &&
          val !== null &&
          val !== undefined &&
          typeof row.id === 'string'
        ) {
          deferredUpdates.push({ table, id: row.id, col: col.column_name, value: val });
          val = null;
        }
        insertCols.push(`"${col.column_name}"`);
        values.push(formatParamValue(col, val));
        placeholders.push(`$${values.length}`);
      }

      const updateOnConflict =
        table === 'workspace_revisions'
          ? ' ON CONFLICT (owner_id, scope) DO UPDATE SET revision = EXCLUDED.revision'
          : table === 'owner_settings' || table === 'scheduling_policies' || table === 'atena_settings' || table === 'study_settings'
            ? ` ON CONFLICT (owner_id) DO UPDATE SET ${insertCols
                .filter((c) => c !== '"owner_id"')
                .map((c) => `${c} = EXCLUDED.${c}`)
                .join(', ')}`
            : ' ON CONFLICT DO NOTHING';

      await tx.query(
        `INSERT INTO "${table}" (${insertCols.join(', ')}) VALUES (${placeholders.join(', ')})${updateOnConflict}`,
        values,
      );
      restoredRows += 1;
    }
    restoredTables.push(table);
  }

  for (const patch of deferredUpdates) {
    await tx.query(`UPDATE "${patch.table}" SET "${patch.col}" = $2 WHERE id = $1`, [patch.id, patch.value]);
  }

  // Garante workspace_revisions coerente com a maior revisão restaurada.
  const maxRev = (
    await tx.query<{ max_rev: number }>(
      `SELECT COALESCE(MAX(revision), 0)::integer AS max_rev FROM domain_events WHERE owner_id = $1 AND scope = $2`,
      [targetOwnerId, exportFile.manifest.scope],
    )
  ).rows[0]?.max_rev ?? 0;
  if (maxRev > 0) {
    await tx.query(
      `UPDATE workspace_revisions SET revision = GREATEST(revision, $3) WHERE owner_id = $1 AND scope = $2`,
      [targetOwnerId, exportFile.manifest.scope, maxRev],
    );
  }

  return {
    scope: exportFile.manifest.scope,
    restoredTables,
    restoredRows,
    skippedTables,
  };
}

/**
 * Verificação profunda pós-restauração: valida conteúdo campo a campo (IDs, versões, valores)
 * e integridade de relacionamentos — nunca presume sucesso apenas pela contagem de linhas.
 */
export async function verifyRestoredScope(
  tx: Queryable,
  targetOwnerId: string,
  exportFile: ExportFile,
  skippedTables: readonly string[] = [],
): Promise<RecoveryVerificationResult> {
  const mismatches: string[] = [];
  const check = verifyExport(exportFile);
  if (!check.ok) {
    return {
      ok: false,
      verifiedTables: [],
      verifiedRecords: 0,
      verifiedRelations: 0,
      mismatches: check.problems,
    };
  }

  const colMap = await loadTableColumns(tx);
  const scope = exportFile.manifest.scope;
  const skipped = new Set(skippedTables);
  const verifiedTables: string[] = [];
  let verifiedRecords = 0;

  for (const [table, expectedRowsRaw] of Object.entries(exportFile.data)) {
    if (skipped.has(table) || !SAFE_IDENT.test(table) || !colMap.has(table)) continue;
    const expectedRows = expectedRowsRaw as Array<Record<string, unknown>>;
    if (expectedRows.length === 0) continue;

    const cols = colMap.get(table)!;
    const colNames = cols.map((c) => c.column_name);
    const hasScope = colNames.includes('scope');
    const order = colNames.includes('id') ? 't.id' : 't::text';

    const actualRows = (
      await tx.query<{ row: Record<string, unknown> }>(
        `SELECT to_jsonb(t) AS row FROM "${table}" t WHERE t.owner_id = $1${hasScope ? ' AND t.scope = $2' : ''} ORDER BY ${order}`,
        hasScope ? [targetOwnerId, scope] : [targetOwnerId],
      )
    ).rows.map((r) => r.row);

    if (actualRows.length !== expectedRows.length) {
      mismatches.push(`Tabela ${table}: esperado ${expectedRows.length} registros, encontrado ${actualRows.length}.`);
      continue;
    }

    const keysToCheck = Object.keys(expectedRows[0]!).filter((k) => k !== 'owner_id');
    const actualById = colNames.includes('id')
      ? new Map(actualRows.map((r) => [String(r.id), r]))
      : null;

    for (let i = 0; i < expectedRows.length; i += 1) {
      const exp = expectedRows[i]!;
      const act = actualById ? actualById.get(String(exp.id)) : actualRows[i];
      if (!act) {
        mismatches.push(`Tabela ${table}: registro id=${String(exp.id)} ausente após restauração.`);
        continue;
      }
      for (const key of keysToCheck) {
        const expNorm = JSON.stringify(normalizeComparable(exp[key]));
        const actNorm = JSON.stringify(normalizeComparable(act[key]));
        if (expNorm !== actNorm) {
          mismatches.push(
            `Tabela ${table} (id=${String(exp.id ?? i)}): campo ${key} diverge (${expNorm} !== ${actNorm}).`,
          );
        }
      }
      verifiedRecords += 1;
    }
    verifiedTables.push(table);
  }

  // Verificação explícita de relacionamentos críticos no banco restaurado.
  const relationChecks: Array<{ name: string; sql: string }> = [
    {
      name: 'tasks.project_id -> projects.id',
      sql: `SELECT count(*)::integer AS broken FROM tasks t
            LEFT JOIN projects p ON p.id = t.project_id AND p.owner_id = t.owner_id AND p.scope = t.scope
            WHERE t.owner_id = $1 AND t.scope = $2 AND t.project_id IS NOT NULL AND p.id IS NULL`,
    },
    {
      name: 'tasks.stage_id -> project_stages.id',
      sql: `SELECT count(*)::integer AS broken FROM tasks t
            LEFT JOIN project_stages s ON s.id = t.stage_id AND s.owner_id = t.owner_id AND s.scope = t.scope
            WHERE t.owner_id = $1 AND t.scope = $2 AND t.stage_id IS NOT NULL AND s.id IS NULL`,
    },
    {
      name: 'tasks.parent_task_id -> tasks.id',
      sql: `SELECT count(*)::integer AS broken FROM tasks t
            LEFT JOIN tasks p ON p.id = t.parent_task_id AND p.owner_id = t.owner_id AND p.scope = t.scope
            WHERE t.owner_id = $1 AND t.scope = $2 AND t.parent_task_id IS NOT NULL AND p.id IS NULL`,
    },
    {
      name: 'task_dependencies -> tasks',
      sql: `SELECT count(*)::integer AS broken FROM task_dependencies d
            LEFT JOIN tasks t1 ON t1.id = d.task_id AND t1.owner_id = d.owner_id AND t1.scope = d.scope
            LEFT JOIN tasks t2 ON t2.id = d.depends_on_id AND t2.owner_id = d.owner_id AND t2.scope = d.scope
            WHERE d.owner_id = $1 AND d.scope = $2 AND (t1.id IS NULL OR t2.id IS NULL)`,
    },
    {
      name: 'task_checklist -> tasks',
      sql: `SELECT count(*)::integer AS broken FROM task_checklist c
            LEFT JOIN tasks t ON t.id = c.task_id AND t.owner_id = c.owner_id AND t.scope = c.scope
            WHERE c.owner_id = $1 AND c.scope = $2 AND t.id IS NULL`,
    },
    {
      name: 'task_activity -> tasks',
      sql: `SELECT count(*)::integer AS broken FROM task_activity a
            LEFT JOIN tasks t ON t.id = a.task_id AND t.owner_id = a.owner_id AND t.scope = a.scope
            WHERE a.owner_id = $1 AND a.scope = $2 AND t.id IS NULL`,
    },
    {
      name: 'followups.project_id -> projects.id',
      sql: `SELECT count(*)::integer AS broken FROM followups f
            LEFT JOIN projects p ON p.id = f.project_id AND p.owner_id = f.owner_id AND p.scope = f.scope
            WHERE f.owner_id = $1 AND f.scope = $2 AND f.project_id IS NOT NULL AND p.id IS NULL`,
    },
    {
      name: 'study_curricula.subject_id -> study_subjects.id',
      sql: `SELECT count(*)::integer AS broken FROM study_curricula sc
            LEFT JOIN study_subjects s ON s.id = sc.subject_id AND s.owner_id = sc.owner_id AND s.scope = sc.scope
            WHERE sc.owner_id = $1 AND sc.scope = $2 AND s.id IS NULL`,
    },
    {
      name: 'finance_obligations.category_id -> finance_categories.id',
      sql: `SELECT count(*)::integer AS broken FROM finance_obligations o
            LEFT JOIN finance_categories c ON c.id = o.category_id AND c.owner_id = o.owner_id AND c.scope = o.scope
            WHERE o.owner_id = $1 AND o.scope = $2 AND c.id IS NULL`,
    },
  ];

  let verifiedRelations = 0;
  for (const rel of relationChecks) {
    const broken = (await tx.query<{ broken: number }>(rel.sql, [targetOwnerId, scope])).rows[0]?.broken ?? 0;
    if (broken > 0) {
      mismatches.push(`Relação quebrada (${rel.name}): ${broken} registro(s) órfão(s).`);
    } else {
      verifiedRelations += 1;
    }
  }

  return {
    ok: mismatches.length === 0,
    verifiedTables,
    verifiedRecords,
    verifiedRelations,
    mismatches,
  };
}
