// EST-09: importação de sumário/Markdown/CSV (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCurriculumOutline } from '../packages/domain/src/studies';

test('sumário numerado preserva 1.1 e hierarquia sem inventar tipo', () => {
  const items = parseCurriculumOutline('Matemática\n1. Álgebra\n1.1 Equações\n1.2 Sistemas lineares\n2. Geometria\n2.1 Triângulos\n2.2 Polígonos\n2.3 Exercícios de fixação');
  assert.deepEqual(items.map((i) => i.title), ['Matemática', '1. Álgebra', '1.1 Equações', '1.2 Sistemas lineares', '2. Geometria', '2.1 Triângulos', '2.2 Polígonos', '2.3 Exercícios de fixação']);
  assert.equal(items[7].kind, null);
});
test('lista simples continua retirando marcadores de numeração', () => {
  assert.deepEqual(parseCurriculumOutline('1. Aula 1\n2) Aula 2\n- Leitura do capítulo').map((i) => i.title), ['Aula 1', 'Aula 2', 'Leitura do capítulo']);
});
test('Markdown, checkbox, páginas finais e pipe', () => {
  const items = parseCurriculumOutline('# Unidade 1\n- [ ] Capítulo 2 (p. 10-12)\n- [x] Lista | exercícios | p. 5');
  assert.equal(items[1].title, 'Capítulo 2');
  assert.deepEqual(items[1].pages, [10, 11, 12]);
  assert.equal(items[2].kind, 'exercise');
  assert.deepEqual(items[2].pages, [5]);
});
test('CSV com cabeçalho e aspas', () => {
  const items = parseCurriculumOutline('título;tipo;páginas\n"Aula 1; limites";aula;3-4\nSimulado final;avaliação;');
  assert.equal(items[0].title, 'Aula 1; limites');
  assert.equal(items[0].kind, 'lesson');
  assert.deepEqual(items[0].pages, [3, 4]);
  assert.equal(items[1].kind, 'assessment');
});
test('tipo desconhecido segue recusado', () => {
  assert.throws(() => parseCurriculumOutline('Algo | xyz'), /Não reconheci/);
});
test('EST-08: níveis vêm da numeração, de títulos Markdown e do recuo', () => {
  const a = parseCurriculumOutline('Matemática\n1. Álgebra\n1.1 Equações\n1.1.1 Primeiro grau\n2. Geometria');
  assert.deepEqual(a.map((i) => i.level ?? 0), [0, 0, 1, 2, 0]);
  const b = parseCurriculumOutline('# Unidade\n## Capítulo\n### Tópico');
  assert.deepEqual(b.map((i) => i.level ?? 0), [0, 1, 2]);
  const c = parseCurriculumOutline('Curso\n  Módulo\n    Aula');
  assert.deepEqual(c.map((i) => i.level ?? 0), [0, 1, 2]);
});
