// GAP a (V1.2-WAVE4): conteúdo mínimo do cartão. Revisão FSRS exige pergunta OU conteúdo (resposta);
// revisão manual pode ser só um lembrete com título; lacunas seguem exigindo {{c1::..}}; sem matéria só pela sessão.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { DomainError } from '@imperador/domain';
import { parseStudiesCommand } from '../packages/domain/src/studies';

const bad = (error: unknown) => error instanceof DomainError && error.code === 'VALIDATION_ERROR';
const base = { type: 'studyReview.create', scope: 'pessoal', subjectId: null, plannedDate: '2030-02-04', title: '[Fictício] Cartão' };

test('cartão FSRS exige pergunta ou conteúdo; manual aceita só o título', () => {
  assert.throws(() => parseStudiesCommand({ ...base, mode: 'fsrs' }), bad);
  assert.throws(() => parseStudiesCommand({ ...base, mode: 'fsrs', prompt: '   ', answer: '' }), bad);
  assert.ok(parseStudiesCommand({ ...base, mode: 'fsrs', prompt: 'Pergunta?' }), 'só a pergunta basta');
  assert.ok(parseStudiesCommand({ ...base, mode: 'fsrs', answer: 'Conteúdo a recordar' }), 'só o conteúdo basta');
  assert.ok(parseStudiesCommand({ ...base, mode: 'manual' }), 'revisão manual segue só com título');
  assert.throws(() => parseStudiesCommand({ ...base, mode: 'fsrs', prompt: 'sem marcação', cardType: 'cloze' }), bad);
  assert.ok(parseStudiesCommand({ ...base, mode: 'fsrs', prompt: 'A {{c1::célula}} divide.', cardType: 'cloze' }));
});

test('geração: sem matéria exige sessão e recusa atividades', () => {
  const generate = { type: 'studyReview.generate', scope: 'pessoal', plannedDate: '2030-02-04' };
  assert.throws(() => parseStudiesCommand({ ...generate, subjectId: null, sessionId: null, activityIds: [randomUUID()] }), bad);
  assert.throws(() => parseStudiesCommand({ ...generate, subjectId: null, sessionId: randomUUID(), activityIds: [randomUUID()] }), bad);
  assert.ok(parseStudiesCommand({ ...generate, subjectId: null, sessionId: randomUUID(), activityIds: [] }));
  assert.ok(parseStudiesCommand({ ...generate, subjectId: randomUUID(), sessionId: null, activityIds: [randomUUID()] }));
});
