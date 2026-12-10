// Item 5 — Atena generativa com provedor SIMULADO (nenhuma chamada real à OpenAI; nenhuma cota gasta).
// Dados fictícios. Cobre: fallback local, teto mensal, reserva/contabilização, contexto autorizado,
// idempotência, propostas confirmadas com source 'atena' e bloqueio do operador Dot.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { AtenaProviderError, openAiProvider, type AtenaProvider } from '../apps/api/src/atena-openai';
import { atenaCost, atenaInputEstimate, localAtenaIntent, parseAtenaReply, parseAtenaSettings } from '@imperador/domain';

const NOW = new Date('2030-02-15T10:00:00Z');

class MockProvider implements AtenaProvider {
  ready = true;
  calls: Array<{ model: string; messages: Array<{ role: string; content: string }>; maxOutputTokens: number }> = [];
  next: Array<() => Promise<{ content: string; inputTokens: number; outputTokens: number }>> = [];
  configured() {
    return this.ready;
  }
  async complete(input: { model: string; messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>; maxOutputTokens: number }) {
    this.calls.push(input);
    const step = this.next.shift();
    if (!step) throw new Error('chamada inesperada ao provedor simulado');
    return step();
  }
}

async function harness(prefix: string, provider: AtenaProvider) {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, prefix));
  const store = await createStore({ dataDir: directory, clock: () => NOW, atenaProvider: provider });
  const server = createApp({ store });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const session = await fetch(`${base}/api/session`);
  const cookie = session.headers.get('set-cookie')!.split(';')[0];
  const { csrfToken } = (await session.json()) as { csrfToken: string };
  async function human(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { Cookie: cookie, Origin: base };
    if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${base}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json()) as any };
  }
  async function close() {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith(prefix));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  return { store, base, human, close };
}

test('regras puras: custo arredondado para cima, estimativa conservadora, leitura defensiva e configuração', () => {
  assert.equal(atenaCost(1000, 500, { inputPriceMicroUsd: 1_000_000, outputPriceMicroUsd: 2_000_000 }), 2000);
  assert.equal(atenaCost(1, 1, { inputPriceMicroUsd: 1, outputPriceMicroUsd: 1 }), 1);
  assert.throws(() => atenaCost(1, 1, { inputPriceMicroUsd: null, outputPriceMicroUsd: 1 }));
  assert.ok(atenaInputEstimate([{ content: 'a'.repeat(400) }]) >= 200);
  assert.deepEqual(parseAtenaReply('texto livre').proposals, []);
  assert.equal(parseAtenaReply('{"reply":"Oi","proposals":[{"kind":"project.delete"},{"kind":"task.create","title":"x"}]}').proposals.length, 1);
  assert.deepEqual(localAtenaIntent('Criar tarefa: Comprar papel [Fictício]'), { kind: 'task.create', title: 'Comprar papel [Fictício]' });
  assert.deepEqual(localAtenaIntent('Nova tarefa: Ligar [Fictício] até 2030-03-01'), { kind: 'task.create', title: 'Ligar [Fictício]', dueDate: '2030-03-01' });
  assert.equal(localAtenaIntent('Replanejar o dia').kind, 'dayPlan.replan');
  assert.equal(localAtenaIntent('como estou hoje?').kind, 'summary');
  const base = { enabled: false, model: '', monthlyCapMicroUsd: 20_000_000, inputPriceMicroUsd: null, outputPriceMicroUsd: null, expectedVersion: 0 };
  assert.equal(parseAtenaSettings(base).monthlyCapMicroUsd, 20_000_000);
  assert.throws(() => parseAtenaSettings({ ...base, monthlyCapMicroUsd: 20_000_001 }), /Teto/);
  assert.throws(() => parseAtenaSettings({ ...base, enabled: true }), /preços/);
  assert.throws(() => parseAtenaSettings({ ...base, apiKey: 'x' }), /não permitido/);
});

