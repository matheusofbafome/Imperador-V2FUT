// ACO/CAL — compromissos, importação ICS, planejador e decisão de acompanhamentos por HTTP real (dados fictícios).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { acoFixture } from './aco-fixture';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const ics = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:ficticio-1@example.invalid',
  'SUMMARY:[Fictício] Reunião importada',
  'DTSTART:20261204T140000Z',
  'DTEND:20261204T150000Z',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('HTTP: compromissos, ICS, proposta/aceite do planejador e checagem de acompanhamento', async (t) => {
  const f = await acoFixture(t, '2026-12-03T10:00:00Z', 'imperador-cal-http-');
  const server = createApp({ store: f.store });
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  await f.store.registerDotCredential(token);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise<void>((done) => server.close(() => done())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const calls: SuccessfulHttpCall[] = [];
  async function call(method: string, path: string, options: { body?: unknown; ifMatch?: string; scope?: string } = {}) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (method !== 'GET') headers['Idempotency-Key'] = randomUUID();
    if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const url = `${base}/api/v1${path}${path.includes('?') ? '&' : '?'}scope=${options.scope ?? 'pessoal'}`;
    const response = await fetch(url, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
    const body = (await response.json()) as any;
    if (response.ok) calls.push({ method, path: `/api/v1${path.split('?')[0]}` });
    return { status: response.status, body };
  }

  // Compromisso: criar, alterar (If-Match), excluir.
  const input = { title: '[Fictício] Consulta', description: '', location: '', allDay: false, startDate: '2026-12-04', endDate: '2026-12-04', startTime: '09:00', endTime: '10:00', nature: 'fixed', recurrence: 'none', recurrenceUntil: null, alertMinutes: null };
  const created = await call('POST', '/calendar-events', { body: input });
  assert.equal(created.status, 201);
  const eventId = created.body.receipt.entityId as string;
  assert.equal((await call('PATCH', `/calendar-events/${eventId}`, { body: { ...input, title: '[Fictício] Consulta 2' } })).status, 428);
  const updated = await call('PATCH', `/calendar-events/${eventId}`, { body: { ...input, title: '[Fictício] Consulta 2' }, ifMatch: '"1"' });
  assert.equal(updated.status, 201);
  assert.equal((await call('PATCH', `/calendar-events/${eventId}`, { body: input, ifMatch: '"1"' })).status, 409, 'versão velha');
  const calendar = (await call('GET', '/calendar?from=2026-12-03&to=2026-12-06')).body;
  assert.ok(calendar.events.some((e: any) => e.id === eventId && e.title === '[Fictício] Consulta 2'));
  assert.equal((await call('DELETE', `/calendar-events/${eventId}`, { ifMatch: '"2"', body: {} })).status, 201);

  // ICS somente leitura; reimportar não duplica.
  const prePath = '/calendar-imports/ics/preview';
  const preBefore = await call('POST', prePath, { body: { content: ics } });
  assert.equal(preBefore.status, 200);
  assert.deepEqual({ ...preBefore.body, skipped: preBefore.body.skipped.length }, { created: 1, updated: 0, unchanged: 0, skipped: 0, total: 1 });
  const imported = await call('POST', '/calendar-imports/ics', { body: { content: ics, calendarName: '[Fictício]' } });
  assert.equal(imported.status, 201);
  const preAfter = await call('POST', prePath, { body: { content: ics } });
  assert.deepEqual({ created: preAfter.body.created, unchanged: preAfter.body.unchanged }, { created: 0, unchanged: 1 }, 'prévia após importar mostra duplicado');
  assert.equal((await call('POST', '/calendar-imports/ics', { body: { content: 'texto qualquer' } })).status, 400);
  const events = (await call('GET', '/calendar?from=2026-12-03&to=2026-12-06')).body.events;
  assert.equal(events.filter((e: any) => e.externalId === 'ficticio-1@example.invalid').length, 1);

  // Planejador: proposta e aceite (total), com verificação do plano velho.
  await f.run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Tarefa', estimateMinutes: 60, dueDate: '2026-12-05' });
  const proposal = (await call('GET', '/day-plan/proposal?from=2026-12-03&to=2026-12-05')).body;
  assert.equal(proposal.items.length, 1);
  assert.equal((await call('GET', '/day-plan/proposal?from=2026-12-03')).status, 400);
  const moves = proposal.items.map((i: any) => ({ taskId: i.taskId, expectedVersion: i.expectedVersion, plannedDate: i.date, plannedTime: i.time }));
  const body = { from: proposal.from, to: proposal.to, taskIds: null, fingerprint: proposal.fingerprint, moves };
  assert.equal((await call('POST', '/day-plan/schedules', { body: { ...body, fingerprint: '0'.repeat(64) } })).status, 409);
  assert.equal((await call('POST', '/day-plan/schedules', { body })).status, 201);

  // Acompanhamento: criar com unidade livre, decidir a checagem e ler o histórico.
  const followup = await call('POST', '/followups', { body: { title: '[Fictício] Cobrar retorno', projectId: null, nextCheckDate: '2026-12-01', externalDueDate: null, intervalUnit: 'weeks', intervalValue: 2, recurrenceMode: 'after_contact' } });
  assert.equal(followup.status, 201);
  const followupId = followup.body.receipt.entityId as string;
  await f.store.reconcile();
  const listed = (await call('GET', '/followups')).body.items.find((x: any) => x.id === followupId); // a reconciliação gera a checagem vencida
  assert.ok(listed.activeTaskId);
  const decided = await call('POST', `/followups/${followupId}/check`, { body: { action: 'remind_later', note: '', until: '2026-12-05' }, ifMatch: `"${listed.version}"` });
  assert.equal(decided.status, 201);
  assert.equal((await call('POST', `/followups/${followupId}/check`, { body: { action: 'inexistente' }, ifMatch: `"${listed.version + 1}"` })).status, 400);
  const history = (await call('GET', `/followup-checks?followupId=${followupId}`)).body;
  assert.equal(history.items[0].action, 'remind_later');

  const document = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
  assertHttpCoverage('planning', calls, document);
});
