import { readFile as readContract } from 'node:fs/promises';
// G3 — arquivos privados da Biblioteca por HTTP real (dados fictícios, banco e diretórios temporários).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { runLibraryFileMaintenance, searchPages, contentDisposition } from '../apps/api/src/library-files';
import { sniffLibraryFile, extractPlainText } from '../apps/api/src/library-files-content';
import { createDiskObjectStorage, createMemoryObjectStorage } from '../apps/api/src/library-files-storage';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const NOW = new Date('2030-02-15T10:00:00Z');

function makePdf(pages: string[]): Uint8Array {
  const objs: string[] = ['<< /Type /Catalog /Pages 2 0 R >>'];
  objs.push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((t, i) => {
    const stream = `BT /F1 12 Tf 72 720 Td (${t}) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

test('assinatura decide o tipo; HTML/SVG/binário recusados; nome seguro no download', () => {
  assert.equal(sniffLibraryFile(makePdf(['x']), 'qualquer.txt'), 'application/pdf');
  assert.equal(sniffLibraryFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), 'a.pdf'), 'image/png');
  assert.equal(sniffLibraryFile(new TextEncoder().encode('# [Fictício] Nota'), 'nota.md'), 'text/markdown');
  assert.equal(sniffLibraryFile(new TextEncoder().encode('[Fictício] texto'), 'nota.pdf'), 'text/plain');
  assert.equal(sniffLibraryFile(new TextEncoder().encode('<svg onload="x()"></svg>'), 'a.txt'), null);
  assert.equal(sniffLibraryFile(new TextEncoder().encode('<!DOCTYPE html><script>1</script>'), 'a.md'), null);
  assert.equal(sniffLibraryFile(new Uint8Array([0x4d, 0x5a, 0, 1, 2]), 'a.txt'), null);
  assert.match(contentDisposition('relatório "x".pdf'), /^attachment; filename="relat_rio _x_.pdf"; filename\*=UTF-8''relat%C3%B3rio%20%22x%22.pdf$/);
  const text = extractPlainText(new TextEncoder().encode('a'.repeat(40_001)));
  assert.equal(text.pageCount, 2);
  const found = searchPages([{ page: 3, content: 'Introdução à Ação\n\nsegunda   AÇÃO final' }], 'acao');
  assert.equal(found.total, 2);
  assert.equal(found.hits[0].page, 3);
  assert.equal(found.hits[0].offset, 13);
});

test('armazenamento em disco: chave opaca, sem travessia, gravação atômica', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'imperador-g3-disk-'));
  try {
    const disk = createDiskObjectStorage(root);
    await disk.put('biblioteca/abc-1', new Uint8Array([1, 2, 3]), 'application/pdf');
    assert.deepEqual(await disk.stat('biblioteca/abc-1'), { key: 'biblioteca/abc-1', contentType: 'application/pdf', size: 3 });
    assert.deepEqual([...(await disk.get('biblioteca/abc-1'))!.bytes], [1, 2, 3]);
    for (const bad of ['../x', 'biblioteca/../x', '/abs', 'Biblioteca/A', 'a//b', 'a\\b'])
      await assert.rejects(disk.put(bad, new Uint8Array([1]), 'text/plain'));
    await disk.delete('biblioteca/abc-1');
    await disk.delete('biblioteca/abc-1');
    assert.equal(await disk.get('biblioteca/abc-1'), null);
    assert.deepEqual(await readdir(join(root, 'biblioteca')), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('upload, busca, leitura por página, download seguro, idempotência, lixeira e retenção', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'imperador-g3-files-'));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const storage = createMemoryObjectStorage();
  const server = createApp({ store, objectStorage: storage });
  const bare = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    await new Promise<void>((done) => bare.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const bareOrigin = `http://127.0.0.1:${(bare.address() as AddressInfo).port}`;
    const session = await fetch(`${base}/api/session`);
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken } = (await session.json()) as { csrfToken: string };
    const bareSession = await fetch(`${bareOrigin}/api/session`);
    const bareCookie = bareSession.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken: bareCsrf } = (await bareSession.json()) as { csrfToken: string };
    const auth = { Cookie: cookie, Origin: base };
    async function call(method: string, path: string, options: { body?: unknown; bytes?: Uint8Array; name?: string; ifMatch?: string; key?: string; type?: string; origin?: string } = {}) {
      const bareTarget = options.origin !== undefined && options.origin !== base;
      const headers: Record<string, string> = bareTarget ? { Cookie: bareCookie, Origin: bareOrigin } : { ...auth };
      if (method !== 'GET') {
        headers['Idempotency-Key'] = options.key ?? randomUUID();
        headers['X-CSRF-Token'] = bareTarget ? bareCsrf : csrfToken;
      }
      if (options.ifMatch) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      if (options.bytes) {
        headers['Content-Type'] = options.type ?? 'application/octet-stream';
        headers['X-File-Name'] = encodeURIComponent(options.name ?? 'arquivo.pdf');
      }
      const url = `${options.origin ?? base}/api/v1/knowledge${path}${path.includes('?') ? '&' : '?'}scope=pessoal`;
      const response = await fetch(url, {
        method,
        headers,
        ...(options.bytes ? { body: options.bytes as unknown as BodyInit } : options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
      const isJson = (response.headers.get('content-type') ?? '').startsWith('application/json');
      const body = isJson ? ((await response.json()) as any) : new Uint8Array(await response.arrayBuffer());
      if (response.ok) calls.push({ method, path: `/api/v1/knowledge${path.split('?')[0]}` });
      return { status: response.status, body, headers: response.headers };
    }
    const created = await call('POST', '', {
      body: {
        reference: { title: '[Fictício] Apostila', kind: 'text', locator: 'Apostila fictícia', excerpt: '', provenance: '', atenaAllowed: false },
        details: { body: '', course: '', module: '', tags: [], reviewState: 'current' },
        document: false,
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const ref = created.body.receipt.entityId as string;
    const pdf = makePdf(['Capitulo um ficticio', 'Segunda pagina com Acao ficticia']);

    // Sem armazenamento configurado: lista indica indisponível e upload responde 503.
    assert.equal((await call('GET', `/${ref}/files`, { origin: bareOrigin })).body.storageAvailable, false);
    assert.equal((await call('POST', `/${ref}/files`, { bytes: pdf, origin: bareOrigin })).status, 503);

    assert.equal((await call('POST', `/${ref}/files`, { bytes: pdf, type: 'application/pdf' })).status, 415, 'só octet-stream');
    assert.equal((await call('POST', `/${ref}/files`, { bytes: new TextEncoder().encode('<html><script>x</script>'), name: 'a.txt' })).status, 415);
    const big = await fetch(`${base}/api/v1/knowledge/${ref}/files?scope=pessoal`, {
      method: 'POST',
      headers: { ...auth, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/octet-stream', 'X-File-Name': 'g.pdf', 'Content-Length': String(21 * 1024 * 1024) },
      body: new Uint8Array(16),
      duplex: 'half',
    } as RequestInit).catch(() => null);
    if (big) assert.equal(big.status, 413);

    const key = randomUUID();
    const uploaded = await call('POST', `/${ref}/files`, { bytes: pdf, name: 'apostila ficticia.pdf', key });
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    assert.equal(uploaded.body.receipt.source, 'user');
    const replay = await call('POST', `/${ref}/files`, { bytes: pdf, name: 'apostila ficticia.pdf', key });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.receipt.operationId, uploaded.body.receipt.operationId);
    assert.equal(storage.keys().length, 1, 'repetição não grava outra cópia');
    assert.ok(storage.keys()[0].startsWith('biblioteca/'), 'chave opaca, sem o nome original');

    const list = (await call('GET', `/${ref}/files`)).body;
    assert.equal(list.items.length, 1);
    const file = list.items[0];
    assert.equal(file.mediaType, 'application/pdf');
    assert.equal(file.pageCount, 2);
    assert.equal(file.extraction, 'text');
    assert.equal(file.sha256, createHash('sha256').update(pdf).digest('hex'));
    assert.equal(list.limits.usedBytes, pdf.byteLength);

    const search = (await call('GET', `/${ref}/files/${file.id}/search?q=a%C3%A7%C3%A3o`)).body;
    assert.equal(search.total, 1);
    assert.equal(search.hits[0].page, 2);
    assert.match((await call('GET', `/${ref}/files/${file.id}/pages/1`)).body.content, /Capitulo um/);

    const content = await call('GET', `/${ref}/files/${file.id}/content`);
    assert.equal(content.status, 200);
    assert.equal(content.headers.get('content-type'), 'application/pdf');
    assert.equal(content.headers.get('x-content-type-options'), 'nosniff');
    assert.match(content.headers.get('content-disposition') ?? '', /^attachment;/);
    assert.match(content.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.deepEqual([...(content.body as Uint8Array)], [...pdf]);

    // Âmbito errado não vê o arquivo.
    const other = await fetch(`${base}/api/v1/knowledge/${ref}/files/${file.id}/content?scope=profissional`, { headers: auth });
    assert.equal(other.status, 404);

    const reading = await call('PATCH', `/${ref}/files/${file.id}/reading`, { body: { expectedReadingVersion: 0, page: 2, excerpt: 'Segunda pagina' } });
    assert.equal(reading.status, 200, JSON.stringify(reading.body));
    assert.equal((await call('PATCH', `/${ref}/files/${file.id}/reading`, { body: { expectedReadingVersion: 0, page: 1, excerpt: '' } })).status, 409);
    assert.equal((await call('PATCH', `/${ref}/files/${file.id}/reading`, { body: { expectedReadingVersion: 1, page: 9, excerpt: '' } })).status, 400);
    assert.deepEqual((await call('GET', `/${ref}/files`)).body.items[0].reading.page, 2);

    assert.equal((await call('POST', `/${ref}/files/${file.id}/trash`, { body: {} })).status, 428);
    assert.equal((await call('POST', `/${ref}/files/${file.id}/trash`, { body: {}, ifMatch: '"1"' })).status, 200);
    assert.equal((await call('GET', `/${ref}/files/${file.id}/content`)).status, 409, 'na lixeira não abre');
    assert.equal((await call('POST', `/${ref}/files/${file.id}/restore`, { body: {}, ifMatch: '"2"' })).status, 200);
    assert.equal((await call('POST', `/${ref}/files/${file.id}/trash`, { body: {}, ifMatch: '"3"' })).status, 200);
    const trashed = (await call('GET', `/${ref}/files`)).body.items[0];
    assert.equal(trashed.purgeAfter, '2030-03-17T10:00:00.000Z');

    assert.deepEqual(await runLibraryFileMaintenance(store, storage, new Date('2030-03-01T00:00:00Z')), { purged: 0, staleUploads: 0, failures: 0 });
    assert.deepEqual(await runLibraryFileMaintenance(store, storage, new Date('2030-03-18T00:00:00Z')), { purged: 1, staleUploads: 0, failures: 0 });
    assert.equal(storage.keys().length, 0);
    assert.equal((await call('GET', `/${ref}/files`)).body.items.length, 0);
    assertHttpCoverage('g3-library-files', calls, JSON.parse(await readContract(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')));
    assert.ok(calls.length > 10);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await new Promise<void>((done) => bare.close(() => done()));
    await store.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
