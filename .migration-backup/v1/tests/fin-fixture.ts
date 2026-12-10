// Apoio dos testes FIN: banco temporário com a migração 048 aplicada (ainda pode não estar registrada no store). Dados [Fictício].
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import type { TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, FinanceAccount, FinanceCurrency } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

export const clock = () => new Date('2030-02-15T10:00:00Z');

export async function finFixture(t: TestContext, extraMigrations: string[] = ['048_fin_importacao_cambio.sql', '054_fin_linha_original.sql']) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-fin-fx-'));
  await (await createStore({ dataDir: directory, clock })).close();
  const raw = await PGlite.create(join(directory, 'postgres'));
  for (const file of extraMigrations) await raw.exec((await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8')).replace(/UPDATE schema_version[^\n]*\n?/, ''));
  await raw.close();
  const store = await createStore({ dataDir: directory, clock });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-fin-fx-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>) => store.queryFinance(owner, 'pessoal', input) as Promise<T>;
  const account = async (currency: FinanceCurrency, openingCents = 100000, name = `Conta ${currency} [Fictício]`) =>
    (await run({ type: 'financeAccount.create', scope: 'pessoal', name, institution: 'Banco Fictício', nickname: '', kind: 'checking', currency, openingCents, openingDate: '2029-10-01' })).receipt.entityId;
  const category = async (name: string, nature: 'expense' | 'income' = 'expense') =>
    (await run({ type: 'financeCategory.create', scope: 'pessoal', name, nature })).receipt.entityId;
  const balance = async (id: string) => (await query<{ account: FinanceAccount }>({ view: 'account', id })).account.balanceCents;
  return { store, run, query, account, category, balance };
}
