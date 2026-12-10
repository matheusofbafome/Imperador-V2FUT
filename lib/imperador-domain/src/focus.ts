// Item 4 — regras puras do Pomodoro / Lazer. Contrato: design/v1/Demais ambientes.md
import type {
  FocusPomodoro,
  FocusActivity,
  FocusCommand,
  FocusSegment,
  FocusSegmentKind,
  FocusTotals,
  Scope,
  TimedModality,
} from '@imperador/contracts';
import { DomainError } from './index';
import { civilDay } from './day-plan';

/** Client sends a heartbeat every minute; beyond this without signal the time is uncertain. */
export const FOCUS_HEARTBEAT_SECONDS = 60;
/** Rodada 3: 20 min de tolerância (leitura, pesquisa em outra aba). Medido só pelo relógio do servidor. */
export const FOCUS_GAP_SECONDS = 1200;
export const FOCUS_MAX_SEGMENTS = 300;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function invalid(message: string): never {
  throw new DomainError('VALIDATION_ERROR', message);
}
export interface StoredSegment {
  kind: FocusSegmentKind;
  startedAt: string;
  endedAt: string | null;
  note: string;
}
const ms = (iso: string) => Date.parse(iso);
const seconds = (from: string, to: string) => Math.max(0, Math.floor((ms(to) - ms(from)) / 1000));

export function focusSegmentsFor(activity: FocusActivity): FocusSegmentKind[] {
  return activity === 'leisure' ? ['leisure', 'interruption'] : ['focus', 'short_break', 'long_break', 'interruption'];
}
export const firstSegment = (activity: FocusActivity): FocusSegmentKind => (activity === 'leisure' ? 'leisure' : 'focus');
/** EST-15: modalidade do motor compartilhado para uma execução de Foco (estudo vem de Estudos). */
export const focusModality = (activity: FocusActivity): TimedModality => (activity === 'task' ? 'task' : activity === 'leisure' ? 'leisure' : 'free');

/** Uncovered seconds since the last signal, only once past the threshold. */
export function focusGapSeconds(lastSignalAt: string, now: string): number {
  const gap = seconds(lastSignalAt, now);
  return gap > FOCUS_GAP_SECONDS ? gap : 0;
}
/**
 * Materialized view of segments. An open segment counts until now while the signal is fresh;
 * with a gap it counts only until the last signal (the rest is unknown until confirmed).
 */
export function focusSegments(stored: readonly StoredSegment[], lastSignalAt: string, now: string): FocusSegment[] {
  const gap = focusGapSeconds(lastSignalAt, now) > 0;
  return stored.map((s) => {
    const end = s.endedAt ?? (gap ? lastSignalAt : now);
    return { kind: s.kind, startedAt: s.startedAt, endedAt: s.endedAt, seconds: seconds(s.startedAt, end), note: s.note };
  });
}
export const emptyTotals = (): FocusTotals => ({ focusSeconds: 0, breakSeconds: 0, interruptionSeconds: 0, leisureSeconds: 0, unmeasuredSeconds: 0 });
export function focusTotals(segments: readonly FocusSegment[], into: FocusTotals = emptyTotals()): FocusTotals {
  for (const s of segments) {
    if (s.kind === 'focus') into.focusSeconds += s.seconds;
    else if (s.kind === 'short_break' || s.kind === 'long_break') into.breakSeconds += s.seconds;
    else if (s.kind === 'interruption') into.interruptionSeconds += s.seconds;
    else if (s.kind === 'leisure') into.leisureSeconds += s.seconds;
    else into.unmeasuredSeconds += s.seconds;
  }
  return into;
}
/** Closes the open segment at `at` and opens `next` (if any) at the same instant. */
export function switchSegment(stored: readonly StoredSegment[], at: string, next: FocusSegmentKind | null, note = ''): StoredSegment[] {
  const out = stored.map((s) => (s.endedAt === null ? { ...s, endedAt: at } : s));
  if (next) out.push({ kind: next, startedAt: at, endedAt: null, note });
  if (out.length > FOCUS_MAX_SEGMENTS) throw new DomainError('INVALID_STATE', 'Execução longa demais. Finalize e comece outra.');
  return out;
}
/**
 * Confirms a signal gap: the open segment keeps `countedMinutes` (≤ gap) after the last signal;
 * the rest becomes "fora da medição"; the same kind resumes now.
 */
