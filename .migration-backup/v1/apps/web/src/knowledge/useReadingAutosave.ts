// BIB-02 — guarda a posição de leitura sozinho, com controle de frequência e recuperação após falhas.
// Regras: no máximo uma gravação a cada 8 s; só quando o ponto mudou; falha de rede mantém o ponto em
// localStorage (por fonte e hash do conteúdo) e tenta de novo ao voltar à fonte ou à aba.
import { useEffect, useRef } from 'react';
import type { KnowledgeEntry } from '@imperador/contracts';
import { request } from '../api';
import { useApp } from '../state';
import { visibleReaderOffset } from './reading';

const MIN_INTERVAL_MS = 8000;
const key = (id: string) => `imperador:v1:reading:${id}`;

export function useReadingAutosave(
  entry: KnowledgeEntry | undefined,
  scope: string,
  content: React.RefObject<HTMLElement | null>,
  toolbar: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onSaved: () => void,
) {
  const { session } = useApp();
  const state = useRef({ version: 0, offset: -1, lastAt: 0, saving: false });
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const id = entry?.reference.id;
  const hash = entry?.contentHash;
  useEffect(() => {
    if (entry) state.current = { ...state.current, version: entry.reading.version, offset: -1 };
  }, [entry?.reading.version, id]);
  useEffect(() => {
    if (!id || !hash || !session || !enabled) return;
    let timer: number | undefined;
    const flush = async (offset: number) => {
      const current = state.current;
      if (current.saving) return;
      current.saving = true;
      try {
        const result = await request<{ after?: { reading?: { version?: number } } }>(
          `/api/v1/knowledge/${id}/reading?scope=${scope}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': session.csrfToken,
              'Idempotency-Key': crypto.randomUUID(),
            },
            body: JSON.stringify({ expectedReadingVersion: current.version, contentHash: hash, offset }),
          },
        );
        current.version = result.after?.reading?.version ?? current.version + 1;
        current.offset = offset;
        current.lastAt = Date.now();
        localStorage.removeItem(key(id));
        saved.current();
      } catch {
        // Recuperação: guarda o ponto localmente e tenta de novo depois.
        localStorage.setItem(key(id), JSON.stringify({ hash, offset, at: Date.now() }));
      } finally {
        current.saving = false;
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      const wait = Math.max(1500, MIN_INTERVAL_MS - (Date.now() - state.current.lastAt));
      timer = window.setTimeout(() => {
        if (!content.current || document.visibilityState === 'hidden') return;
        const offset = visibleReaderOffset(content.current, toolbar.current);
        if (offset !== state.current.offset && offset > 0) void flush(offset);
      }, wait);
    };
    // Recuperação de uma gravação que falhou antes (mesmo conteúdo).
    try {
      const stored = JSON.parse(localStorage.getItem(key(id)) ?? 'null') as { hash: string; offset: number } | null;
      if (stored && stored.hash === hash) void flush(stored.offset);
      else localStorage.removeItem(key(id));
    } catch {
      localStorage.removeItem(key(id));
    }
    window.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [id, hash, session, scope, enabled, content, toolbar]);
}
