// BIB-05: rota de captura recusa URL interna e sugere pelo endereço sem rede (dados fictícios).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';

test('POST /knowledge/capture: URL privada é recusada; lookup=false sugere sem rede', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-bib05-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-02-04T12:00:00Z') });
  const server = createApp({ store });
  t.after(async () => {
    server.close();
    await store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  await store.registerDotCredential(token);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (body: unknown) =>
    fetch(`${base}/api/v1/knowledge/capture?scope=pessoal`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const blocked = await call({ url: 'http://169.254.169.254/latest/meta-data' });
  assert.equal(blocked.status, 400);
  const offline = await call({ url: 'https://exemplo.org/guia-de-estudo', lookup: false });
  assert.equal(offline.status, 200);
  const body = (await offline.json()) as { title: string; fetched: boolean };
  assert.deepEqual([body.title, body.fetched], ['guia de estudo', false]);
});
