// EST-24: exportação e importação de flashcards em formatos simples e verificáveis.
// JSON próprio (versionado) e TSV no estilo "frente<TAB>verso<TAB>etiquetas" (compatível com a
// importação de texto do Anki). Nada aqui inventa histórico de revisão: cartões importados nascem novos.
import type { StudyCardType, StudyReview } from '../../imperador-contracts/src/studies';
import { DomainError } from './index';

export interface FlashcardDraft {
  title: string;
  prompt: string;
  answer: string;
  cardType: StudyCardType;
  tags: string[];
}
export const FLASHCARD_FORMAT = 'imperador.flashcards';
const fail = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
const cardTypes: StudyCardType[] = ['qa', 'definition', 'cloze', 'concept'];
const clip = (value: string, max: number) => Array.from(value).slice(0, max).join('');

export function exportFlashcardsJson(
  reviews: StudyReview[],
  subjectName: (id: string) => string,
  now = new Date(),
): string {
  return JSON.stringify(
    {
      format: FLASHCARD_FORMAT,
      version: 1,
      exportedAt: now.toISOString(),
      cards: reviews
        .filter((review) => review.mode === 'fsrs' || review.prompt)
        .map((review) => ({
          source: { app: 'imperador', id: review.id },
          subject: review.subjectId ? subjectName(review.subjectId) : '',
          title: review.title,
          cardType: review.cardType ?? 'qa',
          prompt: review.prompt,
          answer: review.answer,
          tags: review.tags ?? [],
          origin: review.origin ?? 'manual',
          // Informativo: a importação NÃO recria esta memória.
          memory: { repetitions: review.repetitions, dueAt: review.dueAt },
        })),
    },
    null,
    2,
  );
}
const tsvCell = (value: string) => value.replace(/[\t\r\n]+/g, ' ').trim();
export function exportFlashcardsTsv(reviews: StudyReview[]): string {
  return reviews
    .filter((review) => review.prompt)
    .map((review) => [tsvCell(review.prompt), tsvCell(review.answer), (review.tags ?? []).map(tsvCell).join(' ')].join('\t'))
    .join('\n');
}
function draft(prompt: unknown, answer: unknown, tags: unknown, cardType: unknown, title: unknown): FlashcardDraft {
  const p = typeof prompt === 'string' ? prompt.trim() : '';
  if (!p) return fail('Todo cartão precisa de pergunta (frente).');
  const type = cardType === undefined || cardType === '' ? 'qa' : String(cardType);
  if (!cardTypes.includes(type as StudyCardType)) return fail(`Tipo de cartão desconhecido: ${type}.`);
  if (type === 'cloze' && !/\{\{(?:c\d+::)?[^{}]+\}\}/.test(p)) return fail('Cartão de lacunas sem {{c1::texto}}.');
  const list = Array.isArray(tags)
    ? tags.map(String)
    : typeof tags === 'string'
      ? tags.split(/[\s,;]+/)
      : [];
  return {
    title: clip(typeof title === 'string' && title.trim() ? title.trim() : p, 200),
    prompt: clip(p, 4000),
    answer: clip(typeof answer === 'string' ? answer.trim() : '', 8000),
    cardType: type as StudyCardType,
    tags: [...new Set(list.map((tag) => clip(tag.trim(), 40)).filter(Boolean))].slice(0, 20),
  };
}
/** Lê JSON do Imperador ou TSV (frente, verso, etiquetas). Até 1.000 cartões por importação. */
export function parseFlashcards(input: string): FlashcardDraft[] {
  if (input.length > 2_000_000) fail('Arquivo grande demais.');
  const text = input.trim();
  if (!text) return fail('Cole ou envie o conteúdo dos cartões.');
  let cards: FlashcardDraft[];
  if (text.startsWith('{')) {
    let json: { format?: unknown; version?: unknown; cards?: unknown };
    try {
      json = JSON.parse(text);
    } catch {
      return fail('JSON inválido.');
    }
    if (json.format !== FLASHCARD_FORMAT || json.version !== 1 || !Array.isArray(json.cards))
      return fail('Formato não reconhecido. Use o JSON exportado pelo Imperador ou TSV.');
    cards = json.cards.map((card: Record<string, unknown>) =>
      draft(card?.prompt, card?.answer, card?.tags, card?.cardType, card?.title),
    );
  } else {
    cards = text
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.startsWith('#'))
      .map((line) => {
        const [front, back, tags] = line.split('\t');
        return draft(front, back, tags, undefined, undefined);
      });
  }
  if (!cards.length) fail('Nenhum cartão encontrado.');
  if (cards.length > 1000) fail('Importe até 1.000 cartões por vez.');
  return cards;
}
