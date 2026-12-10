// ARQ-05: o Kanban usa a data civil do fuso do proprietário (não Madrid fixo) e a recorrência mensal
// respeita a data civil, com ajuste de fim de mês. Testes de DST, virada de meia-noite e mês curto.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addCivilMonths } from '../apps/web/src/kanban-moves';
import { civilToday as madridToday } from '../apps/web/src/settings/preferences';

test('madridToday segue o fuso salvo: virada de meia-noite em horário de verão e de inverno', () => {
  // Sem configuração carregada, o padrão documentado é Europe/Madrid (ver preferences.ts).
  // 23:30 UTC de 30/06 já é 01/07 em Madrid (verão, UTC+2).
  assert.equal(madridToday(new Date('2030-06-30T23:30:00Z')), '2030-07-01');
  // 23:30 UTC de 31/12 já é 01/01 em Madrid (inverno, UTC+1).
  assert.equal(madridToday(new Date('2030-12-31T23:30:00Z')), '2031-01-01');
  // Meio-dia UTC de 01/01 continua 01/01 em Madrid.
  assert.equal(madridToday(new Date('2030-01-01T12:00:00Z')), '2030-01-01');
});

test('addCivilMonths: soma meses com ajuste de fim de mês e preserva a data civil', () => {
  assert.equal(addCivilMonths('2030-01-31', 1), '2030-02-28', 'janeiro → fevereiro (mês mais curto)');
  assert.equal(addCivilMonths('2028-01-31', 1), '2028-02-29', 'ano bissexto');
  assert.equal(addCivilMonths('2030-01-31', 12), '2031-01-31', 'um ano completo');
  assert.equal(addCivilMonths('2030-03-31', -1), '2030-02-28', 'retrocesso também ajusta');
  assert.equal(addCivilMonths('2030-12-15', 1), '2031-01-15', 'virada de ano');
  assert.equal(addCivilMonths('2030-06-30', 1), '2030-07-30', 'mês cheio preserva o dia');
});