export function confirmGap(
  stored: readonly StoredSegment[],
  lastSignalAt: string,
  now: string,
  countedMinutes: number,
  note: string,
  classify: 'same' | 'break' = 'same',
): StoredSegment[] {
  const gap = focusGapSeconds(lastSignalAt, now);
  if (!gap) throw new DomainError('INVALID_STATE', 'Não há intervalo sem sinal para confirmar.');
  if (countedMinutes * 60 > gap) invalid(`Conte no máximo ${Math.floor(gap / 60)} min do intervalo sem sinal.`);
  const open = stored.find((s) => s.endedAt === null);
  if (!open) throw new DomainError('INVALID_STATE', 'A execução não tem segmento aberto.');
  const cut = new Date(ms(lastSignalAt) + countedMinutes * 60_000).toISOString();
  if (classify === 'break' && countedMinutes > 0) {
    // FOC-05: o trecho confirmado conta como pausa; o resto fica fora da medição; o segmento anterior volta agora.
    let brk = switchSegment(stored, lastSignalAt, 'short_break', note);
    brk = switchSegment(brk, cut, cut < now ? 'unmeasured' : null);
    return switchSegment(brk, now, open.kind);
  }
  let out = switchSegment(stored, cut, cut < now ? 'unmeasured' : null, countedMinutes ? note : '');
  out = switchSegment(out, now, open.kind);
  return out;
}

export const DEFAULT_POMODORO: FocusPomodoro = {
  longBreakMinutes: 15,
  cyclesBeforeLong: 4,
  targetCycles: null,
  autoTransition: false,
  sound: false,
  notify: false,
};
/** FOC-02: cycles completed = focus segments that ended (followed by another segment); next break follows the config. */
export function cycleInfo(stored: readonly StoredSegment[], config: FocusPomodoro | null): { cyclesCompleted: number; nextBreak: 'short_break' | 'long_break' } {
  const cyclesCompleted = stored.filter((s, i) => s.kind === 'focus' && s.endedAt !== null && stored[i + 1]?.kind !== 'focus' && ms(s.endedAt) > ms(s.startedAt)).length;
  const every = config?.cyclesBeforeLong ?? 4;
  return { cyclesCompleted, nextBreak: (cyclesCompleted + 1) % every === 0 ? 'long_break' : 'short_break' };
}
/** FOC-06: splits [start, end) at civil midnight of the timezone (DST-safe); each part belongs to exactly one day. */
export function splitByCivilDay(start: string, end: string, timezone: string): { date: string; seconds: number }[] {
  const out: { date: string; seconds: number }[] = [];
  let cur = ms(start);
  const stop = ms(end);
  const day = (t: number) => civilDay(new Date(t), timezone);
  for (let guard = 0; cur < stop && guard < 400; guard += 1) {
    const d = day(cur);
    if (day(stop - 1) === d) {
      out.push({ date: d, seconds: Math.floor((stop - cur) / 1000) });
      break;
    }
    // Binary search the first instant (1 s resolution) whose civil day differs.
    let lo = cur,
      hi = Math.min(stop, cur + 26 * 3_600_000);
    while (hi - lo > 1000) {
      const mid = Math.floor((lo + hi) / 2000) * 1000;
      if (day(mid) === d) lo = mid;
      else hi = mid;
    }
    out.push({ date: d, seconds: Math.floor((hi - cur) / 1000) });
    cur = hi;
  }
  return out;
}
/** FOC-05: reclassifies one closed or open segment; never changes its duration. */
export function reclassifySegment(stored: readonly StoredSegment[], index: number, to: FocusSegmentKind, note: string): StoredSegment[] {
  if (!Number.isInteger(index) || index < 0 || index >= stored.length) throw new DomainError('VALIDATION_ERROR', 'Trecho inexistente.');
  return stored.map((s, i) => (i === index ? { ...s, kind: to, note: note || s.note } : s));
}
/** FOC-02: restart the current cycle; the elapsed part stays as time or moves to "fora da medição". */
export function restartCycle(stored: readonly StoredSegment[], now: string, keepElapsed: boolean): StoredSegment[] {
  const open = stored.find((s) => s.endedAt === null);
  if (!open) throw new DomainError('INVALID_STATE', 'A execução não tem segmento aberto.');
  const closed = stored.map((s) => (s === open ? { ...s, kind: keepElapsed ? s.kind : ('unmeasured' as const), endedAt: now, note: keepElapsed ? s.note : 'ciclo reiniciado' } : s));
  return switchSegment(closed, now, open.kind, 'ciclo reiniciado');
}

