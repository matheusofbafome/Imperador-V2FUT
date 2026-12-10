// BIB-05: captura rápida de fonte por URL com proteção contra SSRF.
// Regras: só http/https público, sem credenciais, portas 80/443, cada redirecionamento revalidado,
// tempo e tamanho limitados, e o conteúdo recebido é tratado apenas como DADO (nunca como instrução).
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';

export class CaptureError extends Error {
  constructor(
    readonly code: 'URL_INVALID' | 'URL_BLOCKED' | 'FETCH_FAILED',
    message: string,
  ) {
    super(message);
  }
}
export interface SourceSuggestion {
  url: string;
  title: string;
  excerpt: string;
  provenance: string;
  /** false quando só o endereço foi usado (sem acesso à rede). */
  fetched: boolean;
}
export type Resolver = (host: string) => Promise<string[]>;
/** `address` é o IP já validado: a conexão deve usá-lo (sem nova resolução), fechando o DNS rebinding. */
export type Fetcher = (
  url: string,
  init: { redirect: 'manual'; signal: AbortSignal; headers: Record<string, string> },
  address?: string,
) => Promise<Response>;

/** Fetch que conecta ao IP fixado, mantendo Host e SNI do nome original (TLS continua validado). */
export const pinnedFetch: Fetcher = (url, init, address) =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = send(
      target,
      {
        method: 'GET',
        headers: init.headers,
        signal: init.signal,
        ...(address
          ? {
              lookup: ((_host: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) =>
                options?.all
                  ? callback(null, [{ address, family: isIP(address) }])
                  : callback(null, address, isIP(address))) as never,
            }
          : {}),
      } as never,
      (response) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(response.headers))
          if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        const status = response.statusCode ?? 502;
        const empty = status < 200 || status === 204 || status === 205 || status === 304 || (status >= 300 && status < 400);
        if (empty) response.resume();
        resolve(new Response(empty ? null : (Readable.toWeb(response) as never), { status, headers }));
      },
    );
    request.on('error', reject);
    request.end();
  });

const MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;

function ipv4Blocked(a: number, b: number): boolean {
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}
/** true quando o endereço (IPv4 ou IPv6) NÃO é público. */
export function isPrivateAddress(address: string): boolean {
  const value = address.toLowerCase().replace(/^\[|\]$/g, '');
  const family = isIP(value);
  if (family === 4) {
    const [a, b] = value.split('.').map(Number);
    return ipv4Blocked(a, b);
  }
  if (family === 6) {
    const mapped = /^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/.exec(value);
    if (mapped) return isPrivateAddress(mapped[1]);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(value);
    if (hex) {
      const high = parseInt(hex[1], 16);
      return ipv4Blocked(high >> 8, high & 255);
    }
    return (
      value === '::' || value === '::1' ||
      /^f[cd]/.test(value) || // ULA fc00::/7
      /^fe[89ab]/.test(value) || // link-local fe80::/10
      /^ff/.test(value) || // multicast
      value.startsWith('64:ff9b:') || value.startsWith('2001:db8')
    );
  }
  return true; // não é IP: tratado como bloqueado por quem chama
}

/** Validação sintática (sem rede). Devolve a URL normalizada, sem fragmento. */
export function parseCaptureUrl(input: string): URL {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text || text.length > 2000 || /[\u0000-\u001f\u007f\s]/.test(text))
    throw new CaptureError('URL_INVALID', 'Informe um endereço válido, sem espaços.');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new CaptureError('URL_INVALID', 'Endereço inválido.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new CaptureError('URL_BLOCKED', 'Somente endereços http ou https são aceitos.');
  if (url.username || url.password)
    throw new CaptureError('URL_BLOCKED', 'Endereços com usuário ou senha não são aceitos.');
  if (url.port && url.port !== '80' && url.port !== '443')
    throw new CaptureError('URL_BLOCKED', 'Porta não permitida.');
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
    host.endsWith('.internal') || host.endsWith('.lan') || host.endsWith('.home.arpa') ||
    (!host.includes('.') && !isIP(host.replace(/^\[|\]$/g, '')))
  )
    throw new CaptureError('URL_BLOCKED', 'Endereço de rede privada ou interna não é aceito.');
  // Formas numéricas (decimal, octal, hexadecimal) já são normalizadas pelo parser de URL para IPv4.
  if (isIP(host.replace(/^\[|\]$/g, '')) && isPrivateAddress(host))
    throw new CaptureError('URL_BLOCKED', 'Endereço de rede privada ou interna não é aceito.');
  url.hash = '';
  return url;
}

