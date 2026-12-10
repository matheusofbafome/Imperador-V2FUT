// G2 — preferências do proprietário disponíveis para qualquer módulo (sem React obrigatório).
// currentTimeZone() devolve o fuso salvo ou Europe/Madrid enquanto nada foi carregado/salvo: quem usa o
// fixo hoje continua igual até o proprietário escolher outro fuso.
import { useEffect, useSyncExternalStore } from 'react';
import type { OwnerSettings, Scope } from '@imperador/contracts';
import { request } from '../api';

const FALLBACK_TIME_ZONE = 'Europe/Madrid';
let current: OwnerSettings | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function currentTimeZone(): string {
  return current?.timeZone ?? FALLBACK_TIME_ZONE;
}
/** ARQ-05: data civil de hoje no fuso salvo do proprietário (Madrid só como padrão documentado). */
export function civilToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: currentTimeZone() }).format(now);
}
/** Mês civil atual (AAAA-MM) no fuso salvo do proprietário. */
export function civilMonth(now: Date = new Date()): string {
  return civilToday(now).slice(0, 7);
}
export function currentOwnerSettings(): OwnerSettings | null {
  return current;
}
export async function loadOwnerSettings(scope: Scope): Promise<OwnerSettings> {
  const next = await request<OwnerSettings>(`/api/v1/settings?scope=${scope}`);
  current = next;
  emit();
  return next;
}
export function useOwnerSettings(): OwnerSettings | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
/** Carrega as preferências quando a sessão/âmbito mudam e após cada salvamento (revisão). */
export function useOwnerSettingsSync(scope: Scope, ready: boolean, revision: number | undefined) {
  useEffect(() => {
    if (!ready) return;
    void loadOwnerSettings(scope).catch(() => undefined);
  }, [scope, ready, revision]);
}
/** Formata data e hora no fuso escolhido (apresentação; datas civis não devem passar por aqui). */
export function formatDateTime(value: string | Date, options: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' }) {
  return new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: currentTimeZone() }).format(new Date(value));
}
