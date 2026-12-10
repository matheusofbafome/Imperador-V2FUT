// EST-23: classifica a edição de um cartão para decidir se o histórico de memória pode ser mantido.
import { studySearchKey, studyTextSimilarity } from '../../../packages/domain/src/studies';

export type CardEditKind = 'none' | 'typo' | 'complement' | 'presentation' | 'substantial';
const key = (value: string) => studySearchKey(value).replace(/\s+/g, ' ');
/** Similaridade de Dice por bigramas (0 a 1) sobre a chave de busca sem acentos/caixa. */
export function textSimilarity(a: string, b: string): number {
  return dice(a, b);
}
function dice(a: string, b: string): number {
  return studyTextSimilarity(a, b);
}
/** Determinístico: não depende de declaração do usuário nem de IA. */
export function classifyCardEdit(
  before: { prompt: string; answer: string },
  after: { prompt: string; answer: string },
): CardEditKind {
  if (before.prompt === after.prompt && before.answer === after.answer) return 'none';
  const promptDice = before.prompt === after.prompt ? 1 : dice(before.prompt, after.prompt);
  const answerDice = before.answer === after.answer ? 1 : dice(before.answer, after.answer);
  // A pergunta define o conceito: trocá-la por algo diferente é substancial.
  if (promptDice < 0.6) return 'substantial';
  if (answerDice >= 0.85 && promptDice >= 0.85) return 'typo';
  const old = key(before.answer),
    next = key(after.answer);
  if (promptDice >= 0.85 && old && next.includes(old)) return 'complement';
  if (answerDice >= 0.6) return 'presentation';
  return 'substantial';
}
