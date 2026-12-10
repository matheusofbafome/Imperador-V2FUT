import type { LibraryFileExtraction, LibraryFileMediaType } from '../../../packages/contracts/src/knowledge';

/**
 * G3 — verificação do tipo pelo conteúdo (assinatura), nunca só pela extensão, e extração de texto.
 * HTML, SVG, executáveis e binários desconhecidos são recusados. OCR não existe (sem dependência):
 * PDF digitalizado sem camada de texto fica com extração `empty`.
 */
export const LIBRARY_PAGE_MAX_CHARS = 40_000;
export const LIBRARY_TEXT_MAX_CHARS = 2_000_000;
export const LIBRARY_PDF_MAX_PAGES = 2_000;
const PDF_EXTRACTION_TIMEOUT_MS = 20_000;

const startsWith = (bytes: Uint8Array, signature: number[], at = 0) =>
  bytes.length >= at + signature.length && signature.every((value, index) => bytes[at + index] === value);
const ascii = (value: string) => Array.from(value, (c) => c.charCodeAt(0));

/** Retorna o tipo verificado ou `null` (recusado). `name` só desempata texto simples × Markdown. */
export function sniffLibraryFile(bytes: Uint8Array, name: string): LibraryFileMediaType | null {
  if (!bytes.length) return null;
  if (startsWith(bytes, ascii('%PDF-'))) return 'application/pdf';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  // Texto: UTF-8 válido, sem NUL nem controles binários, e sem cara de HTML/SVG/XML (não renderizamos marcação).
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  if (/[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/.test(decoded)) return null;
  const head = decoded.replace(/^﻿/, '').trimStart().slice(0, 512).toLowerCase();
  if (/^<(?:!doctype|html|svg|\?xml|script|head|body|iframe)\b/.test(head)) return null;
  return /\.(?:md|markdown)$/i.test(name) ? 'text/markdown' : 'text/plain';
}

export interface ExtractedText {
  pageCount: number | null;
  extraction: LibraryFileExtraction;
  pages: string[];
}

const clean = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();

/** Divide texto simples em "páginas" de até 40 mil caracteres, respeitando o teto total. */
export function extractPlainText(bytes: Uint8Array): ExtractedText {
  const all = Array.from(clean(new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '').replace(/\r\n?/g, '\n')));
  if (!all.length) return { pageCount: 0, extraction: 'empty', pages: [] };
  const truncated = all.length > LIBRARY_TEXT_MAX_CHARS;
  const kept = truncated ? all.slice(0, LIBRARY_TEXT_MAX_CHARS) : all;
  const pages: string[] = [];
  for (let at = 0; at < kept.length; at += LIBRARY_PAGE_MAX_CHARS)
    pages.push(kept.slice(at, at + LIBRARY_PAGE_MAX_CHARS).join(''));
  return { pageCount: pages.length, extraction: truncated ? 'truncated' : 'text', pages };
}

/** Extrai o texto de cada página com pdfjs-dist (sem eval, sem fontes do sistema, com tetos). */
export async function extractPdfText(bytes: Uint8Array): Promise<ExtractedText> {
  let task: { promise: Promise<unknown>; destroy(): Promise<void> } | undefined;
  const work = (async (): Promise<ExtractedText> => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    task = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      // pdfjs-dist 6.x não tem mais `isEvalSupported` (o caminho com eval saiu da biblioteca).
      enableXfa: false,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: false,
      verbosity: 0,
    }) as unknown as { promise: Promise<unknown>; destroy(): Promise<void> };
    const doc = (await task.promise) as {
      numPages: number;
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>; cleanup(): void }>;
    };
    const pageCount = doc.numPages;
    const pages: string[] = [];
    let total = 0,
      truncated = pageCount > LIBRARY_PDF_MAX_PAGES;
    for (let n = 1; n <= Math.min(pageCount, LIBRARY_PDF_MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      page.cleanup();
      let value = clean(content.items.map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : ' ')).join(''));
      let chars = Array.from(value);
      if (chars.length > LIBRARY_PAGE_MAX_CHARS) {
        chars = chars.slice(0, LIBRARY_PAGE_MAX_CHARS);
        truncated = true;
      }
      if (total + chars.length > LIBRARY_TEXT_MAX_CHARS) {
        chars = chars.slice(0, Math.max(0, LIBRARY_TEXT_MAX_CHARS - total));
        truncated = true;
      }
      value = chars.join('');
      total += chars.length;
      pages.push(value);
      if (total >= LIBRARY_TEXT_MAX_CHARS) break;
    }
    const hasText = pages.some((page) => page.trim().length > 0);
    return { pageCount, extraction: !hasText ? 'empty' : truncated ? 'truncated' : 'text', pages: hasText ? pages : [] };
  })();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), PDF_EXTRACTION_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return { pageCount: null, extraction: 'failed', pages: [] };
  } finally {
    if (timer) clearTimeout(timer);
    await task?.destroy().catch(() => undefined);
  }
}

export async function extractLibraryText(bytes: Uint8Array, mediaType: LibraryFileMediaType): Promise<ExtractedText> {
  if (mediaType === 'application/pdf') return extractPdfText(bytes);
  if (mediaType === 'text/plain' || mediaType === 'text/markdown') return extractPlainText(bytes);
  return { pageCount: null, extraction: 'not_applicable', pages: [] };
}
