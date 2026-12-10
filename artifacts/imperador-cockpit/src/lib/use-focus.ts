import { useEffect, useRef, useState } from 'react';
import type { FocusActive, FocusExecution, FocusSegmentKind } from '@imperador/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useV1, useV1Query } from './v1-context';
import { postCommand } from './v1-api';

export const segmentLabel: Record<FocusSegmentKind, string> = {
  focus: 'Foco',
  short_break: 'Pausa curta',
  long_break: 'Pausa longa',
  interruption: 'Interrupção',
  leisure: 'Lazer',
  unmeasured: 'Fora da medição',
};

function targetSeconds(ex: FocusExecution): number | null {
  switch (ex.current) {
    case 'focus':
      return ex.focusMinutes * 60;
    case 'short_break':
      return ex.breakMinutes * 60;
    case 'long_break':
      return (ex.pomodoro?.longBreakMinutes ?? ex.breakMinutes * 3) * 60;
    default:
      return null;
  }
}

export function useFocus() {
  const { scope, session } = useV1();
  const qc = useQueryClient();
  const q = useV1Query<FocusActive>(`/api/v1/focus/active?scope=${scope}`, { refetchInterval: 30000 });
  const [now, setNow] = useState(() => Date.now());
  const offset = useRef(0);
  const data = q.data;
  const ex = data && !data.otherScope ? data.execution : null;

  useEffect(() => {
    if (data?.serverNow) offset.current = new Date(data.serverNow).getTime() - Date.now();
  }, [data?.serverNow]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // sinal de vida enquanto a execução está aberta
  const hbKey = ex && ex.status === 'active' ? `${ex.id}:${ex.version}` : null;
  useEffect(() => {
    if (!hbKey || !ex) return;
    const id = ex.id;
    const version = ex.version;
    const sc = ex.scope;
    const t = window.setTimeout(() => {
      postCommand(session.csrfToken, { type: 'focus.heartbeat', scope: sc, executionId: id, expectedVersion: version })
        .catch(() => undefined)
        .finally(() => qc.invalidateQueries({ queryKey: ['v1', `/api/v1/focus/active?scope=${sc}`] }));
    }, 50000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hbKey]);

  let elapsed = 0;
  let remaining: number | null = null;
  if (ex?.currentStartedAt) {
    elapsed = Math.max(0, (now + offset.current - new Date(ex.currentStartedAt).getTime()) / 1000);
    const target = targetSeconds(ex);
    remaining = target == null ? null : target - elapsed;
  }
  const display = ex ? (remaining != null ? Math.max(0, remaining) : elapsed) : 25 * 60;
  const kind: 'idle' | 'focus' | 'break' | 'interruption' = !ex
    ? 'idle'
    : ex.current === 'focus' || ex.current === 'leisure'
      ? 'focus'
      : ex.current === 'interruption'
        ? 'interruption'
        : 'break';

  return { query: q, active: data, execution: ex, elapsed, remaining, display, kind, overdue: remaining != null && remaining < 0 };
}

