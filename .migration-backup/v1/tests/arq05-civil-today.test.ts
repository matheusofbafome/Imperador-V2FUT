// ARQ-05: a data civil da interface vem do fuso salvo; Madrid é só o padrão documentado.
import assert from 'node:assert/strict';
import test from 'node:test';
import { civilMonth, civilToday, currentTimeZone } from '../apps/web/src/settings/preferences';

test('sem configuração carregada, o padrão documentado é Madrid e a virada de dia respeita o fuso', () => {
  assert.equal(currentTimeZone(), 'Europe/Madrid');
  // 23:30 UTC de 30/06 já é 01/07 em Madrid (verão, UTC+2).
  assert.equal(civilToday(new Date('2030-06-30T23:30:00Z')), '2030-07-01');
  assert.equal(civilMonth(new Date('2030-06-30T23:30:00Z')), '2030-07');
  // Horário de inverno (UTC+1): 23:30 UTC de 31/12 já é 01/01.
  assert.equal(civilToday(new Date('2030-12-31T23:30:00Z')), '2031-01-01');
});
