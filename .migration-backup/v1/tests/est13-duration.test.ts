// EST-13: duração humana vira segundos exatos (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import { durationSeconds } from '../apps/web/src/studies/shared';

test('45 minutos são exatamente 2700 segundos, em todos os formatos aceitos', () => {
  for (const text of ['45', '45min', '45 m', '0:45', '00:45']) assert.equal(durationSeconds(text), 2700, text);
  for (const text of ['1:30', '1h30', '1h 30', '1h30min', '90']) assert.equal(durationSeconds(text), 5400, text);
  assert.equal(durationSeconds('2h'), 7200);
  assert.equal(durationSeconds('120'), 7200);
});

test('entradas ambíguas ou inválidas são recusadas, sem adivinhar', () => {
  for (const text of ['', '0', 'abc', '1:75', '1h75', '25h', '1441', '-5', '1,5', '1.5h']) assert.equal(durationSeconds(text), null, text);
});
