import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { DomainError } from '@imperador/domain';
import type { Scope } from '@imperador/contracts';
import type {
  KnowledgeDetailsInput,
  KnowledgeEntry,
  KnowledgeList,
  KnowledgeSyncPackage,
  KnowledgeSyncPreview,
  KnowledgeStudyLinks,
} from '../packages/contracts/src/knowledge';
import {
  parseKnowledgeCommand,
  parseKnowledgeDetails,
  parseKnowledgeQuery,
  parseKnowledgeSyncPackage,
  resolveKnowledgeReading,
} from '../packages/domain/src/knowledge';
import { executeKnowledge, readKnowledge } from '../apps/api/src/knowledge';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { applyCurrentSchema } from './schema';

const now = new Date('2030-02-04T12:00:00Z');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const error = (code: string) => (value: unknown) =>
  value instanceof DomainError && value.code === code;
let db: PGlite;
before(async () => {
  db = await PGlite.create();
  await applyCurrentSchema(db);
});
after(async () => {
  await db?.close();
});
const baseDetails: KnowledgeDetailsInput = {
  body: 'Texto original com origem verificável.',
  course: 'Fundamentos',
  module: 'Álgebra',
  tags: ['Exatas'],
  reviewState: 'current',
};
async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Conhecimento sintético']);
  await db.query(
    "INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')",
    [owner],
  );
  const command = async (input: unknown, alter?: (tx: Transaction) => Transaction) => {
    const parsed = parseKnowledgeCommand(input);
    assert.ok(parsed);
    return db.transaction(async (tx) => {
      const rev = (
        await tx.query<{ revision: number }>(
          'UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope=$2 RETURNING revision',
          [owner, parsed.scope],
        )
      ).rows[0].revision;
      return executeKnowledge(alter ? alter(tx) : tx, owner, parsed, now.toISOString(), rev, 'dot');
    });
  };
  const create = async (
    title = 'Fonte sintética',
    options: { scope?: Scope; document?: boolean; details?: Partial<KnowledgeDetailsInput> } = {},
  ) => {
    const scope = options.scope ?? 'pessoal';
    const result = await command({
      type: 'knowledge.create',
      scope,
      reference: {
        title,
        kind: 'text',
        locator: 'Livro, capítulo1',
        excerpt: 'Trecho selecionado',
        provenance: 'Cadastro sintético',
        atenaAllowed: false,
      },
      details: { ...baseDetails, ...options.details },
      document: options.document ?? false,
    });
    return result.entityId;
  };
  const entry = async (id: string, scope: Scope = 'pessoal') =>
    (await readKnowledge(
      db,
      owner,
      scope,
      { view: 'entry', referenceId: id },
      now,
    )) as KnowledgeEntry;
  const list = async (input: Record<string, unknown> = {}, scope: Scope = 'pessoal') =>
    (await readKnowledge(db, owner, scope, { view: 'list', ...input }, now)) as KnowledgeList;
  const preview = async (value: KnowledgeSyncPackage) =>
    (await readKnowledge(
      db,
      owner,
      'pessoal',
      { view: 'sync-preview', package: value },
      now,
    )) as KnowledgeSyncPreview;
  const update = async (id: string, patch: Partial<KnowledgeDetailsInput> = {}) => {
    const current = await entry(id);
    return command({
      type: 'knowledge.configure',
      scope: 'pessoal',
      referenceId: id,
      expectedVersion: current.reference.version,
      reference: {
        title: current.reference.title,
        kind: current.reference.kind,
        locator: current.reference.locator,
        excerpt: current.reference.excerpt,
        provenance: current.reference.provenance,
        atenaAllowed: current.reference.atenaAllowed,
      },
      details: {
        body: current.details.body,
        course: current.details.course,
        module: current.details.module,
        tags: current.details.tags,
        reviewState: current.details.reviewState,
        ...patch,
      },
    });
  };
  return { owner, command, create, entry, list, preview, update };
}
function packageFor(
  entries: KnowledgeEntry[],
  patch: Record<string, string> = {},
): KnowledgeSyncPackage {
  return {
    version: 1,
    sources: entries.map((entry) => ({
      referenceId: entry.reference.id,
      origin: {
        key: `source:${entry.reference.id}`,
        path: `Notas/${entry.reference.id}.md`,
        hash: hash('declared origin'),
      },
      fields: {
        title: entry.reference.title,
        excerpt: entry.reference.excerpt,
        locator: entry.reference.locator,
        provenance: entry.reference.provenance,
        body: entry.details.body,
        ...patch,
      },
    })),
  };
}
function applyInput(
  value: KnowledgeSyncPackage,
  preview: KnowledgeSyncPreview,
  choice: 'keep' | 'source' = 'source',
) {
  return {
    type: 'knowledge.sync.apply',
    scope: 'pessoal',
    package: value,
    previewHash: preview.previewHash,
    reviewRevision: preview.revision,
    decisions: preview.records.flatMap((row) =>
      row.fields
        .filter((field) => field.changed)
        .map((field) => ({ referenceId: row.referenceId, field: field.field, choice })),
    ),
  };
}
test('knowledge contracts reject spoofing, unsafe packages, invalid declarations and oversized Unicode', () => {
  assert.throws(
    () =>
      parseKnowledgeCommand({
        type: 'knowledge.review',
        scope: 'pessoal',
        referenceId: randomUUID(),
        expectedVersion: 1,
        source: 'dot',
      }),
    error('VALIDATION_ERROR'),
  );
  assert.throws(
    () => parseKnowledgeDetails({ ...baseDetails, tags: ['Ação', 'acao'] }),
    error('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseKnowledgeCommand({
        type: 'knowledge.document',
        scope: 'pessoal',
        referenceId: randomUUID(),
        expectedVersion: 1,
        document: { state: 'accepted', evidence: '', validUntil: null },
      }),
    error('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseKnowledgeCommand({
        type: 'knowledge.document',
        scope: 'pessoal',
        referenceId: randomUUID(),
        expectedVersion: 1,
        document: { state: 'prepared', evidence: '', validUntil: '2030-02-30' },
      }),
    error('VALIDATION_ERROR'),
  );
  const value: KnowledgeSyncPackage = {
    version: 1,
    sources: [
      {
        referenceId: randomUUID(),
        origin: { key: 'test', path: '../private.md', hash: hash('x') },
        fields: { title: 'X', excerpt: '', locator: 'L', provenance: '' },
      },
    ],
  };
  assert.throws(() => parseKnowledgeSyncPackage(value), error('VALIDATION_ERROR'));
  value.sources[0].origin.path = 'Notes/test.md';
  value.sources[0].fields.body = '😀'.repeat(100000);
  assert.throws(() => parseKnowledgeSyncPackage(value), error('VALIDATION_ERROR'));
  assert.throws(
    () => parseKnowledgeQuery({ view: 'list', q: '', owner: randomUUID() }),
    error('VALIDATION_ERROR'),
  );
  assert.equal(
    parseKnowledgeDetails({ ...baseDetails, body: '😀'.repeat(100000) }).body.length,
    200000,
  );
});
test('reference remains canonical and knowledge creation is atomic with owner and scope isolation', async () => {
  const f = await fixture(),
    other = await fixture();
  const id = await f.create('Canônica'),
    current = await f.entry(id);
  assert.equal(current.reference.atenaAllowed, false);
  assert.equal(current.reading.version, 0);
  assert.equal(current.details.body, baseDetails.body);
  assert.equal(
    (
      await db.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM knowledge_references WHERE owner_id=$1',
        [f.owner],
      )
    ).rows[0].n,
    '1',
  );
  await assert.rejects(() => other.entry(id), error('NOT_FOUND'));
  await assert.rejects(() => f.entry(id, 'profissional'), error('NOT_FOUND'));
  await f.update(id, { course: 'Novo curso' });
  assert.equal((await f.entry(id)).reference.id, id);
  assert.equal((await f.entry(id)).reference.version, 2);
  const count = (await f.list()).total;
  await assert.rejects(
    () =>
      f.command(
        {
          type: 'knowledge.create',
          scope: 'pessoal',
          reference: { title: 'Rollback', kind: 'text', locator: 'L' },
          details: baseDetails,
          document: true,
        },
        (tx) =>
          new Proxy(tx, {
            get(target, key) {
              if (key === 'query')
                return async (sql: string, args: unknown[]) => {
                  if (sql.startsWith('INSERT INTO knowledge_document_history'))
                    throw Error('Injected history failure');
                  return target.query(sql, args);
                };
              return Reflect.get(target, key);
            },
          }),
      ),
    /Injected/,
  );
  assert.equal((await f.list()).total, count);
});
test('library search is accent-insensitive, naturally ordered, paginated and summaries omit long content', async () => {
  const f = await fixture();
  for (let n = 1; n <= 31; n++)
    await f.create(`Aula ${n}`, {
      details: {
        body: 'Equações e relações de álgebra. ' + String(n),
        course: n % 2 ? 'Curso A' : 'Curso B',
      },
    });
  await f.create('Outra área', { scope: 'profissional' });
  const first = await f.list({ q: 'equacoes algebra', pageSize: 25 }),
    second = await f.list({ q: 'equacoes algebra', page: 2 });
  assert.equal(first.total, 31);
  assert.equal(first.items.length, 25);
  assert.equal(first.items[1].title, 'Aula 2');
  assert.equal(second.items.length, 6);
  assert.equal(
    first.items.some((item) => 'body' in item || 'excerpt' in item),
    false,
  );
  assert.equal(first.facets.courses.length, 2);
  assert.equal((await f.list({ q: 'inexistente' })).total, 0);
  assert.equal((await f.list({ course: 'Curso A' })).total, 16);
});
test('document declarations retain evidence and history while review never renews validity', async () => {
  const f = await fixture(),
    id = await f.create('Documento', { document: true });
  let current = await f.entry(id);
  assert.equal(current.documentHistory.length, 1);
  await f.command({
    type: 'knowledge.document',
    scope: 'pessoal',
    referenceId: id,
    expectedVersion: current.reference.version,
    document: {
      state: 'sent',
      evidence: 'Envio declarado pelo usuário, protocolo fictício.',
      validUntil: '2030-02-03',
    },
  });
  current = await f.entry(id);
  assert.equal(current.documentHistory.length, 2);
  assert.equal(current.documentHistory[1].source, 'dot');
  assert.equal((await f.list({ status: 'review', kind: 'document' })).total, 1);
  await f.command({
    type: 'knowledge.review',
    scope: 'pessoal',
    referenceId: id,
    expectedVersion: current.reference.version,
  });
  current = await f.entry(id);
  assert.equal(current.details.document?.state, 'sent');
  assert.equal(current.details.document?.validUntil, '2030-02-03');
  assert.equal((await f.list({ status: 'review' })).total, 1);
  await db.transaction((tx) =>
    executePreparationResource(
      tx,
      f.owner,
      {
        type: 'reference.archive',
        scope: 'pessoal',
        referenceId: id,
        expectedVersion: current.reference.version,
      },
      now.toISOString(),
      0,
      'dot',
    ),
  );
  await assert.rejects(() => f.update(id), error('INVALID_STATE'));
  assert.equal((await f.list({ status: 'archived' })).total, 1);
  assert.equal((await f.entry(id)).documentHistory.length, 2);
});
test('reading point has independent CAS, Unicode offset and obsolete-content detection without progress', async () => {
  const f = await fixture(),
    id = await f.create('Leitura', { details: { body: 'A😀BC' } });
  let current = await f.entry(id);
  const input = {
    type: 'knowledge.reading',
    scope: 'pessoal',
    referenceId: id,
    expectedReadingVersion: 0,
    contentHash: current.contentHash,
    offset: 4,
  };
  await f.command(input);
  current = await f.entry(id);
  assert.equal(current.reading.version, 1);
  assert.equal(current.reference.version, 1);
  assert.equal(current.readingCurrent, true);
  await assert.rejects(() => f.command(input), error('VERSION_CONFLICT'));
  await assert.rejects(
    () => f.command({ ...input, expectedReadingVersion: 1, offset: 5 }),
    error('VALIDATION_ERROR'),
  );
  await f.update(id, { body: 'Conteúdo alterado' });
  current = await f.entry(id);
  assert.equal(current.readingCurrent, false);
  assert.equal(current.reading.offset, 4);
  await assert.rejects(
    () => f.command({ ...input, expectedReadingVersion: 1 }),
    error('VERSION_CONFLICT'),
  );
  assert.equal(
    (
      await db.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM task_activity WHERE owner_id=$1',
        [f.owner],
      )
    ).rows[0].n,
    '0',
  );
});
test('selective update requires per-field decisions and preserves identity, consent, document and links', async () => {
  const f = await fixture(),
    id = await f.create('Documento vinculado', { document: true });
  const project = randomUUID();
  await db.query(
    'INSERT INTO projects(id,owner_id,scope,name,outcome,created_at,updated_at,position) VALUES($1,$2,$3,$4,$5,$6,$6,0)',
    [project, f.owner, 'pessoal', 'Projeto', 'Resultado', now.toISOString()],
  );
  await db.query(
    'INSERT INTO knowledge_reference_links(id,owner_id,scope,reference_id,project_id) VALUES($1,$2,$3,$4,$5)',
    [randomUUID(), f.owner, 'pessoal', id, project],
  );
  const current = await f.entry(id),
    value = packageInput(current, { title: 'Novo título', body: 'Novo conteúdo editorial' });
  const preview = await f.preview(value);
  assert.equal(
    preview.records[0].fields.find((field) => field.field === 'body')?.state,
    'unknown-base',
  );
  await assert.rejects(
    () => f.command({ ...applyInput(value, preview), decisions: [] }),
    error('VALIDATION_ERROR'),
  );
  const result = await f.command({
    ...applyInput(value, preview),
    decisions: applyInput(value, preview).decisions.map((decision) => ({
      ...decision,
      choice: decision.field === 'body' ? 'keep' : 'source',
    })),
  });
  assert.equal(result.eventType, 'knowledge.synced');
  const next = await f.entry(id);
  assert.equal(next.reference.id, id);
  assert.equal(next.reference.title, 'Novo título');
  assert.equal(next.details.body, current.details.body);
  assert.equal(next.reference.atenaAllowed, false);
  assert.deepEqual(next.links, current.links);
  assert.deepEqual(next.details.document, current.details.document);
  assert.deepEqual(next.documentHistory, current.documentHistory);
  assert.equal(next.details.origin?.hash, value.sources[0].origin.hash);
  assert.equal(
    (await f.preview(value)).records[0].fields.find((field) => field.field === 'body')?.state,
    'local-changed',
  );
  const beforeRevision = (await f.list()).revision;
  const keep = await f.preview(value);
  await assert.rejects(() => f.command(applyInput(value, keep, 'keep')), error('INVALID_STATE'));
  assert.equal((await f.list()).revision, beforeRevision);
});
function packageInput(
  current: KnowledgeEntry,
  patch: Partial<KnowledgeSyncPackage['sources'][number]['fields']> = {},
): KnowledgeSyncPackage {
  return {
    version: 1,
    sources: [
      {
        referenceId: current.reference.id,
        origin: {
          key: `synthetic:${current.reference.id}`,
          path: `notes/${current.reference.id}.md`,
          hash: hash('declared origin'),
        },
        fields: {
          title: current.reference.title,
          excerpt: current.reference.excerpt,
          locator: current.reference.locator,
          provenance: current.reference.provenance,
          body: current.details.body,
          ...patch,
        },
      },
    ],
  };
}
test('sync detects both edits, rejects stale preview and mismatched identity, and treats unchanged input as no-op', async () => {
  const f = await fixture(),
    id = await f.create(),
    initial = await f.entry(id),
    value = packageInput(initial);
  await f.command(applyInput(value, await f.preview(value)));
  const stable = await f.preview(value);
  assert.equal(stable.canApply, false);
  const revision = stable.revision;
  await assert.rejects(() => f.command(applyInput(value, stable)), error('INVALID_STATE'));
  assert.equal((await f.list()).revision, revision);
  await f.update(id, { body: 'Alteração humana no aplicativo' });
  const changed = structuredClone(value);
  changed.sources[0].fields.body = 'Alteração na fonte';
  changed.sources[0].origin.hash = hash('new');
  const preview = await f.preview(changed);
  assert.equal(
    preview.records[0].fields.find((field) => field.field === 'body')?.state,
    'both-changed',
  );
  await f.update(id, { module: 'Outra classificação' });
  await assert.rejects(() => f.command(applyInput(changed, preview)), error('VERSION_CONFLICT'));
  const wrong = structuredClone(changed);
  wrong.sources[0].origin.path = 'renamed.md';
  await assert.rejects(() => f.preview(wrong), error('VERSION_CONFLICT'));
  const fresh = await f.preview(changed),
    tampered = structuredClone(changed);
  tampered.sources[0].fields.title = 'Título trocado';
  await assert.rejects(() => f.command(applyInput(tampered, fresh)), error('VERSION_CONFLICT'));
  const bodyBefore = (await f.entry(id)).details.body;
  delete changed.sources[0].fields.body;
  const withoutBody = await f.preview(changed);
  await f.command(applyInput(changed, withoutBody));
  assert.equal((await f.entry(id)).details.body, bodyBefore);
});
test('source batch rolls back a mid-write failure and forbids repeated origin identities across references', async () => {
  const f = await fixture(),
    one = await f.create('Um'),
    two = await f.create('Dois');
  const first = await f.entry(one),
    second = await f.entry(two);
  const value: KnowledgeSyncPackage = {
    version: 1,
    sources: [
      ...packageInput(first, { title: 'Um atualizado' }).sources,
      ...packageInput(second, { title: 'Dois atualizado' }).sources,
    ],
  };
  const preview = await f.preview(value);
  let writes = 0;
  await assert.rejects(
    () =>
      f.command(
        applyInput(value, preview),
        (tx) =>
          new Proxy(tx, {
            get(target, key) {
              if (key === 'query')
                return async (sql: string, args: unknown[]) => {
                  if (sql.startsWith('UPDATE knowledge_references SET title=') && ++writes === 2)
                    throw Error('Injected second write');
                  return target.query(sql, args);
                };
              return Reflect.get(target, key);
            },
          }),
      ),
    /Injected/,
  );
  assert.equal((await f.entry(one)).reference.title, first.reference.title);
  assert.equal((await f.entry(two)).reference.version, second.reference.version);
  assert.equal((await f.list()).revision, preview.revision);
  await f.command(applyInput(value, preview));
  const duplicate = packageInput(await f.entry(two));
  duplicate.sources[0].origin.key = value.sources[0].origin.key;
  await assert.rejects(() => f.preview(duplicate), error('VERSION_CONFLICT'));
});
test('study backlinks are derived, paginated and included in subject filters without copying content', async () => {
  const f = await fixture(),
    id = await f.create('Fonte de estudo'),
    subject = randomUUID();
  await db.query(
    'INSERT INTO study_subjects(id,owner_id,scope,name,normalized_name,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$6)',
    [subject, f.owner, 'pessoal', 'Matéria', 'materia', now.toISOString()],
  );
  const material = randomUUID();
  await db.query(
    'INSERT INTO study_materials(id,owner_id,scope,subject_id,reference_id,data,created_at,updated_at,archived_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7,$7)',
    [material, f.owner, 'pessoal', subject, id, '{}', now.toISOString()],
  );
  for (let n = 0; n < 26; n++)
    await db.query(
      'INSERT INTO study_sessions(id,owner_id,scope,subject_id,reference_id,status,date,data,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)',
      [
        randomUUID(),
        f.owner,
        'pessoal',
        subject,
        id,
        'completed',
        '2030-02-04',
        JSON.stringify({ topic: `Sessão ${n}` }),
        now.toISOString(),
      ],
    );
  const current = await f.entry(id);
  assert.equal(current.studyLinkTotal, 27);
  assert.equal(current.studyLinks.length, 25);
  assert.equal(current.links.length, 0);
  assert.ok(current.studyLinks.find((link) => link.kind === 'material')?.archivedAt);
  const next = (await readKnowledge(
    db,
    f.owner,
    'pessoal',
    { view: 'study-links', referenceId: id, page: 2, pageSize: 25 },
    now,
  )) as KnowledgeStudyLinks;
  assert.equal(next.items.length, 2);
  assert.equal((await f.list({ subjectId: subject })).items[0].linkCount, 27);
  assert.equal((await f.list({ subjectId: randomUUID() })).total, 0);
});
test('SQL enforces evidence and scope integrity even outside command parsing', async () => {
  const f = await fixture(),
    id = await f.create('Documento SQL');
  await assert.rejects(
    () =>
      db.query(
        "UPDATE knowledge_details SET document_state='accepted',document_evidence='' WHERE reference_id=$1",
        [id],
      ),
    (err: any) => err.code === '23514',
  );
  await assert.rejects(
    () =>
      db.query(
        'INSERT INTO knowledge_reading(owner_id,scope,reference_id,version,position,content_hash,updated_at) VALUES($1,$2,$3,1,1,$4,$5)',
        [f.owner, 'profissional', id, hash('x'), now.toISOString()],
      ),
    (err: any) => err.code === '23503',
  );
});
test('F2: ponto exato guarda trecho e percentual locais e retoma pelo trecho quando o texto muda', async () => {
  const intro = 'Primeiro parágrafo fictício de abertura.\n\n',
    target = 'Segundo parágrafo [Fictício] com o ponto exato de leitura no meio do texto.';
  const f = await fixture(),
    id = await f.create('Leitura exata', { details: { body: intro + target } });
  let current = await f.entry(id);
  assert.equal(current.readingResume.method, 'none');
  const offset = Array.from(intro).length + 'Segundo parágrafo '.length;
  await f.command({
    type: 'knowledge.reading',
    scope: 'pessoal',
    referenceId: id,
    expectedReadingVersion: 0,
    contentHash: current.contentHash,
    offset,
  });
  current = await f.entry(id);
  assert.equal(current.reading.excerpt.startsWith('[Fictício] com o ponto exato'), true);
  assert.ok(current.reading.percentBasis! > 4000 && current.reading.percentBasis! < 6000);
  assert.deepEqual(current.readingResume, { offset, method: 'exact' });
  const extra = 'Novo parágrafo inserido antes, também fictício.\n\n';
  await f.update(id, { body: extra + intro + target });
  current = await f.entry(id);
  assert.equal(current.readingCurrent, false);
  assert.deepEqual(current.readingResume, { offset: offset + Array.from(extra).length, method: 'excerpt' });
  await f.update(id, { body: 'Texto totalmente diferente, sem o trecho guardado, mas com algum tamanho.' });
  current = await f.entry(id);
  assert.equal(current.readingResume.method, 'percent');
});
test('F2: resolução de leitura escolhe a ocorrência do trecho mais próxima do percentual', () => {
  const block = 'Trecho repetido [Fictício] para leitura.';
  const body = `${block}\n\nmeio\n\n${block}`;
  const second = Array.from(body).length - Array.from(block).length;
  const resume = resolveKnowledgeReading(body, 'novo', {
    offset: 0,
    contentHash: 'antigo',
    excerpt: block,
    percentBasis: 9000,
    updatedAt: '2030-02-04T12:00:00.000Z',
  });
  assert.deepEqual(resume, { offset: second, method: 'excerpt' });
});
