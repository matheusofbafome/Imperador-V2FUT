// Item 3 + G1 — Calendário unificado: prazos, marcos, execuções, blocos, reservas projetadas, títulos,
// rotina e foco registrado em uma só vista, sem cópia de registros. O recorte fica na URL
// (?modo=&data=), então abrir a origem e voltar devolve o mesmo recorte.
import { createContext, useContext, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CalendarEvent, CalendarItem } from '@imperador/contracts';
import { addDays, hasManualRestException, isPolicyRestDay, parseCivilDate } from '@imperador/domain';
import { Button, TabGroup } from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { PageTitle } from '../ui';
import { useApp } from '../state';
import { civilLabel, minutesLabel, useCalendar, usePolicy } from './shared';
import { movableItem, moveItem, resizeItem, type MovePlan } from './calendar-moves';
import { CalendarEventDialog } from './CalendarEventDialog';
import { CalendarImport } from './CalendarImport';
import './planning.css';

/** Abre o compromisso para edição; os demais itens abrem a própria origem. */
const EventOpen = createContext<(id: string) => void>(() => undefined);

/** CAL-03: arrastar entre dias/horários e ajustar por botões (alternativa de teclado). */
interface Moves {
  can(item: CalendarItem): boolean;
  start(item: CalendarItem): void;
  drop(day: string, time: string | null): void;
  adjusting: string | null;
  toggle(key: string): void;
  shift(item: CalendarItem, days: number): void;
  resize(item: CalendarItem, delta: number): void;
}
const MoveControls = createContext<Moves | null>(null);

type Mode = 'month' | 'week' | 'day' | 'agenda';
const modeParam: Record<Mode, string> = { month: 'mes', week: 'semana', day: 'dia', agenda: 'agenda' };
type Group = 'event' | 'deadline' | 'milestone' | 'planned' | 'reservation' | 'finance' | 'routine' | 'focus';
const MONTH_LIMIT = 3;
const kindLabels: Record<CalendarItem['kind'], string> = {
  deadline: 'Prazo',
  execution: 'Execução',
  study_block: 'Estudo',
  study_reservation: 'Reserva de estudo',
  finance_due: 'Vencimento',
  routine: 'Rotina',
  event: 'Compromisso',
  milestone: 'Marco',
  focus: 'Foco registrado',
};
const groupOf: Record<CalendarItem['kind'], Group> = {
  deadline: 'deadline',
  milestone: 'milestone',
  execution: 'planned',
  study_block: 'planned',
  study_reservation: 'reservation',
  finance_due: 'finance',
  routine: 'routine',
  event: 'event',
  focus: 'focus',
};
const groups: ReadonlyArray<{ value: Group; label: string; help: string }> = [
  { value: 'event', label: 'Compromissos', help: 'Eventos criados aqui ou importados (ICS)' },
  { value: 'deadline', label: 'Prazos', help: 'Data-limite de tarefas' },
  { value: 'milestone', label: 'Marcos', help: 'Data-alvo de projetos' },
  { value: 'planned', label: 'Blocos planejados', help: 'Execuções e estudos marcados' },
  { value: 'reservation', label: 'Reservas', help: 'Projeção de programas; ainda não é bloco' },
  { value: 'finance', label: 'Títulos', help: 'Vencimentos do Financeiro' },
  { value: 'routine', label: 'Rotina', help: 'Ocorrências previstas' },
  { value: 'focus', label: 'Foco registrado', help: 'Tempo já realizado (foco e estudo)' },
];
import { civilToday as today } from '../settings/preferences';
/** Monday on or before the given civil day. */
function monday(day: string) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}
function range(mode: Mode, anchor: string) {
  if (mode === 'day') return { from: anchor, to: anchor };
  if (mode === 'agenda') return { from: anchor, to: addDays(anchor, 29) };
  if (mode === 'week') {
    const from = monday(anchor);
    return { from, to: addDays(from, 6) };
  }
  const from = monday(`${anchor.slice(0, 7)}-01`);
  return { from, to: addDays(from, 41) };
}
function itemHref(item: CalendarItem) {
  if (item.sourceType === 'task') return `/tarefas/${item.sourceId}`;
  if (item.sourceType === 'finance_obligation') return `/financeiro/titulos/${item.sourceId}`;
  if (item.sourceType === 'routine') return `/rotina/hoje?data=${item.date}`;
  if (item.sourceType === 'milestone') return `/marcos/${item.sourceId}`;
  if (item.sourceType === 'study_session') return item.linkedTaskId ? `/tarefas/${item.linkedTaskId}` : '/estudos';
  if (item.sourceType === 'focus_execution') return item.linkedTaskId ? `/tarefas/${item.linkedTaskId}` : '/foco';
  if (item.linkedTaskId) return `/tarefas/${item.linkedTaskId}`;
  return item.sourceType === 'study_program' ? `/programas/${item.sourceId}` : '/estudos';
}
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const minuteClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
function timeRange(item: CalendarItem) {
  if (!item.time) return '';
  if (item.minutes == null || item.kind === 'deadline') return item.time;
  return `${item.time}–${minuteClock(toMinutes(item.time) + item.minutes)}`;
}
function itemText(item: CalendarItem) {
  const time = timeRange(item);
  const duration = item.minutes != null && item.kind !== 'deadline' ? ` · ${minutesLabel(item.minutes)}` : '';
  return `${time ? `${time} ` : ''}${item.title ?? kindLabels[item.kind]}${duration}`;
}
const keyOf = (item: CalendarItem) => `${item.sourceType}:${item.sourceId}:${item.occurrenceKey}:${item.kind}`;
/** Sobreposição de horários entre itens com início e duração (sem duração não entram). */
function conflicts(items: readonly CalendarItem[]) {
  const timed = items.filter((i) => i.time && i.minutes && i.kind !== 'deadline' && !i.done);
  const pairs: Array<[CalendarItem, CalendarItem]> = [];
  for (let a = 0; a < timed.length; a++)
    for (let b = a + 1; b < timed.length; b++) {
      const x = timed[a],
        y = timed[b];
      if (x.date !== y.date) continue;
      const xs = toMinutes(x.time!),
        ys = toMinutes(y.time!);
      if (xs < ys + y.minutes! && ys < xs + x.minutes!) pairs.push([x, y]);
    }
  return pairs;
}

