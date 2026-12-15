import type { ApiError, Command, CommandResult, LocalSession } from '@imperador/contracts';

export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...init });
  if (!response.ok) {
    let problem: ApiError = { code: 'request_failed', message: 'Não foi possível concluir o pedido.' };
    try {
      problem = await response.json();
    } catch {
      /* resposta não-JSON */
    }
    throw new RequestError(response.status, problem.code, problem.message);
  }
  return response.json() as Promise<T>;
}

export function messageOf(error: unknown): string {
  if (error instanceof RequestError) return error.message;
  return 'Não foi possível acessar a API local. Verifique se o servidor está ativo.';
}

export const getSession = () => request<LocalSession>('/api/session');

// Uma resposta perdida não transforma a tentativa seguinte em uma segunda operação.
// O cache fica apenas na memória desta sessão; jamais é exportado ou registrado em logs.
const commandAttempts = new Map<string, string>();
export async function postCommand(csrfToken: string, command: Command) {
  const key = JSON.stringify([csrfToken, command]);
  let operationId = commandAttempts.get(key);
  if (!operationId) {
    operationId = crypto.randomUUID();
    if (commandAttempts.size >= 100) commandAttempts.delete(commandAttempts.keys().next().value!);
    commandAttempts.set(key, operationId);
  }
  try {
    const result = await request<CommandResult>('/api/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ operationId, command }),
    });
    commandAttempts.delete(key);
    return result;
  } catch (error) {
    if (error instanceof RequestError && error.status < 500) commandAttempts.delete(key);
    throw error;
  }
}

export function postJson<T>(csrfToken: string, url: string, body?: unknown) {
  return request<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(body ?? {}),
  });
}

export function patchJson<T>(csrfToken: string, url: string, body?: unknown) {
  return request<T>(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(body ?? {}),
  });
}

/** Coleções podem vir como array puro ou envelopadas em { items }. */
export function itemsOf<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items))
    return (data as { items: T[] }).items;
  return [];
}

// ---------- formatação ----------
export function isoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function parseDate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}
export function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}
export function fmtDate(s: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short' }) {
  if (!s) return '—';
  return parseDate(s).toLocaleDateString('pt-BR', opts).replace('.', '');
}
export function fmtMonth(s: string | null | undefined) {
  if (!s) return '—';
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(s);
  if (!match) return 'Mês indisponível';
  const [, year, month] = match;
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(Number(year), Number(month) - 1, 1));
}
export function fmtMonthShort(s: string | null | undefined) {
  if (!s) return '';
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(s);
  if (!match) return '';
  const [, year, month] = match;
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
    .format(new Date(Number(year), Number(month) - 1, 1))
    .replace('.', '');
  return `${label}/${year}`;
}
export function fmtDateTime(s: string | null | undefined) {
  if (!s) return '—';
  return new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).replace('.', '');
}
export function fmtNumber(value: number, options: Intl.NumberFormatOptions = {}) {
  return new Intl.NumberFormat('pt-BR', options).format(value);
}
export function fmtCount(value: number, singular: string, plural: string) {
  return `${fmtNumber(value)} ${value === 1 ? singular : plural}`;
}
export function fmtCurrency(value: number, currency = 'BRL') {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
  }).format(value);
}
export function fmtMinutes(min: number | null | undefined) {
  if (min == null) return '—';
  const m = Math.round(min);
  if (m <= 0 && min > 0) return 'menos de 1 min';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${String(r).padStart(2, '0')}m` : `${h}h`;
}
export function fmtSeconds(sec: number) {
  if (sec > 0 && sec < 60) return 'menos de 1 min';
  return fmtMinutes(Math.round(sec / 60));
}
export function fmtClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return h ? `${h}:${mm}` : mm;
}
export function fmtMoney(cents: number, currency = 'BRL') {
  return fmtCurrency(cents / 100, currency);
}
export const scopeLabel = (s: string) => (s === 'pessoal' ? 'Pessoal' : 'Profissional');
