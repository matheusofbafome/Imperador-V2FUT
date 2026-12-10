// CAL-02/04/05 + CEN-03 integrado (dados fictícios, banco temporário): compromissos, conflitos, ICS e privacidade.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DomainError, detectConflicts, expandEvent, parseIcs } from '@imperador/domain';
import { acoFixture } from './aco-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const base = {
  description: '',
  location: '',
  allDay: false,
  startDate: '2026-12-03',
  endDate: '2026-12-03',
  startTime: '10:00',
  endTime: '11:00',
  nature: 'fixed',
  recurrence: 'none',
  recurrenceUntil: null,
  alertMinutes: null,
};

test('domínio: recorrência expande sem deriva e eventos de vários dias viram peças diárias', () => {
  const weekly = expandEvent({ ...base, startDate: '2026-12-03', endDate: '2026-12-03', recurrence: 'weekly', recurrenceUntil: '2026-12-24' } as never, '2026-12-01', '2026-12-31');
  assert.deepEqual(weekly.map((p) => p.date), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24']);
  const monthly = expandEvent({ ...base, startDate: '2026-01-31', endDate: '2026-01-31', recurrence: 'monthly', recurrenceUntil: null } as never, '2026-02-01', '2026-03-31');
  assert.deepEqual(monthly.map((p) => p.date), ['2026-02-28', '2026-03-31']);
  const trip = expandEvent({ ...base, startDate: '2026-12-03', endDate: '2026-12-05', startTime: '20:00', endTime: '09:00' } as never, '2026-12-01', '2026-12-31');
  assert.deepEqual(trip.map((p) => [p.date, p.start, p.end]), [['2026-12-03', 1200, 1440], ['2026-12-04', 0, 1440], ['2026-12-05', 0, 540]]);
});

test('domínio: conflito real só entre fixos; flexível vira sobreposição planejada; reserva opcional e informação não contam', () => {
  const i = (key: string, start: number, end: number, cls: 'fixed' | 'flexible' | 'optional' | 'informational') => ({ key, date: '2026-12-03', start, end, class: cls, title: null, foreign: false });
  const found = detectConflicts([i('a', 600, 660, 'fixed'), i('b', 630, 700, 'fixed'), i('c', 640, 650, 'flexible'), i('d', 600, 700, 'optional'), i('e', 0, 1440, 'informational')]);
  assert.deepEqual(found.map((c) => [c.a, c.b, c.kind]).sort(), [['a', 'b', 'fixed_conflict'], ['a', 'c', 'flexible_overlap'], ['b', 'c', 'flexible_overlap']]);
});

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:fict-001@example.test',
  'SUMMARY:Reunião de alinhamento (fictícia)',
  'DTSTART;TZID=America/Sao_Paulo:20261204T100000',
  'DTEND;TZID=America/Sao_Paulo:20261204T110000',
  'LOCATION:Sala 1',
  'DESCRIPTION:Linha um\\nlinha dois',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:fict-002@example.test',
  'SUMMARY:Aniversário fictício',
  'DTSTART;VALUE=DATE:20261206',
  'DTEND;VALUE=DATE:20261207',
  'RRULE:FREQ=YEARLY',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:fict-003@example.test',
  'SUMMARY:Série complexa',
  'DTSTART:20261207T090000Z',
  'RRULE:FREQ=WEEKLY;BYDAY=MO,WE',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:fict-004@example.test',
  'SUMMARY:Em UTC',
  'DTSTART:20261208T120000Z',
  'DTEND:20261208T130000Z',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('domínio: ICS converte fusos para o do dono, aceita dia inteiro e recusa com motivo o que não representa', () => {
  const parsed = parseIcs(ICS, 'Europe/Madrid');
  const byUid = Object.fromEntries(parsed.events.map((e) => [e.uid, e.input]));
  // São Paulo UTC−3 em dezembro; Madrid UTC+1 → 14:00–15:00.
  assert.equal(byUid['fict-001@example.test'].startTime, '14:00');
  assert.equal(byUid['fict-001@example.test'].endTime, '15:00');
  assert.equal(byUid['fict-001@example.test'].description, 'Linha um\nlinha dois');
  assert.equal(byUid['fict-002@example.test'].allDay, true);
  assert.equal(byUid['fict-002@example.test'].endDate, '2026-12-06', 'DTEND exclusivo vira o último dia');
  assert.equal(byUid['fict-002@example.test'].recurrence, 'yearly');
  assert.equal(byUid['fict-004@example.test'].startTime, '13:00');
  assert.deepEqual(parsed.skipped.map((s) => s.uid), ['fict-003@example.test']);
  assert.match(parsed.skipped[0].reason, /RECORRENCIA_NAO_SUPORTADA/);
});

async function setup(t: import('node:test').TestContext) {
  const f = await acoFixture(t, '2026-12-03T10:00:00Z', 'imperador-cal-');
  const create = (scope: 'pessoal' | 'profissional', over: Record<string, unknown> = {}) =>
    f.run({ type: 'calendarEvent.create', scope, title: '[Fictício] Consulta', ...base, ...over });
  const calendar = (scope: 'pessoal' | 'profissional' = 'pessoal', from = '2026-12-01', to = '2026-12-31') =>
    f.store.getCalendar(f.owner, scope, from, to) as Promise<import('@imperador/contracts').CalendarView>;
  return { ...f, create, calendar };
}

test('CAL-02: compromisso independente sem tarefa artificial; editar e excluir com versão; sem duplicar ao trocar de visão', async (t) => {
  const s = await setup(t);
  const id = (await s.create('pessoal')).receipt.entityId;
  assert.equal((await s.state()).tasks.length, 0, 'nenhuma tarefa com prazo foi criada');
  const day = await s.calendar('pessoal', '2026-12-03', '2026-12-03');
  const month = await s.calendar();
  const key = (v: typeof day) => v.items.filter((i) => i.sourceId === id).map((i) => `${i.sourceType}:${i.sourceId}:${i.occurrenceKey}`);
  assert.deepEqual(key(day), key(month).filter((k) => k.endsWith('2026-12-03')));
  assert.equal(month.items.filter((i) => i.sourceId === id).length, 1);
  const event = month.events.find((e) => e.id === id)!;
  assert.equal(event.timezone, 'Europe/Madrid');
  await assert.rejects(s.run({ type: 'calendarEvent.update', scope: 'pessoal', eventId: id, expectedVersion: 9, ...base, title: 'x' }), code('VERSION_CONFLICT'));
  await s.run({ type: 'calendarEvent.update', scope: 'pessoal', eventId: id, expectedVersion: event.version, ...base, title: '[Fictício] Consulta remarcada', startTime: '15:00', endTime: '16:00' });
  const moved = (await s.calendar()).items.find((i) => i.sourceId === id)!;
  assert.equal(moved.time, '15:00');
  assert.equal(moved.minutes, 60);
  await s.run({ type: 'calendarEvent.delete', scope: 'pessoal', eventId: id, expectedVersion: event.version + 1 });
  assert.equal((await s.calendar()).items.filter((i) => i.sourceId === id).length, 0);
  await assert.rejects(s.create('pessoal', { endTime: '09:00' }), code('VALIDATION_ERROR'));
  await assert.rejects(s.create('pessoal', { allDay: true }), code('VALIDATION_ERROR'));
});

test('CAL-04: dois fixos que se sobrepõem são conflito real, mas ambos são gravados; flexível só sobrepõe', async (t) => {
  const s = await setup(t);
  await s.create('pessoal', { title: '[Fictício] A' });
  await s.create('pessoal', { title: '[Fictício] B', startTime: '10:30', endTime: '11:30' });
  await s.create('pessoal', { title: '[Fictício] C flexível', startTime: '10:45', endTime: '11:15', nature: 'flexible' });
  const view = await s.calendar('pessoal', '2026-12-03', '2026-12-03');
  assert.equal(view.items.filter((i) => i.kind === 'event').length, 3, 'nada foi bloqueado');
  assert.deepEqual(view.conflicts.map((c) => c.kind).sort(), ['fixed_conflict', 'flexible_overlap', 'flexible_overlap']);
});

test('CEN-03: tempo profissional ocupa o dia pessoal, mas conteúdo e itens não aparecem no outro âmbito', async (t) => {
  const s = await setup(t);
  s.setNow('2026-12-03T07:00:00Z'); // 08:00 em Madrid
  await s.create('profissional', { title: '[Fictício] Reunião confidencial', startTime: '13:00', endTime: '15:00' });
  const personal = await s.store.getDayOverview(s.owner, 'pessoal');
  assert.equal(personal.capacity.foreignBusyMinutes, 120);
  assert.equal(personal.capacity.workReserveBalance, 0, 'a reunião já satisfaz a reserva de 120 min');
  const personalCalendar = await s.calendar('pessoal');
  assert.ok(!JSON.stringify(personalCalendar).includes('confidencial'));
  assert.equal(personalCalendar.items.filter((i) => i.kind === 'event').length, 0);
  assert.ok(!JSON.stringify(personal).includes('confidencial'));
  // Recíproco: o Profissional também enxerga o tempo pessoal ocupado, sem conteúdo.
  await s.create('pessoal', { title: '[Fictício] Consulta privada', startTime: '09:00', endTime: '10:00' });
  const pro = await s.store.getDayOverview(s.owner, 'profissional');
  assert.equal(pro.capacity.foreignBusyMinutes, 60);
  assert.ok(!JSON.stringify(pro).includes('privada'));
});

test('CAL-05: importação ICS preserva origem/UID, não duplica, atualiza, marca removidos e nunca apaga em silêncio', async (t) => {
  const s = await setup(t);
  await s.run({ type: 'calendarImport.ics', scope: 'pessoal', content: ICS, calendarName: 'Agenda fictícia' });
  const first = (await s.calendar()).events;
  assert.equal(first.length, 3);
  const e1 = first.find((e) => e.externalId === 'fict-001@example.test')!;
  assert.equal(e1.externalSource, 'ics');
  assert.equal(e1.externalCalendar, 'Agenda fictícia');
  assert.equal(e1.externalState, 'imported');
  assert.ok(e1.externalSyncedAt);
  await s.run({ type: 'calendarImport.ics', scope: 'pessoal', content: ICS, calendarName: 'Agenda fictícia' });
  assert.equal((await s.calendar()).events.length, 3, 'reimportar não duplica');
  // Muda no arquivo: título novo em UID 001; UID 004 some do arquivo.
  const changed = ICS.replace('Reunião de alinhamento (fictícia)', 'Reunião remarcada (fictícia)')
    .replace(/BEGIN:VEVENT\r\nUID:fict-004[\s\S]*?END:VEVENT\r\n/, '');
  await s.run({ type: 'calendarImport.ics', scope: 'pessoal', content: changed, calendarName: 'Agenda fictícia' });
  const after = await s.calendar();
  assert.equal(after.events.find((e) => e.externalId === 'fict-001@example.test')!.title, 'Reunião remarcada (fictícia)');
  assert.equal(after.events.find((e) => e.externalId === 'fict-004@example.test'), undefined, 'removido na origem some da vista');
  const [row] = (await s.store.queryPlanning(s.owner, 'pessoal', { kind: 'calendarEvents', from: '2026-12-01', to: '2026-12-31', includeRemoved: true })) as Array<{ externalState: string; externalId: string }>;
  assert.ok(row, 'a cópia local continua guardada');
  await assert.rejects(s.run({ type: 'calendarImport.ics', scope: 'pessoal', content: 'texto qualquer', calendarName: null }), code('VALIDATION_ERROR'));
});

test('CAL-04: sobreposição com o outro âmbito aparece como aviso, só com o horário e sem conteúdo', async (t) => {
  const f = await acoFixture(t, '2026-12-01T10:00:00Z');
  await f.run({ type: 'calendarEvent.create', scope: 'pessoal', title: '[Fictício] Dentista', ...base });
  await f.run({ type: 'calendarEvent.create', scope: 'profissional', title: '[Fictício] Reunião sigilosa', ...base, startTime: '10:30', endTime: '11:30' });
  const view = (await f.store.getCalendar(f.owner, 'pessoal', '2026-12-03', '2026-12-03')) as import('@imperador/contracts').CalendarView;
  const cross = view.conflicts.filter((c) => c.foreign);
  assert.equal(cross.length, 1);
  assert.equal(cross[0].kind, 'flexible_overlap', 'nunca é conflito bloqueante');
  assert.deepEqual([cross[0].start, cross[0].end], [630, 660]);
  assert.ok(!JSON.stringify(view).includes('sigilosa'), 'o conteúdo do outro âmbito não atravessa');
});
