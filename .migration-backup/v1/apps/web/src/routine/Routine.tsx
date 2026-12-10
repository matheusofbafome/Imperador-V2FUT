// Item 4 — Rotina (âmbito pessoal): Hoje, Regras e Revisão. Uma verdade: /api/v1/routines.
// Sem streak, pontuação ou percentual: só contagens por dia original.
import { useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Command, Routine, RoutineConflicts, RoutineDay, RoutineOccurrence, RoutineReview, RoutineInput } from '@imperador/contracts';
import { Button, CheckboxField, DialogModal, Disclosure, SelectField, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, EnvironmentNav, useEnvironmentRead } from '../environment-ui';
import { PageTitle } from '../ui';
import { messageOf } from '../api';
import { useApp } from '../state';
import './routine.css';

const nav = [
  { label: 'Hoje', path: '/rotina/hoje' },
  { label: 'Regras', path: '/rotina/regras', matches: ['/rotina/regras/'] },
  { label: 'Revisão', path: '/rotina/revisao' },
];
const weekdayNames = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const stateLabels: Record<RoutineOccurrence['state'], string> = {
  planned: 'Prevista',
  partial: 'Parcial',
  done: 'Feita',
  postponed: 'Adiada',
  skipped: 'Pulada',
};
const civilLabel = (value: string) => value.split('-').reverse().join('/');
const civilInput = (value: string) => {
  const clean = value.trim();
  return /^\d{2}\/\d{2}\/\d{4}$/.test(clean) ? clean.split('/').reverse().join('-') : clean;
};
import { civilToday } from '../settings/preferences';
const shiftDay = (day: string, amount: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
};
const dayTitle = (day: string) => {
  const label = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
  return label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1);
};
export function recurrenceText(routine: Pick<Routine, 'recurrence'>) {
  const r = routine.recurrence;
  const base = r.perWeek
    ? `${r.perWeek.count}x por semana, nos dias que você escolher`
    : r.everyDays
      ? `A cada ${r.everyDays.interval} dias`
      : r.weekly
        ? `${r.weekly.interval === 1 ? 'Toda semana' : `A cada ${r.weekly.interval} semanas`}: ${r.weekly.weekdays.map((d) => weekdayNames[d - 1]).join(', ')}`
        : `${r.monthly!.interval === 1 ? 'Todo mês' : `A cada ${r.monthly!.interval} meses`}, ${r.monthly!.monthDay === -1 ? 'último dia' : `dia ${r.monthly!.monthDay}`}`;
  const pauses = r.pausedRanges?.length ?? 0;
  return `${base}${r.untilDate ? ` · até ${civilLabel(r.untilDate)}` : ''}${r.excludedDates.length ? ` · ${r.excludedDates.length} data(s) excluída(s)` : ''}${pauses ? ` · ${pauses} pausa(s)` : ''}`;
}
/** ARQ-01: trava só a regra tocada (ou a criação de regra), não a tela inteira. */
function useRoutineSave(routineId?: string) {
  const { save, blocked } = useApp();
  const locked = (id: string) => blocked({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: id });
  const busy = routineId ? locked(routineId) : blocked({ type: 'routine.create', scope: 'pessoal' });
  const [error, setError] = useState('');
  async function run(command: Command) {
    setError('');
    try {
      return await save(command);
    } catch (cause) {
      setError(messageOf(cause));
      return null;
    }
  }
  return { run, busy, locked, error, setError };
}

export function RoutineRoutes() {
  const { pathname } = useLocation();
  const { scope } = useApp();
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Rotina · Pessoal"
        title="Rotina"
        description="Hábitos e sequências que se repetem. A regra fica separada de cada dia; o que está previsto entra na capacidade da Central."
      />
      {scope !== 'pessoal' ? (
        <Surface label="Rotina no âmbito profissional">
          <EmptyState title="A Rotina pertence ao âmbito pessoal" description="Troque para Pessoal para ver e registrar suas rotinas." />
        </Surface>
      ) : (
        <>
          <EnvironmentNav label="Módulos da Rotina" items={nav} path={pathname} />
          <Routes>
            <Route index element={<Navigate to="hoje" replace />} />
            <Route path="hoje" element={<Today />} />
            <Route path="regras" element={<Rules />} />
            <Route path="regras/nova" element={<RuleEditor />} />
            <Route path="regras/:id" element={<RuleDetail />} />
            <Route path="revisao" element={<Review />} />
            <Route path="*" element={<Navigate to="hoje" replace />} />
          </Routes>
        </>
      )}
    </>
  );
}