test('provedor OpenAI: chave só do ambiente, corpo esperado, uso lido e erros sem vazar segredo (fetch simulado)', async () => {
  const fakeKey = 'sk-ficticio-' + 'x'.repeat(24);
  let seen: { url: string; init: RequestInit } | undefined;
  const ok = openAiProvider({ OPENAI_API_KEY: fakeKey }, (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"ok","proposals":[]}' } }], usage: { prompt_tokens: 12, completion_tokens: 3 } }), { status: 200 });
  }) as typeof fetch);
  assert.equal(ok.configured(), true);
  const result = await ok.complete({ model: 'modelo-ficticio', messages: [{ role: 'user', content: 'oi' }], maxOutputTokens: 50, signal: AbortSignal.timeout(1000) });
  assert.deepEqual(result, { content: '{"reply":"ok","proposals":[]}', inputTokens: 12, outputTokens: 3 });
  assert.equal(seen!.url, 'https://api.openai.com/v1/chat/completions');
  const body = JSON.parse(seen!.init.body as string);
  assert.equal(body.max_completion_tokens, 50);
  assert.equal(body.store, false);
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.equal((seen!.init.headers as Record<string, string>).Authorization, `Bearer ${fakeKey}`);
  assert.equal(openAiProvider({}, fetch).configured(), false);
  const denied = openAiProvider({ OPENAI_API_KEY: fakeKey }, (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch);
  await assert.rejects(
    denied.complete({ model: 'm', messages: [], maxOutputTokens: 1, signal: AbortSignal.timeout(1000) }),
    (error: AtenaProviderError) => error.possiblyBilled === false && !error.message.includes(fakeKey),
  );
  const down = openAiProvider({ OPENAI_API_KEY: fakeKey }, (async () => {
    throw new Error('rede');
  }) as unknown as typeof fetch);
  await assert.rejects(down.complete({ model: 'm', messages: [], maxOutputTokens: 1, signal: AbortSignal.timeout(1000) }), (e: AtenaProviderError) => e.possiblyBilled);
});

test('modo local sem chave: proposta confirmada vira fato com source atena; descarte e repetição seguros', async () => {
  const provider = new MockProvider();
  provider.ready = false;
  const h = await harness('imperador-atena-local-', provider);
  try {
    const usage = await h.human('GET', '/api/atena/usage');
    assert.equal(usage.body.generative.available, false);
    assert.match(usage.body.generative.reason, /OPENAI_API_KEY/);
    const sent = await h.human('POST', '/api/atena/messages?scope=pessoal', { operationId: randomUUID(), text: 'Criar tarefa: Revisar lista de compras [Fictício]' });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.equal(sent.body.mode, 'local');
    assert.equal(sent.body.costMicroUsd, 0);
    assert.equal(sent.body.proposals.length, 1);
    const proposal = sent.body.proposals[0];
    assert.equal(proposal.status, 'pending');
    // Nothing exists before the explicit confirmation.
    assert.equal((await h.store.getState(h.store.owner.id, 'pessoal')).tasks.length, 0);
    const accepted = await h.human('POST', `/api/atena/proposals/${proposal.id}/accept?scope=pessoal`, {});
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.result.receipt.source, 'atena');
    assert.equal(accepted.body.result.receipt.actorId, 'agent:atena');
    const tasks = (await h.store.getState(h.store.owner.id, 'pessoal')).tasks;
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].title, 'Revisar lista de compras [Fictício]');
    assert.equal(tasks[0].dueDate, '2030-02-15', 'prazo padrão visível no cartão: hoje');
    assert.match(proposal.details.find((d: any) => d.label === 'Prazo').value, /padrão: hoje/);
    const again = await h.human('POST', `/api/atena/proposals/${proposal.id}/accept?scope=pessoal`, {});
    assert.equal(again.status, 200);
    assert.equal((await h.store.getState(h.store.owner.id, 'pessoal')).tasks.length, 1, 'aceite repetido não duplica');
    assert.equal((await h.human('POST', `/api/atena/proposals/${proposal.id}/dismiss?scope=pessoal`, {})).status, 409);
    assert.equal((await h.human('POST', `/api/atena/proposals/${proposal.id}/accept?scope=profissional`, {})).status, 404, 'âmbitos separados');
    const second = await h.human('POST', '/api/atena/messages?scope=pessoal', { operationId: randomUUID(), text: 'Acompanhar: retorno do orçamento [Fictício]' });
    assert.equal(second.body.proposals[0].kind, 'followup.create');
    const dismissed = await h.human('POST', `/api/atena/proposals/${second.body.proposals[0].id}/dismiss?scope=pessoal`, {});
    assert.equal(dismissed.body.proposal.status, 'dismissed');
    assert.equal((await h.store.getState(h.store.owner.id, 'pessoal')).followups.length, 0);
    const events = await h.store.getEvents(h.store.owner.id, 'pessoal', 0, 50, 'atena');
    assert.equal(events.items.length, 1);
    const history = await h.human('GET', '/api/atena/messages?scope=pessoal');
    assert.equal(history.body.messages.length, 2);
    assert.equal((await h.human('GET', '/api/atena/messages?scope=profissional')).body.messages.length, 0);
    assert.equal(provider.calls.length, 0);
  } finally {
    await h.close();
  }
});

