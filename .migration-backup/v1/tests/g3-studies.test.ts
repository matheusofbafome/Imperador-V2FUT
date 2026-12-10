// G3 — renomeação na atualização seletiva de currículo (similaridade de títulos, dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import { titleSimilarity } from '../apps/api/src/studies-import';

test('títulos parecidos contam como renomeação; diferentes não', () => {
  assert.ok(titleSimilarity('Aula 3 — Funções afins', 'Aula 3: Funções Afins e lineares') >= 0.55);
  assert.ok(titleSimilarity('[Fictício] Introdução à Química', '[Fictício] Introducao a quimica') > 0.95);
  assert.ok(titleSimilarity('Alcanos', 'Geometria espacial') < 0.3);
  assert.equal(titleSimilarity('', 'x'), 0);
});
