// EST-24: exportação/importação de flashcards (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import { exportFlashcardsJson, exportFlashcardsTsv, parseFlashcards } from '../packages/domain/src/study-cards-io';
import type { StudyReview } from '../packages/contracts/src/studies';

const review = (patch: Partial<StudyReview>) =>
  ({ id: '11111111-1111-4111-8111-111111111111', subjectId: 's', title: 'T', prompt: 'Capital da França?', answer: 'Paris', mode: 'fsrs', repetitions: 3, dueAt: '2030-02-10T12:00:00.000Z', tags: ['geo'], ...patch }) as StudyReview;

test('JSON exportado volta como rascunhos novos, sem histórico inventado', () => {
  const json = exportFlashcardsJson([review({}), review({ prompt: 'A {{c1::água}} ferve a 100 °C', cardType: 'cloze', tags: [] })], () => '[Fictício] Geografia', new Date('2030-02-04T12:00:00Z'));
  assert.equal(JSON.parse(json).cards[0].memory.repetitions, 3);
  const cards = parseFlashcards(json);
  assert.equal(cards.length, 2);
  assert.deepEqual(cards[0], { title: 'T', prompt: 'Capital da França?', answer: 'Paris', cardType: 'qa', tags: ['geo'] });
  assert.equal(cards[1].cardType, 'cloze');
  assert.equal('memory' in cards[0], false);
});
test('TSV estilo Anki: frente, verso e etiquetas; comentários ignorados', () => {
  const cards = parseFlashcards('# comentário\nH2O?\tÁgua\tquimica basico\nSó frente');
  assert.deepEqual(cards.map((c) => [c.prompt, c.answer, c.tags]), [['H2O?', 'Água', ['quimica', 'basico']], ['Só frente', '', []]]);
  assert.equal(exportFlashcardsTsv([review({ answer: 'Pa\nris' })]), 'Capital da França?\tPa ris\tgeo');
});
test('entradas inválidas são recusadas', () => {
  const bad = [
    '',
    '{"format":"outro"}',
    '{"format":"imperador.flashcards","version":1,"cards":[{"prompt":"","answer":"x"}]}',
    'ok\tx\n\tsem frente',
    '{"format":"imperador.flashcards","version":1,"cards":[{"prompt":"sem lacuna","cardType":"cloze"}]}',
  ];
  for (const value of bad) assert.throws(() => parseFlashcards(value), /./, value);
});