test('modo generativo simulado: contexto autorizado, custo persistido, idempotência, teto e falha do provedor', async () => {
  const provider = new MockProvider();
  const h = await harness('imperador-atena-gen-', provider);
  try {
    const owner = h.store.owner.id;
    const exec = (scope: 'pessoal' | 'profissional', command: Record<string, unknown>) =>
      h.store.execute(owner, { operationId: randomUUID(), command: { scope, ...command } });
    const own = await exec('pessoal', { type: 'task.create', title: 'Organizar documentos [Fictício]', dueDate: '2030-02-25' });
    await exec('profissional', { type: 'task.create', title: 'Segredo do outro âmbito [Fictício]', dueDate: '2030-02-25' });
    await exec('pessoal', { type: 'healthCheckin.create', date: '2030-02-14', mood: 'good', energy: 3, sleepMinutes: 420, trainingMinutes: null, note: 'Nota sensível de saúde [Fictício]' });
    const settings = await h.human('PUT', '/api/atena/settings', {
      enabled: true,
      model: 'modelo-ficticio',
      monthlyCapMicroUsd: 20_000_000,
      inputPriceMicroUsd: 1_000_000,
      outputPriceMicroUsd: 2_000_000,
      expectedVersion: 0,
    });
    assert.equal(settings.status, 200, JSON.stringify(settings.body));
    assert.equal((await h.human('PUT', '/api/atena/settings', { ...settings.body, version: undefined, expectedVersion: 0, monthlyCapMicroUsd: 30_000_000 })).status, 400);
    provider.next.push(async () => ({
      content: JSON.stringify({
        reply: 'Sugiro uma tarefa e trazer a outra para hoje.',
        proposals: [
          { kind: 'task.create', title: 'Separar comprovantes [Fictício]', dueDate: '2030-02-20', priority: 'high', projectId: null },
          { kind: 'task.create', title: '   ' },
          { kind: 'dayPlan.replan', day: '2030-02-15', taskIds: [own.receipt.entityId] },
          { kind: 'project.delete', projectId: 'x' },
        ],
      }),
      inputTokens: 1000,
      outputTokens: 500,
    }));
    const operationId = randomUUID();
    const sent = await h.human('POST', '/api/atena/messages?scope=pessoal', { operationId, text: 'O que faço hoje?' });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.equal(sent.body.mode, 'generative');
    assert.equal(sent.body.costMicroUsd, 2000);
    const kinds = sent.body.proposals.map((p: any) => p.kind);
    assert.ok(kinds.includes('task.create'));
    assert.ok(!kinds.includes('project.delete'), 'tipos fora da lista nunca viram proposta');
    assert.ok(kinds.includes('dayPlan.replan'), `replanejamento calculado pelo servidor: ${JSON.stringify(kinds)}`);
    const replan = sent.body.proposals.find((p: any) => p.kind === 'dayPlan.replan');
    const applied = await h.human('POST', `/api/atena/proposals/${replan.id}/accept?scope=pessoal`, {});
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    assert.equal(applied.body.result.receipt.source, 'atena');
    assert.equal(kinds.filter((k: string) => k === 'task.create').length, 1, 'proposta inválida descartada');
    // Authorized context only: active scope, no health data, no key, no other scope.
    const sentText = JSON.stringify(provider.calls[0].messages);
    assert.match(sentText, /Organizar documentos/);
    assert.doesNotMatch(sentText, /Segredo do outro âmbito/);
    assert.doesNotMatch(sentText, /Nota sensível de saúde/);
    assert.equal(provider.calls[0].model, 'modelo-ficticio');
    const replay = await h.human('POST', '/api/atena/messages?scope=pessoal', { operationId, text: 'O que faço hoje?' });
    assert.equal(replay.body.id, sent.body.id);
    assert.equal(provider.calls.length, 1, 'repetição não chama o provedor de novo');
    assert.equal((await h.human('POST', '/api/atena/messages?scope=pessoal', { operationId, text: 'outro texto' })).status, 409);
    let usage = (await h.human('GET', '/api/atena/usage')).body;
    assert.deepEqual([usage.spentMicroUsd, usage.calls, usage.inputTokens, usage.outputTokens, usage.month], [2000, 1, 1000, 500, '2030-02']);

    // Provider failure that may have been billed: the reservation is charged, local answer returned.
    provider.next.push(async () => {
      throw new AtenaProviderError('O provedor não respondeu a tempo.', true);
    });
    const failed = await h.human('POST', '/api/atena/messages?scope=pessoal', { operationId: randomUUID(), text: 'Resumo do dia' });
    assert.equal(failed.body.mode, 'local');
    assert.match(failed.body.notice, /contabilizado/);
    assert.ok(failed.body.costMicroUsd > 0);
    usage = (await h.human('GET', '/api/atena/usage')).body;
    assert.equal(usage.spentMicroUsd, 2000 + failed.body.costMicroUsd);
    assert.equal(usage.reservedMicroUsd, 0);

    // Cap: lower it to the amount already spent plus a little; the next call would exceed it.
    const current = (await h.human('GET', '/api/atena/settings')).body;
    await h.human('PUT', '/api/atena/settings', {
      enabled: true,
      model: current.model,
      monthlyCapMicroUsd: usage.spentMicroUsd + 100,
      inputPriceMicroUsd: current.inputPriceMicroUsd,
      outputPriceMicroUsd: current.outputPriceMicroUsd,
      expectedVersion: current.version,
    });
    const capped = await h.human('POST', '/api/atena/messages?scope=pessoal', { operationId: randomUUID(), text: 'Mais uma pergunta' });
    assert.equal(capped.body.mode, 'local');
    assert.match(capped.body.notice, /teto mensal/);
    assert.equal(provider.calls.length, 2, 'teto bloqueia a chamada antes do provedor');
    const context = await h.human('GET', '/api/atena/context?scope=pessoal');
    assert.ok(context.body.excluded.some((e: string) => e.startsWith('Saúde')));
  } finally {
    await h.close();
  }
});

test('Atena e gestão de credenciais são exclusivas da sessão humana', async () => {
  const provider = new MockProvider();
  const h = await harness('imperador-atena-dot-', provider);
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await h.store.registerDotCredential(token);
    for (const path of ['/api/atena/usage', '/api/atena/messages?scope=pessoal', '/api/agents/dot/credentials']) {
      const response = await fetch(`${h.base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(response.status, 403, path);
    }
    const write = await fetch(`${h.base}/api/atena/messages?scope=pessoal`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId: randomUUID(), text: 'oi' }),
    });
    assert.equal(write.status, 403);
    const noCsrf = await fetch(`${h.base}/api/atena/settings`, { method: 'PUT', headers: { Origin: h.base, 'Content-Type': 'application/json' }, body: '{}' });
    assert.ok([401, 403].includes(noCsrf.status));
  } finally {
    await h.close();
  }
});
