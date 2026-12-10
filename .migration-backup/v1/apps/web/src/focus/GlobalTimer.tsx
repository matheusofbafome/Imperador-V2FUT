// FOC-01 — cronômetro global: vive na barra superior, independe da rota e é o dono do sinal (pulso) da execução.
// O tempo é do servidor; aqui só se exibe, se envia o pulso e se avisa o fim do ciclo. Navegadores podem atrasar
// timers de abas ocultas ou em segundo plano: a lacuna é tratada no servidor (confirmação), nunca prometida.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { Command, FocusActive, FocusExecution } from '@imperador/contracts';
import { Button } from '@imperador/interface-engine/controls';
import { request } from '../api';
import { useApp } from '../state';

// Cópia mínima dos rótulos: importar Focus.tsx aqui anularia o carregamento sob demanda da rota.
const segmentLabels: Record<string, string> = {
  focus: 'Foco',
  short_break: 'Pausa curta',
  long_break: 'Pausa longa',
  interruption: 'Interrupção',
  leisure: 'Lazer',
  unmeasured: 'Fora da medição',
};

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};
function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    /* sem áudio disponível: o aviso visual basta */
  }
}

export function GlobalFocusTimer() {
  const { scope, save, state, blocked } = useApp();
  const { pathname } = useLocation();
  const [active, setActive] = useState<FocusActive | null>(null);
  const [tick, setTick] = useState(Date.now());
  const offset = useRef(0);
  const fired = useRef('');
  const working = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const next = await request<FocusActive>(`/api/v1/focus/active?scope=${scope}`);
      offset.current = Date.parse(next.serverNow) - Date.now();
      setActive(next);
      return next;
    } catch {
      return null;
    }
  }, [scope]);

  // Pulso: a cada minuto (e ao voltar para a aba) renova o sinal e relê a execução.
  useEffect(() => {
    if (!state) return;
    let stopped = false;
    const pulse = async () => {
      if (stopped || working.current) return;
      const next = await refresh();
      const e = next?.execution;
      if (!e || e.gapSeconds > 0) return;
      working.current = true;
      try {
        await save({ type: 'focus.heartbeat', scope, executionId: e.id, expectedVersion: e.version } as Command, undefined, { quiet: true });
      } catch {
        /* a próxima leitura mostra o estado real */
      } finally {
        working.current = false;
      }
    };
    void pulse();
    const timer = window.setInterval(() => void pulse(), 60_000);
    const onVisible = () => document.visibilityState === 'visible' && void pulse();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [state === null, scope]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const e: FocusExecution | null = active?.execution ?? null;
  const now = tick + offset.current;
  const elapsed = e && !e.gapSeconds && e.currentStartedAt ? (now - Date.parse(e.currentStartedAt)) / 1000 : 0;
  const config = e?.pomodoro ?? null;
  const target =
    !e || !e.current
      ? null
      : e.current === 'focus'
        ? e.focusMinutes * 60
        : e.current === 'short_break'
          ? e.breakMinutes * 60
          : e.current === 'long_break'
            ? (config?.longBreakMinutes ?? e.breakMinutes * 3) * 60
            : null;

  // FOC-02: fim do ciclo → som/notificação opcionais e transição automática configurável (uma vez por segmento).
  useEffect(() => {
    if (!e || !config || target === null || e.gapSeconds > 0 || elapsed < target) return;
    const key = `${e.id}:${e.currentStartedAt}`;
    if (fired.current === key) return;
    fired.current = key;
    const nextKind = e.current === 'focus' ? e.nextBreak : 'focus';
    const reachedGoal = e.current === 'focus' && config.targetCycles !== null && e.cyclesCompleted + 1 >= config.targetCycles;
    const text = e.current === 'focus' ? (reachedGoal ? 'Meta de ciclos concluída.' : 'Fim do foco: hora da pausa.') : 'Fim da pausa: volte ao foco.';
    if (config.sound) beep();
    if (config.notify && typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Imperador', { body: text });
    if (config.autoTransition && !reachedGoal && !working.current) {
      working.current = true;
      void save({ type: 'focus.transition', scope, executionId: e.id, expectedVersion: e.version, to: nextKind, note: '' } as Command, undefined, { quiet: true })
        .catch(() => undefined)
        .finally(() => {
          working.current = false;
          void refresh();
        });
    }
  }, [e?.id, e?.currentStartedAt, elapsed >= (target ?? Infinity), config]);

  if (!state || (!e && !active?.otherScope) || pathname.startsWith('/foco/agora')) return null;
  if (!e)
    return (
      <Button asChild size="compact" variant="text">
        <Link to="/foco/agora">Execução em outro âmbito</Link>
      </Button>
    );
  const over = target !== null && elapsed > target;
  return (
    <div className="focus-global" role="status" aria-label="Cronômetro de foco">
      <Link to="/foco/agora" title={e.label}>
        <span className="focus-segment" data-kind={e.current}>{segmentLabels[e.current ?? 'focus']}</span>{' '}
        <span className="mono">{e.gapSeconds > 0 ? 'confirmar intervalo' : clock(elapsed)}</span>
        {over ? ' · além da meta' : ''}
      </Link>
      {e.gapSeconds === 0 && e.current === 'focus' && (
        <Button
          size="compact"
          disabled={blocked({ type: 'focus.transition', scope, executionId: e.id })}
          onClick={() => void save({ type: 'focus.transition', scope, executionId: e.id, expectedVersion: e.version, to: e.nextBreak, note: '' } as Command).then(refresh, () => undefined)}
        >
          Pausar
        </Button>
      )}
    </div>
  );
}