function Chip({ item, day }: { item: CalendarItem; day: string }) {
  const openEvent = useContext(EventOpen);
  if (item.sourceType === 'calendar_event')
    return (
      <span
        className="calendar-task calendar-chip"
        data-kind={item.kind}
        data-group="event"
        data-projected={item.projected}
        data-nature={item.nature}
      >
        <Button
          variant="text"
          size="compact"
          aria-label={`Compromisso${item.nature === 'flexible' ? ' flexível' : ''}: ${itemText(item)}, ${civilLabel(day)}${item.external ? ', importado' : ''}. Abrir`}
          onClick={() => openEvent(item.sourceId)}
        >
          <span className="calendar-kind">{kindLabels[item.kind]}</span>
          {itemText(item)}
        </Button>
      </span>
    );
  return (
    <Link
      className="calendar-task calendar-chip"
      data-kind={item.kind}
      data-group={groupOf[item.kind]}
      data-projected={item.projected}
      data-done={item.done}
      to={itemHref(item)}
      aria-label={`${kindLabels[item.kind]}: ${itemText(item)}, ${civilLabel(day)}${item.projected ? ', projeção' : ''}${item.done ? ', concluído' : ''}`}
    >
      <span className="calendar-kind">{kindLabels[item.kind]}</span>
      {itemText(item)}
    </Link>
  );
}

