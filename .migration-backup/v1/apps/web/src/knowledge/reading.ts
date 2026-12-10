// F2 — ponto exato de leitura. Offsets em pontos de código (Array.from), iguais aos do servidor.
// Tudo acontece no navegador local; nenhum trecho é enviado a serviço externo.
export interface ReaderParagraph {
  text: string;
  offset: number;
  index: number;
}
export function readerParagraphs(body: string): ReaderParagraph[] {
  let cursor = 0,
    offset = 0;
  return [...body.matchAll(/[^\n]+(?:\n(?!\n)[^\n]+)*/g)].map((match, index) => {
    offset += Array.from(body.slice(cursor, match.index)).length;
    const paragraph = { text: match[0], offset, index };
    offset += Array.from(match[0]).length;
    cursor = match.index + match[0].length;
    return paragraph;
  });
}
/** Converte um offset absoluto em parágrafo + índice UTF-16 dentro do texto do parágrafo. */
export function locateReaderPoint(paragraphs: ReaderParagraph[], offset: number) {
  const paragraph =
    [...paragraphs].reverse().find((item) => item.offset <= offset) ?? paragraphs[0];
  if (!paragraph) return null;
  const chars = Array.from(paragraph.text),
    inside = Math.max(0, Math.min(chars.length, offset - paragraph.offset));
  return { index: paragraph.index, utf16: chars.slice(0, inside).join('').length };
}
function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  if (
    'caretPositionFromPoint' in document &&
    typeof document.caretPositionFromPoint === 'function'
  ) {
    const position = document.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  const legacy = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const range = legacy.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}
/**
 * Offset absoluto do primeiro caractere visível logo abaixo da barra fixa do leitor.
 * Sem suporte a caret, recua para o início do primeiro parágrafo visível.
 */
export function visibleReaderOffset(article: HTMLElement, toolbar: HTMLElement | null): number {
  const items = [...article.querySelectorAll<HTMLElement>('[data-reading-offset]')];
  const top =
    Math.max(article.getBoundingClientRect().top, toolbar?.getBoundingClientRect().bottom ?? 0) + 8;
  const paragraph = items.find((item) => item.getBoundingClientRect().bottom > top);
  if (!paragraph) return 0;
  const base = Number(paragraph.dataset.readingOffset ?? 0),
    box = paragraph.getBoundingClientRect();
  if (box.top >= top) return base;
  const caret = caretAt(box.left + 2, top);
  if (!caret || !paragraph.contains(caret.node)) return base;
  const range = document.createRange();
  range.setStart(paragraph, 0);
  range.setEnd(caret.node, caret.offset);
  return base + Array.from(range.toString()).length;
}
export const readingMethodLabel = {
  exact: 'Retomar leitura',
  excerpt: 'Retomar no trecho guardado',
  percent: 'Retomar na posição aproximada',
  none: '',
} as const;
