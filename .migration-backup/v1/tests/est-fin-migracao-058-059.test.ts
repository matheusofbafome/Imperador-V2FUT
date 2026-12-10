// Migrações 058 (study_reviews.subject_id opcional) e 059 (finance_movements.account_id opcional).
// Banco PGlite temporário: aplica o schema até 054, grava dados fictícios preexistentes, aplica 058/059 e confere
// que nada se perdeu, que o NULL passou a valer e que as integridades referenciais continuam.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const dir = new URL('../database/', import.meta.url);
const files = async () => (await readdir(dir)).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort();
const run = async (db: PGlite, selected: string[]) => {
  for (const file of selected) await db.exec(await readFile(new URL(file, dir), 'utf8'));
};

test('058/059: dados preexistentes são preservados, NULL passa a valer e as chaves seguem protegendo', async () => {
  const all = await files();
  const before = all.filter((file) => Number(file.slice(0, 3)) <= 54);
  const migrate = all.filter((file) => /^05[89]_/.test(file));
  assert.equal(migrate.length, 2, 'existem as migrações 058 e 059');
  const db = await PGlite.create();
  try {
    await run(db, before);
    const owner = randomUUID(),
      subject = randomUUID(),
      review = randomUUID(),
      account = randomUUID(),
      settlementless = randomUUID(),
      now = '2030-02-04T12:00:00Z';
    await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] Migração']);
    await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
    await db.query(
      "INSERT INTO study_subjects(id,owner_id,scope,name,normalized_name,created_at,updated_at) VALUES($1,$2,'pessoal','[Fictício] Física','ficticio fisica',$3,$3)",
      [subject, owner, now],
    );
    await db.query(
      "INSERT INTO study_reviews(id,owner_id,scope,subject_id,status,planned_date,data,created_at,updated_at) VALUES($1,$2,'pessoal',$3,'active','2030-02-04','{\"title\":\"Cartão antigo\"}'::jsonb,$4,$4)",
      [review, owner, subject, now],
    );
    await db.query(
      "INSERT INTO finance_accounts(id,owner_id,scope,name,name_key,institution,nickname,kind,currency,opening_cents,opening_date,source,created_at,updated_at) VALUES($1,$2,'pessoal','Conta [Fictício]','conta ficticio','Banco Fictício','','checking','EUR',1000,'2029-01-01','user',$3,$3)",
      [account, owner, now],
    );
    await db.query(
      "INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,operation_id,source,created_at) VALUES($1,$2,'pessoal','direct',$3,'out',450,'EUR','2030-02-04','Café [Fictício]',$4,'user',$5)",
      [settlementless, owner, account, randomUUID(), now],
    );
    // Antes: NULL é recusado nas duas colunas.
    await assert.rejects(
      db.query(
        "INSERT INTO study_reviews(id,owner_id,scope,subject_id,status,planned_date,data,created_at,updated_at) VALUES($1,$2,'pessoal',NULL,'active','2030-02-04','{}'::jsonb,$3,$3)",
        [randomUUID(), owner, now],
      ),
      (error: unknown) => (error as { code: string }).code === '23502',
    );
    await run(db, migrate);
    assert.equal((await db.query<{ version: number }>('SELECT version FROM schema_version')).rows[0].version, Number(migrate[1].slice(0, 3)));
    // Dados antigos intactos.
    const oldReview = (await db.query<{ subject_id: string; data: { title: string } }>('SELECT subject_id,data FROM study_reviews WHERE id=$1', [review])).rows[0];
    assert.equal(oldReview.subject_id, subject);
    assert.equal(oldReview.data.title, 'Cartão antigo');
    const oldMovement = (await db.query<{ account_id: string; amount_cents: string }>('SELECT account_id,amount_cents FROM finance_movements WHERE id=$1', [settlementless])).rows[0];
    assert.equal(oldMovement.account_id, account);
    assert.equal(Number(oldMovement.amount_cents), 450);
    // Depois: NULL vale e aparece na fila indexada; chave estrangeira segue protegendo valores não nulos.
    const orphanReview = randomUUID();
    await db.query(
      "INSERT INTO study_reviews(id,owner_id,scope,subject_id,status,planned_date,data,created_at,updated_at) VALUES($1,$2,'pessoal',NULL,'active','2030-02-04','{\"title\":\"Sem matéria\"}'::jsonb,$3,$3)",
      [orphanReview, owner, now],
    );
    const due = await db.query<{ id: string }>(
      "SELECT id FROM study_reviews WHERE owner_id=$1 AND status='active' AND deleted_at IS NULL AND planned_date<='2030-02-04' ORDER BY id",
      [owner],
    );
    assert.equal(due.rows.length, 2, 'fila vê o cartão antigo e o sem matéria');
    await assert.rejects(
      db.query(
        "INSERT INTO study_reviews(id,owner_id,scope,subject_id,status,planned_date,data,created_at,updated_at) VALUES($1,$2,'pessoal',$3,'active','2030-02-04','{}'::jsonb,$4,$4)",
        [randomUUID(), owner, randomUUID(), now],
      ),
      (error: unknown) => (error as { code: string }).code === '23503',
    );
    await db.query(
      "INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,operation_id,source,created_at) VALUES($1,$2,'pessoal','direct',NULL,'out',900,'EUR','2030-02-05','Sem conta [Fictício]',$3,'user',$4)",
      [randomUUID(), owner, randomUUID(), now],
    );
    await assert.rejects(
      db.query(
        "INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,operation_id,source,created_at) VALUES($1,$2,'pessoal','direct',$3,'out',900,'EUR','2030-02-05','Conta inexistente',$4,'user',$5)",
        [randomUUID(), owner, randomUUID(), randomUUID(), now],
      ),
      (error: unknown) => (error as { code: string }).code === '23503',
    );
    // Reaplicar é idempotente (DROP NOT NULL repetido não falha).
    await run(db, migrate);
  } finally {
    await db.close();
  }
});
