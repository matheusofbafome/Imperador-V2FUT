import type { Queryable } from "./read-model";

export interface PortableColumn {
  column_name: string;
  data_type: string;
  is_nullable: "YES" | "NO";
  column_default: string | null;
}
export interface PortableTable {
  name: string;
  columns: PortableColumn[];
  primaryKey: string[];
}
export interface PortableForeignKey {
  table: string;
  columns: string[];
  target: string;
  targetColumns: string[];
  deferrable: boolean;
}
export async function portabilitySchema(tx: Queryable) {
  const tables = new Map<string, PortableTable>();
  const cols = (
    await tx.query<
      PortableColumn & { table_name: string }
    >(`SELECT c.table_name,c.column_name,c.data_type,c.is_nullable,c.column_default
    FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name
    WHERE c.table_schema='public' AND t.table_type='BASE TABLE' ORDER BY c.table_name,c.ordinal_position`)
  ).rows;
  for (const c of cols) {
    if (!tables.has(c.table_name))
      tables.set(c.table_name, {
        name: c.table_name,
        columns: [],
        primaryKey: [],
      });
    tables.get(c.table_name)!.columns.push(c);
  }
  const keys = (
    await tx.query<{
      table_name: string;
      column_name: string;
    }>(`SELECT tc.table_name,kcu.column_name FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON kcu.constraint_name=tc.constraint_name AND kcu.table_schema=tc.table_schema
    WHERE tc.table_schema='public' AND tc.constraint_type='PRIMARY KEY' ORDER BY tc.table_name,kcu.ordinal_position`)
  ).rows;
  for (const k of keys)
    tables.get(k.table_name)?.primaryKey.push(k.column_name);
  const fks = (
    await tx.query<PortableForeignKey>(`SELECT src.relname AS "table", dst.relname AS target, c.condeferrable AS deferrable,
    ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(num,pos) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.pos) AS columns,
    ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY AS k(num,pos) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.pos) AS "targetColumns"
    FROM pg_constraint c JOIN pg_class src ON src.oid=c.conrelid JOIN pg_namespace n ON n.oid=src.relnamespace JOIN pg_class dst ON dst.oid=c.confrelid
    WHERE c.contype='f' AND n.nspname='public' ORDER BY src.relname,c.conname`)
  ).rows;
  return { tables, fks };
}
export const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;
export function rowKey(table: PortableTable, row: Record<string, unknown>) {
  return table.primaryKey.map((key) => JSON.stringify(row[key])).join("|");
}