// ---------- Parsing ----------
const focusTypes = new Set(['focus.start', 'focus.transition', 'focus.heartbeat', 'focus.confirmGap', 'focus.finish', 'focus.discard', 'focus.reclassify', 'focus.record']);
const flag = (value: unknown, label: string) => (typeof value === 'boolean' ? value : invalid(`${label}: use sim ou não.`));
function pomodoro(value: unknown): FocusPomodoro | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) invalid('Configuração do Pomodoro inválida.');
  const p = value as Record<string, unknown>;
  exact(p, ['longBreakMinutes', 'cyclesBeforeLong', 'targetCycles', 'autoTransition', 'sound', 'notify']);
  return {
    longBreakMinutes: int(p.longBreakMinutes, 'Pausa longa (min)', 1, 90),
    cyclesBeforeLong: int(p.cyclesBeforeLong, 'Ciclos até a pausa longa', 2, 12),
    targetCycles: p.targetCycles === null ? null : int(p.targetCycles, 'Meta de ciclos', 1, 24),
    autoTransition: flag(p.autoTransition, 'Transição automática'),
    sound: flag(p.sound, 'Som'),
    notify: flag(p.notify, 'Notificação'),
  };
}
export const isFocus = (command: { type: string }): command is FocusCommand => focusTypes.has(command.type);
function exact(raw: Record<string, unknown>, keys: string[], optional: string[] = []) {
  const extra = Object.keys(raw).find((k) => !keys.includes(k) && !optional.includes(k));
  if (extra) invalid(`Campo não permitido: ${extra}.`);
  const missing = keys.find((k) => !(k in raw));
  if (missing) invalid(`Campo obrigatório ausente: ${missing}.`);
}
const id = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !uuid.test(value)) invalid(`${label} inválido.`);
  return (value as string).toLowerCase();
};
const version = (value: unknown) => {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 2_147_483_646) invalid('Versão esperada inválida.');
  return value as number;
};
const int = (value: unknown, label: string, min: number, max: number) => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) invalid(`${label}: use um número inteiro de ${min} a ${max}.`);
  return value as number;
};
function str(value: unknown, label: string, max: number, min = 0): string {
  if (typeof value !== 'string') invalid(`${label} deve ser um texto.`);
  const v = (value as string).trim();
  if (/[\u0000-\u001f\u007f]/.test(v) || Array.from(v).length > max || Array.from(v).length < min)
    invalid(min ? `${label}: de ${min} a ${max} caracteres.` : `${label}: use até ${max} caracteres.`);
  return v;
}
const scopeOf = (value: unknown): Scope =>
  value === 'pessoal' || value === 'profissional' ? value : invalid('Escolha o âmbito pessoal ou profissional.');