// ---------- Hoje ----------
function Today() {
  const [params, setParams] = useSearchParams();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.get('data') ?? '') ? params.get('data')! : civilToday();
  const read = useEnvironmentRead<RoutineDay>(`/api/v1/routines/day?scope=pessoal&date=${date}`);
  const conflicts = useEnvironmentRead<RoutineConflicts>(`/api/v1/routines/conflicts?scope=pessoal&from=${date}&to=${date}`);
  const clashes = conflicts.data?.items ?? [];
  const go = (day: string) => setParams({ data: day }, { replace: true });
  const { run, locked, error, setError } = useRoutineSave();
  const [recording, setRecording] = useState<RoutineOccurrence | null>(null);
  const [postponing, setPostponing] = useState<RoutineOccurrence | null>(null);
  const data = read.data;
  const flexibleIds = new Set((data?.flexible ?? []).map((line) => line.routineId));
  const act = (o: RoutineOccurrence, command: Record<string, unknown>) =>
    run({ scope: 'pessoal', routineId: o.routineId, originalDate: o.originalDate, expectedVersion: o.version, ...command } as Command);
  return (
    <Surface label="Rotina do dia">
      <SectionHeader
        eyebrow={`${data?.date === data?.today ? 'Hoje' : 'Dia'}${data?.rest ? ' · Dia de descanso' : ''}`}
        title={dayTitle(date)}
        description={
          data
            ? data.rest
              ? 'Dia de descanso: nada é projetado. Ocorrências adiadas para cá exigem uma exceção registrada.'
              : `${data.plannedMinutes} min ainda previstos entram na capacidade da Central.`
            : undefined
        }
        actions={
          <div className="actions routine-day-nav">
            <Button size="compact" aria-label="Dia anterior" onClick={() => go(shiftDay(date, -1))}>
              <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
            </Button>
            <Button size="compact" variant="secondary" onClick={() => go(civilToday())}>
              Hoje
            </Button>
            <Button size="compact" aria-label="Próximo dia" onClick={() => go(shiftDay(date, 1))}>
              <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
            </Button>
            <Button asChild variant="primary" size="compact">
              <Link to="/rotina/regras/nova">Nova rotina</Link>
            </Button>
          </div>
        }
      />
      {data && data.items.length > 0 && (
        <p className="routine-counts" aria-label="Contagem do dia">
          {(['planned', 'partial', 'done', 'postponed', 'skipped'] as const).map((state) => (
            <span key={state} className="status-badge">
              {stateLabels[state]} <span className="mono">{data.items.filter((o) => o.state === state).length}</span>
            </span>
          ))}
        </p>
      )}
      {data && data.flexible.length > 0 && (
        <ul className="routine-list" aria-label="Metas por semana">
          {data.flexible.map((line) => (
            <li key={line.routineId} data-state={line.done >= line.target ? 'done' : 'planned'}>
              <div className="routine-item-main">
                <span className="routine-time">{line.done}/{line.target}</span>
                <div>
                  <Link to={`/rotina/regras/${line.routineId}`}>{line.title}</Link>
                  <p className="field-help">
                    Meta da semana ({civilLabel(line.weekStart)} a {civilLabel(line.weekEnd)}), nos dias que você escolher
                    {line.doneDates.length ? ` · feita em ${line.doneDates.map(civilLabel).join(', ')}` : ''}
                  </p>
                </div>
              </div>
              <div className="actions">
                {date <= data.today && !line.doneDates.includes(date) && (
                  <Button
                    size="compact"
                    variant="primary"
                    disabled={locked(line.routineId)}
                    onClick={() =>
                      void run({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: line.routineId, originalDate: date, expectedVersion: 0, state: 'done', completedSteps: [], quantity: null, note: '' } as Command)
                    }
                  >
                    Feita {date === data.today ? 'hoje' : 'neste dia'}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <EnvironmentBoundary data={data} error={read.error} refresh={read.refresh}>
        {data && data.items.length === 0 && data.flexible.length === 0 ? (
          data.rest ? (
            <EmptyState
              title="Dia de descanso"
              description="Nada é projetado em dias de descanso — isso não é uma falha. Para fazer algo hoje, registre uma exceção."
            />
          ) : (
            <EmptyState
              title="Nada previsto neste dia"
              description="As ocorrências aparecem conforme a repetição de cada regra (ex.: toda semana seg, qua e sex às 07:00)."
            />
          )
        ) : (
          <ul className="routine-list">
            {data?.items.map((o) => {
              const movedAway = o.originalDate === date && o.date !== date;
              const open = o.state === 'planned' || o.state === 'postponed' || o.state === 'partial';
              const canRecord = !movedAway && o.date <= data.today && open;
              // ROT-05: execução antecipada (dia previsto no futuro) guarda o dia real; nunca vira fato futuro.
              const canEarly = !movedAway && o.date > data.today && (o.state === 'planned' || o.state === 'postponed');
              const label = o.state === 'planned' && o.date < data.today ? 'Sem registro' : stateLabels[o.state];
              return (
                <li key={`${o.routineId}:${o.originalDate}`} data-state={o.state} data-projected={!o.materialized}>
                  <div className="routine-item-main">
                    <span className="routine-time">{o.time ?? '—'}</span>
                    <div>
                      <Link to={`/rotina/regras/${o.routineId}`}>{o.title}</Link>
                      <p className="field-help">
                        {label} · {o.minutes > 0 && o.reserve !== false ? `${o.minutes} min` : 'sem reserva de agenda'}
                        {o.state === 'partial' && o.kind === 'sequence' ? ` · ${o.completedSteps.length}/${o.steps.length} passos` : ''}
                        {o.doneOn && o.doneOn !== o.originalDate ? ` · feita em ${civilLabel(o.doneOn)}` : ''}
                        {o.kind === 'sequence' ? ` · ${o.steps.length} passos` : ''}
                        {movedAway ? ` · adiada para ${civilLabel(o.date)}` : ''}
                        {o.date !== o.originalDate && !movedAway ? ` · dia original ${civilLabel(o.originalDate)}` : ''}
                        {o.state === 'done' && o.quantity !== null ? ` · ${o.quantity} ${o.quantityUnit ?? ''}` : ''}
                        {o.date === date && clashes.some((c) => c.routineId === o.routineId && c.originalDate === o.originalDate) ? ' · conflito de horário com tarefa' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="actions">
                    {canEarly && (
                      <Button size="compact" disabled={locked(o.routineId)} onClick={() => (o.kind === 'sequence' || o.quantityUnit ? setRecording(o) : void act(o, { type: 'routineOccurrence.record', state: 'done', completedSteps: [], quantity: null, note: '' }))}>
                        Feita antes
                      </Button>
                    )}
                    {canRecord && (
                      <>
                        <Button size="compact" variant="primary" disabled={locked(o.routineId)} onClick={() => (o.kind === 'sequence' || o.quantityUnit ? setRecording(o) : void act(o, { type: 'routineOccurrence.record', state: 'done', completedSteps: [], quantity: null, note: '' }))}>
                          {o.state === 'partial' ? 'Concluir' : 'Feito'}
                        </Button>
                        <Button size="compact" disabled={locked(o.routineId)} onClick={() => void act(o, { type: 'routineOccurrence.record', state: 'skipped', completedSteps: [], quantity: null, note: '' })}>
                          Pular
                        </Button>
                      </>
                    )}
                    {!movedAway && (o.state === 'planned' || o.state === 'postponed') && !flexibleIds.has(o.routineId) && (
                      <Button size="compact" disabled={locked(o.routineId)} onClick={() => setPostponing(o)}>
                        Adiar
                      </Button>
                    )}
                    {o.materialized && (
                      <Button size="compact" variant="text" disabled={locked(o.routineId)} onClick={() => void act(o, { type: 'routineOccurrence.reset' })}>
                        Desfazer
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </EnvironmentBoundary>
      {clashes.length > 0 && <RoutineConflictList items={clashes} />}
      {error && <p role="alert">{error}</p>}
      {recording && <RecordDialog occurrence={recording} onClose={() => { setRecording(null); setError(''); }} />}
      {postponing && <PostponeDialog occurrence={postponing} onClose={() => { setPostponing(null); setError(''); }} />}
    </Surface>
  );
}
/** Conflitos do dia: tarefas pessoais com horário planejado dentro de um bloco de rotina previsto. */
function RoutineConflictList({ items }: { items: RoutineConflicts['items'] }) {
  return (
    <section className="routine-conflicts" aria-label="Conflitos de horário com tarefas">
      <SectionHeader
        title={`Conflitos de horário · ${items.length}`}
        description="Tarefas com horário planejado que coincidem com blocos de rotina. Ajuste o planejamento da tarefa ou adie a ocorrência."
      />
      <ul className="routine-list">
        {items.map((c) => (
          <li key={`${c.taskId}:${c.routineId}:${c.originalDate}`} data-state="conflict">
            <div className="routine-item-main">
              <span className="routine-time">{c.taskTime}</span>
              <div>
                <Link to={`/tarefas/${c.taskId}`}>{c.taskTitle}</Link>
                <p className="field-help">
                  {c.taskMinutes ? `${c.taskMinutes} min` : 'sem estimativa'} · coincide com {c.routineTitle} ({c.routineTime}, {c.routineMinutes} min)
                  {c.overlapMinutes ? ` · ${c.overlapMinutes} min sobrepostos` : ' · começa durante o bloco'}
                </p>
              </div>
            </div>
            <div className="actions">
              <Button asChild size="compact" variant="text">
                <Link to={`/tarefas/${c.taskId}`}>Replanejar tarefa</Link>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
function RecordDialog({ occurrence: o, onClose }: { occurrence: RoutineOccurrence; onClose(): void }) {
  const { run, busy, error } = useRoutineSave(o.routineId);
  const [steps, setSteps] = useState<number[]>([]);
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    // Retomar: parte do que já foi marcado.
    if (o.state === 'partial') {
      setSteps(o.completedSteps);
      setQuantity(o.quantity === null ? '' : String(o.quantity));
      setNote(o.note);
    }
  }, [o]);
  const allSteps = o.kind !== 'sequence' || steps.length === o.steps.length;
  const canPartial = o.kind === 'sequence' ? steps.length > 0 && !allSteps : Boolean(o.quantityUnit) && quantity.trim() !== '';
  async function submit(event: FormEvent, state: 'done' | 'partial' = 'done') {
    event.preventDefault();
    const q = quantity.trim() === '' ? null : Number(quantity);
    const result = await run({
      type: 'routineOccurrence.record',
      scope: 'pessoal',
      routineId: o.routineId,
      originalDate: o.originalDate,
      expectedVersion: o.version,
      state,
      completedSteps: [...steps].sort((a, b) => a - b),
      quantity: q,
      note,
    });
    if (result) onClose();
  }
  return (
    <DialogModal open onOpenChange={(open) => !open && onClose()} title={`Registrar: ${o.title}`} description={o.kind === 'sequence' ? 'Feita só com todos os passos marcados; com alguns, salve como parcial e retome depois.' : 'Quantidade é opcional; ausência não vira zero.'}>
      <form className="record-form" onSubmit={(event) => void submit(event)}>
        {o.kind === 'sequence' && (
          <fieldset className="routine-steps">
            <legend>Passos</legend>
            {o.steps.map((step, i) => (
              <CheckboxField key={i} label={step} checked={steps.includes(i)} onCheckedChange={(checked) => setSteps(checked === true ? [...steps, i] : steps.filter((s) => s !== i))} />
            ))}
          </fieldset>
        )}
        {o.quantityUnit && (
          <label>
            Quantidade ({o.quantityUnit}; meta {o.quantityTarget})
            <TextField value={quantity} inputMode="numeric" maxLength={7} onChange={(event) => setQuantity(event.target.value.replace(/\D/g, ''))} />
          </label>
        )}
        <label>
          Nota (opcional)
          <TextField value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={busy || !allSteps}>
            Registrar como feita
          </Button>
          <Button type="button" disabled={busy || !canPartial} onClick={(event) => void submit(event as unknown as FormEvent, 'partial')}>
            Salvar como parcial
          </Button>
        </div>
      </form>
    </DialogModal>
  );
}
function PostponeDialog({ occurrence: o, onClose }: { occurrence: RoutineOccurrence; onClose(): void }) {
  const { run, busy, error } = useRoutineSave(o.routineId);
  const [date, setDate] = useState(civilLabel(shiftDay(civilToday() > o.date ? civilToday() : o.date, 1)));
  const [time, setTime] = useState(o.time ?? '');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await run({
      type: 'routineOccurrence.postpone',
      scope: 'pessoal',
      routineId: o.routineId,
      originalDate: o.originalDate,
      expectedVersion: o.version,
      date: civilInput(date),
      time: time.trim() || null,
    });
    if (result) onClose();
  }
  return (
    <DialogModal open onOpenChange={(open) => !open && onClose()} title={`Adiar: ${o.title}`} description={`Só esta ocorrência (dia original ${civilLabel(o.originalDate)}). A regra não muda.`}>
      <form className="record-form" onSubmit={(event) => void submit(event)}>
        <div className="task-plan-row">
          <label>
            Nova data
            <TextField value={date} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setDate(event.target.value)} />
          </label>
          <label>
            Horário (opcional)
            <TextField value={time} placeholder="HH:MM" maxLength={5} onChange={(event) => setTime(event.target.value)} />
          </label>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            Adiar
          </Button>
        </div>
      </form>
    </DialogModal>
  );
}

// ---------- Regras ----------
function Rules() {
  const read = useEnvironmentRead<Routine[]>('/api/v1/routines?scope=pessoal');
  return (
    <Surface label="Regras">
      <SectionHeader
        title="Regras"
        description="Cada regra projeta ocorrências; editar a regra não reescreve dias já registrados."
        actions={
          <Button asChild variant="primary" size="compact">
            <Link to="/rotina/regras/nova">Nova rotina</Link>
          </Button>
        }
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && read.data.length === 0 ? (
          <EmptyState
            title="Nenhuma rotina"
            description="Crie um hábito ou uma sequência com repetição semanal ou mensal. Ex.: “Alongar”, toda semana seg, qua e sex às 07:00, 10 min."
            action={
              <Button asChild variant="primary" size="compact">
                <Link to="/rotina/regras/nova">Criar a primeira rotina</Link>
              </Button>
            }
          />
        ) : (
          <DataGrid
            caption="Rotinas"
            rows={read.data ?? []}
            rowKey={(row) => row.id}
            columns={[
              { key: 'title', label: 'Rotina', size: 'flex', render: (row) => <Link to={`/rotina/regras/${row.id}`}>{row.title}</Link> },
              { key: 'kind', label: 'Tipo', render: (row) => (row.kind === 'habit' ? 'Hábito' : `Sequência · ${row.steps.length} passos`) },
              { key: 'rec', label: 'Repetição', render: (row) => recurrenceText(row) },
              { key: 'time', label: 'Horário', mono: true, render: (row) => row.time ?? '—' },
              { key: 'min', label: 'Duração', align: 'end', mono: true, render: (row) => `${row.minutes} min` },
              { key: 'status', label: 'Situação', render: (row) => (row.archivedAt ? 'Arquivada' : row.status === 'paused' ? 'Pausada' : 'Ativa') },
            ]}
          />
        )}
      </EnvironmentBoundary>
    </Surface>
  );
}
const move = <T,>(list: T[], index: number, delta: number) => {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item!);
  return next;
};
function RuleEditor({ routine, onSaved }: { routine?: Routine; onSaved?(): void }) {
  const navigate = useNavigate();
  const { run, busy, error, setError } = useRoutineSave(routine?.id);
  const r = routine?.recurrence;
  const [title, setTitle] = useState(routine?.title ?? '');
  const [kind, setKind] = useState<Routine['kind']>(routine?.kind ?? 'habit');
  const [steps, setSteps] = useState<string[]>(routine?.steps ?? []);
  const [newStep, setNewStep] = useState('');
  const [minutes, setMinutes] = useState(String(routine?.minutes ?? 15));
  const [time, setTime] = useState(routine?.time ?? '');
  // ROT-02: micro-hábito não reserva agenda; ROT-01: descanso por regra.
  const [reserve, setReserve] = useState(routine?.reserveCapacity ?? true);
  const [onRest, setOnRest] = useState(routine?.restMode === 'also');
  const [mode, setMode] = useState<'weekly' | 'monthly' | 'everyDays' | 'perWeek'>(
    r?.perWeek ? 'perWeek' : r?.everyDays ? 'everyDays' : r?.monthly ? 'monthly' : 'weekly',
  );
  const [perWeek, setPerWeek] = useState(String(r?.perWeek?.count ?? 3));
  const [everyDays, setEveryDays] = useState(String(r?.everyDays?.interval ?? 2));
  const [lastDay, setLastDay] = useState(r?.monthly?.monthDay === -1);
  const [pauses, setPauses] = useState((r?.pausedRanges ?? []).map((p) => `${civilLabel(p.from)} a ${civilLabel(p.until)}`).join(', '));
  const [weekdays, setWeekdays] = useState<number[]>(r?.weekly?.weekdays ?? [1, 2, 3, 4, 5]);
  const [interval, setEvery] = useState(String(r?.weekly?.interval ?? r?.monthly?.interval ?? 1));
  const [monthDay, setMonthDay] = useState(String(r?.monthly?.monthDay ?? 1));
  const [start, setStart] = useState(civilLabel(r?.startDate ?? civilToday()));
  const [until, setUntil] = useState(r?.untilDate ? civilLabel(r.untilDate) : '');
  const [excluded, setExcluded] = useState((r?.excludedDates ?? []).map(civilLabel).join(', '));
  const [unit, setUnit] = useState(routine?.quantityUnit ?? '');
  const [target, setTarget] = useState(routine?.quantityTarget ? String(routine.quantityTarget) : '');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const int = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value) : NaN);
    if (Number.isNaN(int(minutes)) || (['weekly', 'monthly'].includes(mode) && Number.isNaN(int(interval))))
      return setError('Use números inteiros em duração e intervalo.');
    const pausedRanges = pauses
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [from, to] = part.split(/\s+a\s+/);
        return { from: civilInput(from ?? ''), until: civilInput(to ?? from ?? '') };
      });
    const input: RoutineInput = {
      title,
      kind,
      steps: kind === 'sequence' ? steps : [],
      minutes: int(minutes),
      time: time.trim() || null,
      restMode: onRest ? 'also' : 'respect',
      reserveCapacity: reserve,
      recurrence: {
        startDate: civilInput(start),
        untilDate: until.trim() ? civilInput(until) : null,
        excludedDates: excluded.split(/[,;\s]+/).filter(Boolean).map(civilInput),
        weekly: mode === 'weekly' ? { interval: int(interval), weekdays: [...weekdays].sort() } : null,
        monthly: mode === 'monthly' ? { interval: int(interval), monthDay: lastDay ? -1 : int(monthDay) } : null,
        perWeek: mode === 'perWeek' ? { count: int(perWeek) } : null,
        everyDays: mode === 'everyDays' ? { interval: int(everyDays) } : null,
        pausedRanges,
      },
      quantityUnit: kind === 'habit' && unit.trim() ? unit.trim() : null,
      quantityTarget: kind === 'habit' && unit.trim() ? int(target) : null,
    };
    const result = routine
      ? await run({ type: 'routine.update', scope: 'pessoal', routineId: routine.id, expectedVersion: routine.version, ...input })
      : await run({ type: 'routine.create', scope: 'pessoal', ...input });
    if (!result) return;
    if (onSaved) onSaved();
    else navigate(`/rotina/regras/${result.receipt.entityId}`);
  }
  return (
    <Surface label={routine ? 'Editar rotina' : 'Nova rotina'}>
      <SectionHeader title={routine ? 'Editar regra' : 'Nova rotina'} description={routine ? 'Vale a partir de hoje: o passado e os registros já feitos mantêm a regra de então.' : 'Duração 0 ou sem reserva = micro-hábito: aparece e é marcável, mas não ocupa a agenda.'} />
      <form className="record-form" onSubmit={(event) => void submit(event)}>
        <div className="task-plan-row">
          <label>
            Nome
            <TextField value={title} maxLength={80} required onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Tipo
            <SelectField
              aria-label="Tipo"
              value={kind}
              options={[
                { value: 'habit', label: 'Hábito' },
                { value: 'sequence', label: 'Sequência de passos' },
              ]}
              onValueChange={(value) => setKind(value as Routine['kind'])}
            />
          </label>
        </div>
        {kind === 'sequence' && (
          <fieldset className="routine-steps">
            <legend>Passos (de 2 a 12)</legend>
            <ol>
              {steps.map((step, i) => (
                <li key={`${i}:${step}`} className="actions">
                  <span>{step}</span>
                  <Button type="button" size="compact" aria-label={`Subir passo ${i + 1}`} disabled={i === 0} onClick={() => setSteps(move(steps, i, -1))}>
                    <ChevronUp size={14} strokeWidth={1.5} aria-hidden />
                  </Button>
                  <Button type="button" size="compact" aria-label={`Descer passo ${i + 1}`} disabled={i === steps.length - 1} onClick={() => setSteps(move(steps, i, 1))}>
                    <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
                  </Button>
                  <Button type="button" size="compact" aria-label={`Remover passo ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                    <X size={14} strokeWidth={1.5} aria-hidden />
                  </Button>
                </li>
              ))}
            </ol>
            <div className="actions">
              <TextField
                aria-label="Novo passo"
                value={newStep}
                maxLength={80}
                placeholder="Novo passo"
                onChange={(event) => setNewStep(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    if (newStep.trim() && steps.length < 12) {
                      setSteps([...steps, newStep.trim()]);
                      setNewStep('');
                    }
                  }
                }}
              />
              <Button
                type="button"
                size="compact"
                disabled={!newStep.trim() || steps.length >= 12}
                onClick={() => {
                  setSteps([...steps, newStep.trim()]);
                  setNewStep('');
                }}
              >
                Adicionar passo
              </Button>
            </div>
          </fieldset>
        )}
        <div className="task-plan-row">
          <label>
            Duração (min; 0 = sem estimativa)
            <TextField value={minutes} inputMode="numeric" maxLength={3} required onChange={(event) => setMinutes(event.target.value)} />
          </label>
          <label>
            Horário (opcional)
            <TextField value={time} placeholder="HH:MM" maxLength={5} onChange={(event) => setTime(event.target.value)} />
          </label>
        </div>
        <div className="task-plan-row">
          <label>
            Repetição
            <SelectField
              aria-label="Repetição"
              value={mode}
              options={[
                { value: 'weekly', label: 'Semanal (dias fixos)' },
                { value: 'perWeek', label: 'Meta por semana (sem dia fixo)' },
                { value: 'everyDays', label: 'A cada N dias' },
                { value: 'monthly', label: 'Mensal' },
              ]}
              onValueChange={(value) => setMode(value as typeof mode)}
            />
          </label>
          {mode === 'perWeek' ? (
            <label>
              Vezes por semana (1 a 7)
              <TextField value={perWeek} inputMode="numeric" maxLength={1} required onChange={(event) => setPerWeek(event.target.value)} />
            </label>
          ) : mode === 'everyDays' ? (
            <label>
              A cada quantos dias (2 a 365)
              <TextField value={everyDays} inputMode="numeric" maxLength={3} required onChange={(event) => setEveryDays(event.target.value)} />
            </label>
          ) : (
            <label>
              {mode === 'weekly' ? 'A cada quantas semanas (1 a 12)' : 'A cada quantos meses (1 a 12)'}
              <TextField value={interval} inputMode="numeric" maxLength={2} required onChange={(event) => setEvery(event.target.value)} />
            </label>
          )}
        </div>
        {mode === 'perWeek' || mode === 'everyDays' ? null : mode === 'weekly' ? (
          <fieldset className="routine-weekdays">
            <legend>Dias da semana</legend>
            {weekdayNames.map((name, i) => (
              <CheckboxField key={name} label={name} checked={weekdays.includes(i + 1)} onCheckedChange={(checked) => setWeekdays(checked === true ? [...weekdays, i + 1] : weekdays.filter((d) => d !== i + 1))} />
            ))}
          </fieldset>
        ) : (
          <>
            <CheckboxField label="No último dia do mês" checked={lastDay} onCheckedChange={(checked) => setLastDay(checked === true)} />
            {!lastDay && (
              <label>
                Dia do mês (meses sem esse dia ficam sem ocorrência)
                <TextField value={monthDay} inputMode="numeric" maxLength={2} required onChange={(event) => setMonthDay(event.target.value)} />
              </label>
            )}
          </>
        )}
        <CheckboxField label="Também em dias de descanso (autocuidado: água, leitura, exercício)" checked={onRest} onCheckedChange={(checked) => setOnRest(checked === true)} />
        <CheckboxField label="Reservar a duração na agenda (desmarque para micro-hábitos)" checked={reserve} onCheckedChange={(checked) => setReserve(checked === true)} />
        <label>
          Início
          <TextField value={start} placeholder="dd/mm/aaaa" maxLength={10} required onChange={(event) => setStart(event.target.value)} />
        </label>
        <Disclosure label="Mais opções">
          <label>
            Até (opcional)
            <TextField value={until} placeholder="dd/mm/aaaa" maxLength={10} onChange={(event) => setUntil(event.target.value)} />
          </label>
          <label>
            Datas excluídas (dd/mm/aaaa, separadas por vírgula; até 60)
            <TextField value={excluded} maxLength={800} onChange={(event) => setExcluded(event.target.value)} />
          </label>
          <label>
            Pausas por período (ex.: 10/03/2030 a 20/03/2030, 01/05/2030 a 05/05/2030; até 12)
            <TextField value={pauses} maxLength={600} onChange={(event) => setPauses(event.target.value)} />
          </label>
          {kind === 'habit' && (
            <div className="task-plan-row">
              <label>
                Unidade de quantidade (opcional)
                <TextField value={unit} maxLength={20} placeholder="páginas, copos…" onChange={(event) => setUnit(event.target.value)} />
              </label>
              <label>
                Meta por ocorrência
                <TextField value={target} inputMode="numeric" maxLength={6} onChange={(event) => setTarget(event.target.value)} />
              </label>
            </div>
          )}
        </Disclosure>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            {routine ? 'Salvar regra' : 'Criar rotina'}
          </Button>
        </div>
      </form>
    </Surface>
  );
}
function RuleDetail() {
  const { id } = useParams();
  const read = useEnvironmentRead<{ routine: Routine; occurrences: RoutineOccurrence[] }>(`/api/v1/routines/${id}?scope=pessoal`);
  const { run, busy, error } = useRoutineSave(id);
  const [editing, setEditing] = useState(false);
  const data = read.data;
  const r = data?.routine;
  const status = (type: 'routine.pause' | 'routine.resume' | 'routine.archive' | 'routine.restore') =>
    r && void run({ type, scope: 'pessoal', routineId: r.id, expectedVersion: r.version });
  return (
    <EnvironmentBoundary data={data} error={read.error} refresh={read.refresh}>
      {r && data && (
        <div className="routine-stack">
          <Surface label="Regra">
            <SectionHeader
              eyebrow={r.archivedAt ? 'Arquivada' : r.status === 'paused' ? 'Pausada' : 'Ativa'}
              title={r.title}
              description={`${recurrenceText(r)} · ${r.time ?? 'sem horário'} · ${r.minutes} min${r.kind === 'sequence' ? ` · ${r.steps.join(' → ')}` : ''}${r.quantityUnit ? ` · meta ${r.quantityTarget} ${r.quantityUnit}` : ''}`}
              actions={
                <div className="actions">
                  {!r.archivedAt && (
                    <Button size="compact" variant="secondary" onClick={() => setEditing(!editing)}>
                      {editing ? 'Fechar edição' : 'Editar'}
                    </Button>
                  )}
                  {!r.archivedAt && (
                    <Button size="compact" disabled={busy} onClick={() => status(r.status === 'active' ? 'routine.pause' : 'routine.resume')}>
                      {r.status === 'active' ? 'Pausar' : 'Retomar'}
                    </Button>
                  )}
                  <Button size="compact" variant="text" disabled={busy} onClick={() => status(r.archivedAt ? 'routine.restore' : 'routine.archive')}>
                    {r.archivedAt ? 'Restaurar' : 'Arquivar'}
                  </Button>
                </div>
              }
            />
            {error && <p role="alert">{error}</p>}
          </Surface>
          {editing && <RuleEditor key={r.version} routine={r} onSaved={() => setEditing(false)} />}
          <Surface label="Ocorrências">
            <SectionHeader title="Ocorrências" description="Últimas 4 semanas e próximas 2, pelo dia original. Sem sequência nem pontuação." />
            <DataGrid
              caption="Ocorrências da rotina"
              rows={data.occurrences}
              rowKey={(row) => row.originalDate}
              columns={[
                { key: 'orig', label: 'Dia original', mono: true, render: (row) => <Link to={`/rotina/hoje?data=${row.date}`}>{civilLabel(row.originalDate)}</Link> },
                { key: 'date', label: 'Data efetiva', mono: true, render: (row) => civilLabel(row.date) },
                { key: 'state', label: 'Estado', render: (row) => stateLabels[row.state] },
                { key: 'qty', label: 'Quantidade', align: 'end', mono: true, render: (row) => (row.quantity === null ? '—' : String(row.quantity)) },
              ]}
            />
          </Surface>
        </div>
      )}
    </EnvironmentBoundary>
  );
}

// ---------- Revisão ----------
function Review() {
  const read = useEnvironmentRead<RoutineReview>('/api/v1/routines/review?scope=pessoal');
  return (
    <Surface label="Revisão">
      <SectionHeader
        title="Últimos 7 dias"
        description={read.data ? `De ${civilLabel(read.data.from)} a ${civilLabel(read.data.to)}, contado pelo dia original. Sem registro não é falha: é só ausência de registro.` : undefined}
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && read.data.lines.length === 0 ? (
          <EmptyState
            title="Nenhuma rotina neste recorte"
            description="Não houve ocorrência prevista nos últimos 7 dias. Ausência de registro não é falha."
          />
        ) : (
        <>
        {read.data && (
          <p className="routine-counts" aria-label="Totais dos 7 dias">
            {([
              ['Previstas', 'planned'],
              ['Feitas', 'done'],
              ['Parciais', 'partial'],
              ['Adiadas', 'postponed'],
              ['Puladas', 'skipped'],
              ['Sem registro', 'unrecorded'],
            ] as const).map(([label, key]) => (
              <span key={key} className="status-badge">
                {label} <span className="mono">{read.data!.lines.reduce((sum, line) => sum + line[key], 0)}</span>
              </span>
            ))}
          </p>
        )}
        <DataGrid
          caption="Contagens por rotina"
          rows={read.data?.lines ?? []}
          rowKey={(row) => row.routineId}
          columns={[
            { key: 'title', label: 'Rotina', size: 'flex', render: (row) => <Link to={`/rotina/regras/${row.routineId}`}>{row.title}</Link> },
            { key: 'planned', label: 'Previstas', align: 'end', mono: true, render: (row) => String(row.planned) },
            { key: 'done', label: 'Feitas', align: 'end', mono: true, render: (row) => String(row.done) },
            { key: 'partial', label: 'Parciais', align: 'end', mono: true, render: (row) => String(row.partial) },
            { key: 'postponed', label: 'Adiadas', align: 'end', mono: true, render: (row) => String(row.postponed) },
            { key: 'skipped', label: 'Puladas', align: 'end', mono: true, render: (row) => String(row.skipped) },
            { key: 'none', label: 'Sem registro', align: 'end', mono: true, render: (row) => String(row.unrecorded) },
          ]}
        />
        </>
        )}
      </EnvironmentBoundary>
    </Surface>
  );
}