export const systemResolver: Resolver = async (host) =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((item) => item.address);

/** Devolve o IP validado a ser usado na conexão. */
async function assertPublicHost(url: URL, resolve: Resolver): Promise<string> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return host; // já verificado em parseCaptureUrl
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new CaptureError('FETCH_FAILED', 'Não foi possível resolver o endereço.');
  }
  if (!addresses.length || addresses.some(isPrivateAddress))
    throw new CaptureError('URL_BLOCKED', 'O endereço aponta para uma rede privada ou interna.');
  return addresses[0];
}

const clean = (value: string, max: number) =>
  value
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e] ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** Extrai título/descrição/site de um HTML. O resultado é só texto de apresentação. */
export function extractMetadata(html: string): { title: string; description: string; site: string } {
  const head = html.slice(0, MAX_BYTES);
  const meta = (key: string) => {
    for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
      const name = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
      if (name === key) return /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? '';
    }
    return '';
  };
  const title = meta('og:title') || /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] || '';
  return {
    title: clean(title, 180),
    description: clean(meta('og:description') || meta('description'), 400),
    site: clean(meta('og:site_name'), 120),
  };
}

/** Sugestão sem rede: usada quando a busca de metadados é desligada ou falha. */
export function suggestFromUrl(url: URL): SourceSuggestion {
  const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '').replace(/[-_]+/g, ' ');
  return {
    url: url.toString(),
    title: clean(last || url.hostname, 180) || url.hostname,
    excerpt: '',
    provenance: url.hostname,
    fetched: false,
  };
}

/** Busca metadados com SSRF mitigado. Falhas de rede degradam para a sugestão local. */
export async function captureSource(
  input: string,
  options: { resolve?: Resolver; fetcher?: Fetcher } = {},
): Promise<SourceSuggestion> {
  const resolve = options.resolve ?? systemResolver;
  const fetcher = options.fetcher ?? pinnedFetch;
  let url = parseCaptureUrl(input); // erros de URL propagam (o usuário precisa corrigir)
  const original = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const address = await assertPublicHost(url, resolve);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetcher(url.toString(), {
          redirect: 'manual',
          signal: controller.signal,
          headers: { Accept: 'text/html', 'User-Agent': 'ImperadorV1-LinkPreview' },
        }, address);
        if (response.status >= 300 && response.status < 400) {
          const next = response.headers.get('location');
          if (!next || hop === MAX_REDIRECTS) throw new CaptureError('FETCH_FAILED', 'Redirecionamentos demais.');
          url = parseCaptureUrl(new URL(next, url).toString()); // revalida cada salto
          continue;
        }
        if (!response.ok) throw new CaptureError('FETCH_FAILED', 'A página não respondeu.');
        if (!/^text\/html|^application\/xhtml/i.test(response.headers.get('content-type') ?? ''))
          return { ...suggestFromUrl(original), fetched: false };
        const reader = response.body?.getReader();
        let html = '';
        let size = 0;
        const decoder = new TextDecoder();
        while (reader) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          html += decoder.decode(value, { stream: true });
          if (size >= MAX_BYTES) {
            await reader.cancel();
            break;
          }
        }
        const found = extractMetadata(html);
        const base = suggestFromUrl(original);
        return {
          url: original.toString(),
          title: found.title || base.title,
          excerpt: found.description,
          provenance: found.site || base.provenance,
          fetched: true,
        };
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (error) {
    if (error instanceof CaptureError && error.code === 'URL_BLOCKED') throw error;
    return suggestFromUrl(original);
  }
  return suggestFromUrl(original);
}