export function parseFocusCommand(value: unknown): FocusCommand | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.type !== 'string' || !focusTypes.has(raw.type)) return null;
  const scope = scopeOf(raw.scope);
  switch (raw.type) {
    case 'focus.start': {
      exact(raw, ['type', 'scope', 'activity', 'taskId', 'label', 'focusMinutes', 'breakMinutes'], ['pomodoro', 'endStudy']);
      let endStudy: { sessionId: string; expectedVersion: number; note: string } | undefined;
      if (raw.endStudy !== undefined) {
        if (!raw.endStudy || typeof raw.endStudy !== 'object' || Array.isArray(raw.endStudy)) invalid('Informe a sessão de estudo a finalizar.');
        const s = raw.endStudy as Record<string, unknown>;
        exact(s, ['sessionId', 'expectedVersion', 'note']);
        endStudy = { sessionId: id(s.sessionId, 'Sessão de estudo'), expectedVersion: version(s.expectedVersion), note: str(s.note, 'Nota', 2000) };
      }
      const activity = raw.activity === 'task' || raw.activity === 'free' || raw.activity === 'leisure' ? raw.activity : invalid('Escolha tarefa, foco livre ou lazer.');
      const taskId = activity === 'task' ? id(raw.taskId, 'Tarefa') : raw.taskId === null ? null : invalid('Só foco em tarefa usa tarefa.');
      const label = str(raw.label, 'Descrição', 80, activity === 'task' ? 0 : 1);
      return { type: 'focus.start', scope, activity, taskId, label, focusMinutes: int(raw.focusMinutes, 'Foco (min)', 5, 120), breakMinutes: int(raw.breakMinutes, 'Pausa (min)', 1, 30), pomodoro: pomodoro(raw.pomodoro), ...(endStudy ? { endStudy } : {}) };
    }
    case 'focus.reclassify': {
      exact(raw, ['type', 'scope', 'executionId', 'expectedVersion', 'segmentIndex', 'to', 'note']);
      const to = ['focus', 'short_break', 'long_break', 'interruption', 'leisure', 'unmeasured'].includes(raw.to as string) ? (raw.to as FocusSegmentKind) : invalid('Escolha o novo tipo do trecho.');
      return { type: 'focus.reclassify', scope, executionId: id(raw.executionId, 'Execução'), expectedVersion: version(raw.expectedVersion), segmentIndex: int(raw.segmentIndex, 'Trecho', 0, FOCUS_MAX_SEGMENTS), to, note: str(raw.note, 'Nota', 200) } as FocusCommand;
    }
    case 'focus.record': {
      exact(raw, ['type', 'scope', 'activity', 'taskId', 'label', 'date', 'minutes', 'note']);
      const activity = raw.activity === 'task' || raw.activity === 'free' || raw.activity === 'leisure' ? raw.activity : invalid('Escolha tarefa, foco livre ou lazer.');
      const taskId = activity === 'task' ? id(raw.taskId, 'Tarefa') : raw.taskId === null ? null : invalid('Só foco em tarefa usa tarefa.');
      if (typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date) || Number.isNaN(Date.parse(`${raw.date}T12:00:00Z`))) invalid('Informe a data (AAAA-MM-DD).');
      return { type: 'focus.record', scope, activity, taskId, label: str(raw.label, 'Descrição', 80, activity === 'task' ? 0 : 1), date: raw.date as string, minutes: int(raw.minutes, 'Minutos', 1, 720), note: str(raw.note, 'Nota', 200) };
    }
    case 'focus.transition': {
      exact(raw, ['type', 'scope', 'executionId', 'expectedVersion', 'to', 'note'], ['restart']);
      let restart: { keepElapsed: boolean } | undefined;
      if (raw.restart !== undefined) {
        if (!raw.restart || typeof raw.restart !== 'object' || Array.isArray(raw.restart)) invalid('Reinício do ciclo inválido.');
        exact(raw.restart as Record<string, unknown>, ['keepElapsed']);
        restart = { keepElapsed: flag((raw.restart as Record<string, unknown>).keepElapsed, 'Manter o tempo decorrido') };
      }
      const to = ['focus', 'short_break', 'long_break', 'interruption', 'leisure'].includes(raw.to as string) ? (raw.to as Exclude<FocusSegmentKind, 'unmeasured'>) : invalid('Escolha foco, pausa, interrupção ou lazer.');
      return { type: 'focus.transition', scope, executionId: id(raw.executionId, 'Execução'), expectedVersion: version(raw.expectedVersion), to, note: str(raw.note, 'Nota', 200), ...(restart ? { restart } : {}) };
    }
    case 'focus.confirmGap': {
      exact(raw, ['type', 'scope', 'executionId', 'expectedVersion', 'countedMinutes', 'note'], ['classify']);
      const countedMinutes = int(raw.countedMinutes, 'Minutos contados', 0, 1440);
      // FOC-05: sem justificativa obrigatória; a nota é opcional.
      const note = str(raw.note, 'Nota', 200);
      const classify = raw.classify === undefined || raw.classify === 'same' ? 'same' : raw.classify === 'break' ? 'break' : invalid('Classifique como mesmo tipo ou pausa.');
      return { type: 'focus.confirmGap', scope, executionId: id(raw.executionId, 'Execução'), expectedVersion: version(raw.expectedVersion), countedMinutes, note, classify };
    }
    case 'focus.finish': {
      const withTask = 'completeTask' in raw,
        withProgress = 'recordProgress' in raw;
      if (withTask && withProgress) invalid('Escolha concluir a tarefa ou registrar avanço, não os dois.');
      exact(raw, ['type', 'scope', 'executionId', 'expectedVersion', ...(withTask ? ['completeTask'] : []), ...(withProgress ? ['recordProgress'] : [])]);
      const base = { type: 'focus.finish' as const, scope, executionId: id(raw.executionId, 'Execução'), expectedVersion: version(raw.expectedVersion) };
      if (!withTask && !withProgress) return base;
      const task = withTask ? raw.completeTask : raw.recordProgress;
      if (!task || typeof task !== 'object' || Array.isArray(task)) invalid('Informe a versão da tarefa e a nota.');
      const t = task as Record<string, unknown>;
      exact(t, ['expectedVersion', 'note']);
      const detail = { expectedVersion: version(t.expectedVersion), note: str(t.note, 'Nota', 2000) };
      return withTask ? { ...base, completeTask: detail } : { ...base, recordProgress: detail };
    }
    default:
      exact(raw, ['type', 'scope', 'executionId', 'expectedVersion']);
      return { type: raw.type as 'focus.heartbeat' | 'focus.discard', scope, executionId: id(raw.executionId, 'Execução'), expectedVersion: version(raw.expectedVersion) };
  }
}