export function UnifiedCalendar() {
  const { scope, state, save } = useApp();
  const [params, setParams] = useSearchParams();
  const mode: Mode = (Object.keys(modeParam) as Mode[]).find((value) => modeParam[value] === params.get('modo')) ?? 'week';
  const [editing, setEditing] = useState<{ event: CalendarEvent | null } | null>(null);
  const [importing, setImporting] = useState(false);
  let anchor = today();
  try {
    anchor = parseCivilDate(params.get('data')) ?? anchor;
  } catch {
    /* Data inválida na URL: usa hoje. */
  }
  const [hidden, setHidden] = useState<Group[]>([]);
  const dragged = useRef<CalendarItem | null>(null);
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ reason: string; alternatives: string[] } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const { from, to } = range(mode, anchor);
  const { data, error } = useCalendar(scope, from, to);
  const { data: stored } = usePolicy();
  const policy = stored?.policy ?? null;
  const go = (next: { mode?: Mode; anchor?: string }) => {
    const m = next.mode ?? mode;
    setSelected(null);
    setParams({ modo: modeParam[m], data: next.anchor ?? anchor });
  };
  const days = Array.from({ length: mode === 'week' ? 7 : mode === 'day' ? 1 : mode === 'agenda' ? 30 : 42 }, (_, index) => addDays(from, index));
  const all = data?.items ?? [];
  const visible = all.filter((item) => !hidden.includes(groupOf[item.kind]));
  const byDay = new Map<string, CalendarItem[]>();
  for (const item of visible) byDay.set(item.date, [...(byDay.get(item.date) ?? []), item]);
  const isRest = (day: string) => isPolicyRestDay(policy, day) && !(policy && hasManualRestException(policy, day));
  function shift(amount: number) {
    if (mode === 'week') return go({ anchor: addDays(anchor, amount * 7) });
    if (mode === 'day') return go({ anchor: addDays(anchor, amount) });
    if (mode === 'agenda') return go({ anchor: addDays(anchor, amount * 30) });
    const date = new Date(`${anchor.slice(0, 7)}-01T12:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + amount);
    go({ anchor: date.toISOString().slice(0, 10) });
  }
  const title =
    mode === 'week'
      ? `Semana de ${civilLabel(from)} a ${civilLabel(to)}`
      : mode === 'day'
        ? `Dia ${civilLabel(anchor)}`
        : mode === 'agenda'
          ? `Agenda de ${civilLabel(from)} a ${civilLabel(to)}`
          : new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
          new Date(`${anchor.slice(0, 7)}-01T12:00:00Z`),
        );
  const moveCtx = {
    scope,
    today: data?.today ?? anchor,
    tasks: state?.tasks ?? [],
    events: data?.events ?? [],
    items: all,
    isRest,
  };
  async function apply(plan: MovePlan) {
    if (plan.kind === 'refused') return setRefusal({ reason: plan.reason, alternatives: plan.alternatives });
    setRefusal(null);
    if (plan.kind === 'command') await save(plan.command);
  }
  const moves: Moves = {
    can: (item) => movableItem(item, moveCtx),
    start: (item) => {
      dragged.current = item;
    },
    drop: (day, time) => {
      const item = dragged.current;
      dragged.current = null;
      if (item) void apply(moveItem(item, day, item.kind === 'event' && !time ? (item.time ?? null) : time, moveCtx));
    },
    adjusting,
    toggle: (key) => setAdjusting(adjusting === key ? null : key),
    shift: (item, days) => void apply(moveItem(item, addDays(item.date, days), item.time, moveCtx)),
    resize: (item, delta) => void apply(resizeItem(item, delta, moveCtx)),
  };
  const overlaps = conflicts(visible);
  const foreignOverlaps = (data?.conflicts ?? []).filter((c) => c.foreign);
  const toggle = (group: Group) =>
    setHidden(hidden.includes(group) ? hidden.filter((g) => g !== group) : [...hidden, group]);
  const selectedItems = selected ? (byDay.get(selected) ?? []) : [];
  const clock = nowClock(policy?.timezone);
  return (
    <MoveControls.Provider value={moves}>
    <EventOpen.Provider value={(id) => setEditing({ event: data?.events.find((e) => e.id === id) ?? null })}>
      <PageTitle
        eyebrow="Imperador / Calendário"
        title="Calendário unificado"
        description="Prazos, marcos, blocos planejados, reservas de programas, títulos, rotina e foco registrado em uma só vista. Reservas são projeção; foco registrado é tempo realizado."
        actions={
          <div className="actions">
            <Button variant="primary" onClick={() => setEditing({ event: null })}>
              Novo compromisso
            </Button>
            <Button onClick={() => setImporting(true)}>Importar ICS</Button>
            <Button asChild variant="text">
              <Link to="/configuracoes/descanso-e-capacidade">Descanso e capacidade</Link>
            </Button>
          </div>
        }
      />
      <TabGroup<Mode>
        label="Recorte do calendário"
        value={mode}
        options={[
          { value: 'day', label: 'Dia' },
          { value: 'week', label: 'Semana' },
          { value: 'month', label: 'Mês' },
          { value: 'agenda', label: 'Agenda' },
        ]}
        onValueChange={(value) => go({ mode: value })}
      >
        <Surface label={title}>
          <SectionHeader
            title={title}
            description={policy ? `Fuso ${policy.timezone}.` : 'Nenhum descanso é aplicado até você confirmar sua rotina de descanso e capacidade.'}
            actions={
              <div className="actions">
                <Button size="compact" aria-label="Anterior" onClick={() => shift(-1)}>
                  <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
                </Button>
                <Button size="compact" onClick={() => go({ anchor: today() })}>
                  Hoje
                </Button>
                <Button size="compact" aria-label="Próximo" onClick={() => shift(1)}>
                  <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
                </Button>
              </div>
            }
          />
          <div className="calendar-legend" role="group" aria-label="Legenda e filtro por origem">
            {groups.map((group) => (
              <Button
                key={group.value}
                size="compact"
                variant="text"
                aria-pressed={!hidden.includes(group.value)}
                title={group.help}
                onClick={() => toggle(group.value)}
              >
                <span className="legend-swatch" data-group={group.value} aria-hidden />
                {group.label}
              </Button>
            ))}
            <span className="legend-note">
              <span className="legend-swatch" data-group="rest" aria-hidden /> Descanso
            </span>
          </div>
          {error && <p role="alert">{error}</p>}
          {refusal && (
            <section className="calendar-refusal" role="alert" aria-label="Não foi possível mover">
              <strong>Não foi possível mover: </strong>
              {refusal.reason}
              {refusal.alternatives.length > 0 && (
                <ul>
                  {refusal.alternatives.map((alternative) => (
                    <li key={alternative}>{alternative}</li>
                  ))}
                </ul>
              )}
              <Button size="compact" variant="text" onClick={() => setRefusal(null)}>
                Dispensar
              </Button>
            </section>
          )}
          {!data && !error ? (
            <Skeleton />
          ) : (
            <>
              {data && visible.length === 0 && (
                <EmptyState
                  title={all.length ? 'Nada com os filtros atuais' : mode === 'week' ? 'Nada nesta semana' : 'Nada neste mês'}
                  description={
                    all.length
                      ? 'Reative origens na legenda para ver os itens escondidos.'
                      : 'Nenhum prazo, marco, bloco, título, rotina ou foco registrado neste recorte.'
                  }
                />
              )}
              {mode === 'agenda' ? (
                <ol className="calendar-day-list" aria-label={title}>
                  {days
                    .filter((day) => (byDay.get(day) ?? []).length > 0)
                    .map((day) => (
                      <li key={day} data-today={day === data?.today} data-rest={isRest(day)}>
                        <strong>{civilLabel(day)}</strong>
                        {day === data?.today && <span className="field-help"> · Hoje</span>}
                        <ul className="calendar-day-list">
                          {(byDay.get(day) ?? []).map((item) => (
                            <li key={keyOf(item)}>
                              <Chip item={item} day={day} />
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                </ol>
              ) : mode === 'week' || mode === 'day' ? (
                <WeekAgenda
                  days={days}
                  byDay={byDay}
                  current={data?.today ?? ''}
                  now={clock}
                  isRest={isRest}
                  start={policy?.planningStart}
                  end={policy?.planningEnd}
                />
              ) : (
                <>
                  <div className="calendar-weekdays" aria-hidden>
                    {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((day) => (
                      <span key={day}>{day}</span>
                    ))}
                  </div>
                  <ol className="task-calendar unified-calendar" data-mode={mode} aria-label={title}>
                    {days.map((day) => {
                      const items = byDay.get(day) ?? [];
                      const shown = items.slice(0, MONTH_LIMIT);
                      const more = items.length - shown.length;
                      return (
                        <li
                          key={day}
                          className="calendar-day"
                          data-outside={day.slice(0, 7) !== anchor.slice(0, 7)}
                          data-rest={isRest(day)}
                          data-today={day === data?.today}
                          data-selected={day === selected}
                        >
                          <Button
                            variant="text"
                            size="compact"
                            aria-label={`${civilLabel(day)}${isRest(day) ? ', descanso' : ''}${day === data?.today ? ', hoje' : ''}: ${items.length} ${items.length === 1 ? 'item' : 'itens'}. Abrir detalhes do dia`}
                            onClick={() => setSelected(day)}
                          >
                            <time dateTime={day} className="calendar-date">
                              {day.slice(-2)}
                            </time>
                          </Button>
                          {shown.map((item) => (
                            <Chip key={keyOf(item)} item={item} day={day} />
                          ))}
                          {more > 0 && (
                            <div className="calendar-more">
                              <Button
                                variant="text"
                                size="compact"
                                aria-label={`Mais ${more} em ${civilLabel(day)}: abrir detalhes do dia`}
                                onClick={() => setSelected(day)}
                              >
                                +{more}
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                  {selected && (
                    <section className="calendar-day-panel" aria-label={`Detalhes de ${civilLabel(selected)}`}>
                      <SectionHeader
                        title={`Dia ${civilLabel(selected)}${isRest(selected) ? ' · Descanso' : ''}`}
                        actions={
                          <div className="actions">
                            <Button size="compact" onClick={() => go({ mode: 'week', anchor: selected })}>
                              Ver semana
                            </Button>
                            <Button size="compact" variant="text" onClick={() => setSelected(null)}>
                              Fechar
                            </Button>
                          </div>
                        }
                      />
                      {selectedItems.length ? (
                        <ul className="calendar-day-list">
                          {selectedItems.map((item) => (
                            <li key={keyOf(item)}>
                              <Chip item={item} day={selected} />
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="field-help">Nada neste dia com os filtros atuais.</p>
                      )}
                    </section>
                  )}
                </>
              )}
              {foreignOverlaps.length > 0 && (
                <section className="calendar-conflicts" aria-label="Sobreposições com o outro âmbito">
                  <SectionHeader
                    title={`Sobreposição com o outro âmbito (${foreignOverlaps.length})`}
                    description="Só o horário ocupado é conhecido; o conteúdo continua no outro âmbito. É um aviso e nunca impede registrar."
                  />
                  <ul>
                    {foreignOverlaps.map((c) => (
                      <li key={`${c.a}|${c.b}`}>
                        {civilLabel(c.date)} · {minuteClock(c.start)}–{minuteClock(c.end)}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {overlaps.length > 0 && (
                <section className="calendar-conflicts" aria-label="Conflitos de horário">
                  <SectionHeader
                    title={`Conflitos de horário (${overlaps.length})`}
                    description="Conflito real: dois compromissos fixos. Sobreposição planejada: ao menos um item flexível, sem impedir nenhum registro. Itens sem duração não entram."
                  />
                  <ul>
                    {overlaps.map(([a, b]) => (
                      <li key={`${keyOf(a)}|${keyOf(b)}`}>
                        <strong>{fixedItem(a) && fixedItem(b) ? 'Conflito real' : 'Sobreposição planejada'}</strong> ·{' '}
                        {civilLabel(a.date)}: <Link to={itemHref(a)}>{itemText(a)}</Link> ×{' '}
                        <Link to={itemHref(b)}>{itemText(b)}</Link>
                        {(a.projected || b.projected) && <span className="field-help"> · inclui reserva projetada</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </Surface>
      </TabGroup>
      {editing && (
        <CalendarEventDialog
          event={editing.event}
          defaultDate={selected ?? (anchor > (data?.today ?? anchor) ? anchor : (data?.today ?? anchor))}
          today={data?.today ?? anchor}
          onClose={() => setEditing(null)}
        />
      )}
      {importing && <CalendarImport onClose={() => setImporting(false)} />}
    </EventOpen.Provider>
    </MoveControls.Provider>
  );
}
/** Fixo de verdade: compromisso fixo (itens flexíveis e blocos planejados podem se sobrepor). */
const fixedItem = (item: CalendarItem) => item.kind === 'event' && item.nature !== 'flexible';
/** Hora atual no fuso da política (HH:MM); alimenta a linha do momento atual. */
function nowClock(timezone?: string) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  } catch {
    return '';
  }
}

/** Agenda semanal: faixa de dia inteiro (sem horário) e escala horária pelo início de cada item. */
function WeekAgenda({
  days,
  byDay,
  current,
  now,
  isRest,
  start,
  end,
}: {
  days: string[];
  byDay: Map<string, CalendarItem[]>;
  current: string;
  now?: string;
  isRest(day: string): boolean;
  start?: string;
  end?: string;
}) {
  const moves = useContext(MoveControls);
  const hours = days.flatMap((day) => (byDay.get(day) ?? []).filter((i) => i.time).map((i) => Number(i.time!.slice(0, 2))));
  const first = Math.min(start ? Number(start.slice(0, 2)) : 8, ...hours);
  const last = Math.max(end ? Number(end.slice(0, 2)) - 1 : 20, first, ...hours);
  const rows = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const weekday = (day: string) =>
    new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
  const cell = (day: string, filter: (item: CalendarItem) => boolean, hour?: number) => (
    <div
      key={day}
      role="cell"
      className="week-cell"
      data-today={day === current}
      data-rest={isRest(day)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        moves?.drop(day, hour === undefined ? null : `${String(hour).padStart(2, '0')}:00`);
      }}
    >
      {hour !== undefined && day === current && now && Number(now.slice(0, 2)) === hour && (
        <span className="now-line" role="separator" aria-label={`Agora, ${now}`} data-quarter={Math.floor(Number(now.slice(3, 5)) / 15)} />
      )}
      {(byDay.get(day) ?? []).filter(filter).map((item) => (
        <Movable key={keyOf(item)} item={item} day={day} />
      ))}
    </div>
  );
  return (
    <div className="week-agenda" role="table" aria-label="Agenda da semana">
      <div className="week-row week-head" role="row">
        <span role="columnheader" className="week-hour">
          <span className="engine-sr-only">Hora</span>
        </span>
        {days.map((day) => (
          <span key={day} role="columnheader" className="week-cell" data-today={day === current} data-rest={isRest(day)}>
            <strong>{weekday(day)}</strong> {civilLabel(day).slice(0, 5)}
            {day === current && <span className="field-help"> · Hoje</span>}
            {isRest(day) && <span className="field-help"> · Descanso</span>}
          </span>
        ))}
      </div>
      <div className="week-row week-allday" role="row">
        <span role="rowheader" className="week-hour">
          Dia inteiro
        </span>
        {days.map((day) => cell(day, (i) => !i.time))}
      </div>
      {rows.map((hour) => (
        <div key={hour} className="week-row" role="row">
          <span role="rowheader" className="week-hour">
            {String(hour).padStart(2, '0')}:00
          </span>
          {days.map((day) => cell(day, (i) => Boolean(i.time) && Number(i.time!.slice(0, 2)) === hour, hour))}
        </div>
      ))}
    </div>
  );
}

/** Item que pode ser arrastado; os botões de ajuste são a alternativa de teclado (mover um dia, ajustar 15 min). */
function Movable({ item, day }: { item: CalendarItem; day: string }) {
  const moves = useContext(MoveControls);
  if (!moves || !moves.can(item)) return <Chip item={item} day={day} />;
  const key = keyOf(item);
  const resizable = item.sourceType === 'task' || item.nature === 'flexible';
  return (
    <span className="calendar-movable" draggable onDragStart={() => moves.start(item)} data-adjusting={moves.adjusting === key}>
      <Chip item={item} day={day} />
      <Button size="compact" variant="text" aria-expanded={moves.adjusting === key} aria-label={`Ajustar ${item.title ?? 'item'}`} onClick={() => moves.toggle(key)}>
        Ajustar
      </Button>
      {moves.adjusting === key && (
        <span className="calendar-adjust" role="group" aria-label={`Ajustar ${item.title ?? 'item'}`}>
          <Button size="compact" onClick={() => moves.shift(item, -1)}>Dia anterior</Button>
          <Button size="compact" onClick={() => moves.shift(item, 1)}>Próximo dia</Button>
          {resizable && <Button size="compact" onClick={() => moves.resize(item, -15)}>−15 min</Button>}
          {resizable && <Button size="compact" onClick={() => moves.resize(item, 15)}>+15 min</Button>}
        </span>
      )}
    </span>
  );
}
