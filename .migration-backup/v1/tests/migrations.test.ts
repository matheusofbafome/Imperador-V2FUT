// Orquestração: a extensão aditiva das listas fechadas (021) preserva tudo o que já existia e é independente de ordem.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { applyCurrentSchema } from './schema';

const allowed = async (db: PGlite, table: string, name: string) => {
  const def = (
    await db.query<{ d: string }>(
      'SELECT pg_get_constraintdef(c.oid) AS d FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid WHERE t.relname=$1 AND c.conname=$2',
      [table, name],
    )
  ).rows[0].d;
  return new Set([...def.matchAll(/'([^']+)'/g)].map((m) => m[1]));
};
const lists = [
  ['command_receipts', 'receipt_command_type', 'command_type'],
  ['domain_events', 'event_type_allowed', 'event_type'],
  ['mutation_audit', 'mutation_audit_target_type_check', 'target_type'],
] as const;

test('schema atual: versão 60 e listas fechadas íntegras', async () => {
  const db = await PGlite.create();
  try {
    await applyCurrentSchema(db);
    assert.equal((await db.query<{ version: number }>('SELECT version FROM schema_version')).rows[0].version, 60);
    for (const [table, name] of lists) assert.ok((await allowed(db, table, name)).size > 10, `${table}.${name}`);
    assert.ok((await allowed(db, 'command_receipts', 'receipt_command_type')).has('healthCheckin.create'));
    assert.ok((await allowed(db, 'domain_events', 'event_type_allowed')).has('healthCheckin.created'));
  } finally {
    await db.close();
  }
});

test('imperador_allow só acrescenta, é idempotente e duas frentes não se apagam', async () => {
  const db = await PGlite.create();
  try {
    await applyCurrentSchema(db);
    for (const [table, name, column] of lists) {
      const before = await allowed(db, table, name);
      await db.query('SELECT imperador_allow($1,$2,$3,$4)', [table, name, column, ['frenteA.x']]);
      await db.query('SELECT imperador_allow($1,$2,$3,$4)', [table, name, column, ['frenteB.y', 'frenteA.x']]);
      const after = await allowed(db, table, name);
      for (const value of before) assert.ok(after.has(value), `${table}: perdeu ${value}`);
      assert.ok(after.has('frenteA.x') && after.has('frenteB.y'));
      assert.equal(after.size, before.size + 2);
    }
    await assert.rejects(
      db.query("INSERT INTO mutation_audit(target_type) VALUES ('naoPermitido')"),
      /mutation_audit_target_type_check|violates|null/,
    );
  } finally {
    await db.close();
  }
});
