import { useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pencil,
  Plus,
  Repeat,
  Search,
  Trash2,
} from "lucide-react";
import type {
  CalendarEvent,
  CalendarItem,
  CalendarNature,
  CalendarRecurrence,
  CalendarView,
  StudyBlock,
  StudySubject,
  Task,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { useStudyCollection } from "@/lib/use-study-collection";
import {
  CalendarChangeReview,
  CalendarStudyPlan,
  CalendarTaskPlan,
} from "@/components/calendar-interaction";
import "./calendar.css";
import { addDays, fmtDate, fmtMinutes, isoDate, parseDate } from "@/lib/v1-api";
import {
  Checkbox,
  DarkSelect,
  DatePicker,
  ErrorState,
  Field,
  Modal,
  PageHead,
  Skeleton,
  TimePicker,
} from "@/components/kit";

const toneOf = (it: CalendarItem) =>
  it.kind === "event"
    ? "sky"
    : it.kind === "deadline"
      ? "gold"
      : it.kind === "focus"
        ? "mint"
        : it.kind === "finance_due"
          ? "rose"
          : "violet";
const weekdays = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const kindLabels: Record<CalendarItem["kind"], string> = {
  event: "Compromisso",
  execution: "Execução planejada",
  deadline: "Prazo",
  study_block: "Bloco de estudo",
  study_reservation: "Reserva de estudo",
  finance_due: "Obrigação financeira",
  routine: "Rotina",
  milestone: "Marco",
  focus: "Foco realizado",
};
const recurrenceLabels: Record<CalendarRecurrence, string> = {
  none: "Não repete",
  daily: "Diário",
  weekly: "Semanal",
  monthly: "Mensal",
  yearly: "Anual",
};
const natureLabels: Record<CalendarNature, string> = {
  fixed: "Fixo",
  flexible: "Flexível",
};

function startOfWeek(d: Date) {
  const c = new Date(d);
  const wd = (c.getDay() + 6) % 7;
  return addDays(c, -wd);
}

function fmtClock(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

interface EventFormState {
  title: string;
  startDate: string;
  endDate: string;
  start: string;
  end: string;
  allDay: boolean;
  nature: CalendarNature;
  recurrence: CalendarRecurrence;
  recurrenceUntil: string;
  location: string;
  description: string;
}

const blankForm = (): EventFormState => {
  const today = isoDate();
  return {
    title: "",
    startDate: today,
    endDate: today,
    start: "09:00",
    end: "10:00",
    allDay: false,
    nature: "fixed",
    recurrence: "none",
    recurrenceUntil: "",
    location: "",
    description: "",
  };
};

const EVENTS_PAGE_SIZE = 20;

export default function Calendar() {
  const { scope, state, run, pending } = useV1();
  const search = useSearch();
  const [mode, setMode] = useState<"day" | "week" | "month" | "agenda">("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [f, setF] = useState<EventFormState>(blankForm);
  const [eventQuery, setEventQuery] = useState("");
  const [eventPage, setEventPage] = useState(0);
  const [itemDetail, setItemDetail] = useState<CalendarItem | null>(null);
  const [taskPlan, setTaskPlan] = useState<{
    task: Task;
    date?: string;
  } | null>(null);
  const [studyPlan, setStudyPlan] = useState<string | null>(null);
  const [allowFixed, setAllowFixed] = useState(false);
  const [allowSeries, setAllowSeries] = useState(false);
  const [projectFilter, setProjectFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const blocks = useStudyCollection<StudyBlock>(
    scope === "pessoal" ? "/api/v1/study/blocks?scope=pessoal" : null,
  );
  const subjects = useStudyCollection<StudySubject>(
    scope === "pessoal" ? "/api/v1/study-subjects?scope=pessoal" : null,
  );

  useEffect(() => {
    const date = new URLSearchParams(search).get("date");
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setAnchor(parseDate(date));
      setMode("day");
    }
    if (new URLSearchParams(search).get("novo") === "1") {
      setEditing(null);
      setF(blankForm());
      setOpen(true);
    }
  }, [search]);

  let from: Date, to: Date;
  if (mode === "day") {
    from = anchor;
    to = anchor;
  } else if (mode === "agenda") {
    from = anchor;
    to = addDays(anchor, 30);
  } else if (mode === "week") {
    from = startOfWeek(anchor);
    to = addDays(from, 6);
  } else {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    from = startOfWeek(first);
    to = addDays(from, 41);
  }
  const q = useV1Query<CalendarView>(
    `/api/v1/calendar?scope=${scope}&from=${isoDate(from)}&to=${isoDate(to)}`,
  );
  const days = Array.from(
    {
      length:
        mode === "day" ? 1 : mode === "agenda" ? 31 : mode === "week" ? 7 : 42,
    },
    (_, i) => addDays(from, i),
  );
  const today = q.data?.today ?? isoDate();

  const shift = (n: number) =>
    setAnchor((a) =>
      mode === "day"
        ? addDays(a, n)
        : mode === "week"
          ? addDays(a, 7 * n)
          : new Date(a.getFullYear(), a.getMonth() + n, 1),
    );
  const title =
    mode !== "month"
      ? `${from.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} – ${to.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" })}`
      : anchor.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

  const openCreate = (date = isoDate(anchor), time = "09:00") => {
    setEditing(null);
    setAllowFixed(false);
    setAllowSeries(false);
    setF({
      ...blankForm(),
      startDate: date,
      endDate: date,
      start: time,
      end: time.startsWith("23:")
        ? "23:59"
        : `${String(Number(time.slice(0, 2)) + 1).padStart(2, "0")}:${time.slice(3)}`,
    });
    setOpen(true);
  };

  const openEdit = (ev: CalendarEvent, date?: string) => {
    setEditing(ev);
    setAllowFixed(false);
    setAllowSeries(false);
    const shiftDays = date
      ? Math.round(
          (Date.parse(`${date}T00:00:00Z`) -
            Date.parse(`${ev.startDate}T00:00:00Z`)) /
            86400000,
        )
      : 0;
    setF({
      title: ev.title,
      startDate: date ?? ev.startDate,
      endDate: isoDate(addDays(parseDate(ev.endDate), shiftDays)),
      start: ev.startTime?.slice(0, 5) ?? "09:00",
      end: ev.endTime?.slice(0, 5) ?? "10:00",
      allDay: ev.allDay,
      nature: ev.nature,
      recurrence: ev.recurrence,
      recurrenceUntil: ev.recurrenceUntil ?? "",
      location: ev.location ?? "",
      description: ev.description ?? "",
    });
    setOpen(true);
  };

  const eventPayload = {
    title: f.title.trim(),
    description: f.description.trim(),
    location: f.location.trim(),
    allDay: f.allDay,
    startDate: f.startDate,
    endDate: f.endDate,
    startTime: f.allDay ? null : f.start,
    endTime: f.allDay ? null : f.end,
    nature: f.nature,
    recurrence: f.recurrence,
    recurrenceUntil: f.recurrence === "none" ? null : f.recurrenceUntil || null,
    alertMinutes: editing?.alertMinutes ?? null,
  };
  const eventCommand = editing
    ? {
        type: "calendarEvent.update" as const,
        scope,
        eventId: editing.id,
        expectedVersion: editing.version,
        ...eventPayload,
      }
    : { type: "calendarEvent.create" as const, scope, ...eventPayload };
  const taskOf = (item: CalendarItem) =>
    state?.tasks.find(
      (t) =>
        t.id ===
        (item.linkedTaskId ??
          (item.sourceType === "task" ? item.sourceId : null)),
    );
  const canMove = (item: CalendarItem) =>
    !item.done &&
    ((item.sourceType === "task" &&
      item.kind === "execution" &&
      taskOf(item)?.planningFlexible) ||
      (item.sourceType === "calendar_event" && item.nature === "flexible"));
  const filteredItems = (q.data?.items ?? []).filter((item) => {
    const task = taskOf(item);
    const block = blocks.data?.find((b) => b.id === item.sourceId);
    return (
      (!kindFilter || item.kind === kindFilter) &&
      (!projectFilter || task?.projectId === projectFilter) &&
      (!subjectFilter ||
        block?.subjectId === subjectFilter ||
        task?.studySubjectId === subjectFilter)
    );
  });
  const dropOnDate = (key: string, date: string) => {
    const item = filteredItems.find(
      (it) => `${it.sourceType}:${it.sourceId}:${it.occurrenceKey}` === key,
    );
    if (!item || !canMove(item)) return;
    if (item.sourceType === "calendar_event") {
      const event = q.data?.events.find((e) => e.id === item.sourceId);
      if (event) openEdit(event, date);
    } else {
      const task = taskOf(item);
      if (task) setTaskPlan({ task, date });
    }
  };

  const events = q.data?.events ?? [];
  const filteredEvents = useMemo(() => {
    if (
      projectFilter ||
      subjectFilter ||
      (kindFilter && kindFilter !== "event")
    )
      return [];
    const term = eventQuery.trim().toLowerCase();
    if (!term) return events;
    return events.filter(
      (e) =>
        e.title.toLowerCase().includes(term) ||
        (e.location ?? "").toLowerCase().includes(term) ||
        (e.description ?? "").toLowerCase().includes(term),
    );
  }, [events, eventQuery, projectFilter, subjectFilter, kindFilter]);

  useEffect(() => {
    setEventPage(0);
  }, [eventQuery, mode, scope]);

  const totalEventPages = Math.max(
    1,
    Math.ceil(filteredEvents.length / EVENTS_PAGE_SIZE),
  );
  const pagedEvents = filteredEvents.slice(
    eventPage * EVENTS_PAGE_SIZE,
    (eventPage + 1) * EVENTS_PAGE_SIZE,
  );
  const conflicts = q.data?.conflicts ?? [];

  // Soma apenas itens abertos com duração conhecida (sem contar concluídos como ocupação futura).
  const plannedMinutesInRange = (q.data?.items ?? [])
    .filter((i) => !i.done && i.minutes != null)
    .reduce((s, i) => s + (i.minutes ?? 0), 0);

  return (
    <>
      <PageHead
        kicker="Ambiente · Calendário"
        title="Calendário"
        sub="Prazos, execuções, estudo e compromissos em uma única linha do tempo."
      >
        <button
          className="c-primary"
          onClick={() => openCreate()}
          data-testid="button-new-event"
        >
          <Plus size={14} /> Novo compromisso
        </button>
      </PageHead>
      <div className="c-toolbar">
        <div className="c-filter">
          <button data-active={mode === "day"} onClick={() => setMode("day")}>
            Dia
          </button>
          <button
            data-active={mode === "week"}
            onClick={() => setMode("week")}
            data-testid="button-mode-week"
          >
            Semana
          </button>
          <button
            data-active={mode === "month"}
            onClick={() => setMode("month")}
            data-testid="button-mode-month"
          >
            Mês
          </button>
          <button
            data-active={mode === "agenda"}
            onClick={() => setMode("agenda")}
          >
            Agenda
          </button>
        </div>
        <button
          className="c-iconbtn"
          onClick={() => shift(-1)}
          aria-label="Anterior"
          data-testid="button-prev"
        >
          <ChevronLeft size={15} />
        </button>
        <button
          className="c-secondary c-sm"
          onClick={() => setAnchor(new Date())}
          data-testid="button-today"
        >
          Hoje
        </button>
        <button
          className="c-iconbtn"
          onClick={() => shift(1)}
          aria-label="Próximo"
          data-testid="button-next"
        >
          <ChevronRight size={15} />
        </button>
        <strong
          style={{ textTransform: "capitalize", fontSize: 14 }}
          data-testid="text-calendar-range"
        >
          {title}
        </strong>
        <span className="c-grow" />
        {conflicts.length > 0 && (
          <span
            className="c-tag"
            data-tone="gold"
            data-testid="badge-calendar-conflicts"
          >
            <AlertTriangle size={10} /> {conflicts.length} conflito(s)
          </span>
        )}
      </div>

      <div className="c-row3">
        <Field label="Projeto">
          <DarkSelect
            value={projectFilter}
            onChange={setProjectFilter}
            options={[
              { value: "", label: "Todos os projetos" },
              ...(state?.projects ?? []).map((p) => ({
                value: p.id,
                label: p.name,
              })),
            ]}
          />
        </Field>
        <Field label="Matéria">
          <DarkSelect
            value={subjectFilter}
            onChange={setSubjectFilter}
            options={[
              { value: "", label: "Todas as matérias" },
              ...(subjects.data ?? []).map((s) => ({
                value: s.id,
                label: s.name,
              })),
            ]}
            disabled={scope !== "pessoal"}
          />
        </Field>
        <Field label="Tipo de atividade">
          <DarkSelect
            value={kindFilter}
            onChange={setKindFilter}
            options={[
              { value: "", label: "Todos os tipos" },
              ...Object.entries({
                event: "Compromisso",
                execution: "Execução planejada",
                deadline: "Prazo",
                study_block: "Bloco de estudo",
                study_reservation: "Reserva de estudo",
                finance_due: "Obrigação financeira",
                routine: "Rotina",
                milestone: "Marco",
                focus: "Foco realizado",
              }).map(([value, label]) => ({ value, label })),
            ]}
          />
        </Field>
      </div>
      {(blocks.error || subjects.error) && (
        <ErrorState
          error={blocks.error ?? subjects.error}
          onRetry={() => {
            void blocks.refetch();
            void subjects.refetch();
          }}
        />
      )}
      <p className="c-note">
        Arraste um item flexível para outro dia ou abra seus detalhes para mover
        e ajustar a duração com prévia. Itens fixos e prazos não são
        arrastáveis.
      </p>
      {q.isLoading ? (
        <Skeleton rows={2} h={140} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className={mode === "month" ? "c-cal-month" : ""}>
          {mode === "month" && (
            <div className="c-cal-grid" style={{ marginBottom: 6 }}>
              {weekdays.map((w) => (
                <div
                  key={w}
                  className="c-panel-sub"
                  style={{ textAlign: "center" }}
                >
                  {w}
                </div>
              ))}
            </div>
          )}
          <div className={`c-cal-grid c-cal-view-${mode}`}>
            {days.map((d) => {
              const key = isoDate(d);
              const items = filteredItems
                .filter((i) => i.date === key)
                .sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99"));
              return (
                <div
                  key={key}
                  className="c-cal-day"
                  data-today={key === today}
                  data-muted={
                    mode === "month" && d.getMonth() !== anchor.getMonth()
                  }
                  data-testid={`cell-day-${key}`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    dropOnDate(
                      e.dataTransfer.getData("text/calendar-item"),
                      key,
                    );
                  }}
                >
                  <div className="c-cal-dayhead">
                    <span>
                      {mode !== "month" ? weekdays[(d.getDay() + 6) % 7] : ""}
                    </span>
                    <b>{d.getDate()}</b>
                    <button
                      className="c-iconbtn"
                      aria-label={`Criar compromisso em ${key}`}
                      onClick={() => openCreate(key)}
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                  {mode === "day" && (
                    <div className="c-cal-hours">
                      {Array.from({ length: 24 }, (_, h) => (
                        <button
                          className="c-secondary c-sm"
                          key={h}
                          onClick={() =>
                            openCreate(key, `${String(h).padStart(2, "0")}:00`)
                          }
                        >
                          {String(h).padStart(2, "0")}:00
                        </button>
                      ))}
                    </div>
                  )}
                  {items
                    .slice(
                      0,
                      mode === "month"
                        ? 3
                        : mode === "week"
                          ? 12
                          : items.length,
                    )
                    .map((it) => (
                      <button
                        key={`${it.sourceType}:${it.sourceId}:${it.occurrenceKey}`}
                        className="c-cal-item"
                        data-tone={toneOf(it)}
                        data-done={it.done}
                        onClick={() => setItemDetail(it)}
                        draggable={!!canMove(it)}
                        onDragStart={(e) =>
                          e.dataTransfer.setData(
                            "text/calendar-item",
                            `${it.sourceType}:${it.sourceId}:${it.occurrenceKey}`,
                          )
                        }
                        title={`${kindLabels[it.kind]} · ${it.title ?? "Ocupação"} · abrir detalhes`}
                      >
                        {(it.kind === "deadline" || it.kind === "execution") && (
                          <span className="c-tag" data-tone={it.kind === "deadline" ? "gold" : "violet"} style={{ marginRight: 4, padding: "1px 4px" }} data-testid="cal-kind-tag">
                            {it.kind === "deadline" ? "Prazo" : "Planejado"}
                          </span>
                        )}
                        {it.time && (
                          <span className="c-mono">
                            {it.time.slice(0, 5)} ·{" "}
                          </span>
                        )}
                        {it.title ?? "Ocupação"}{" "}
                        {it.minutes !== null && (
                          <span> · {fmtMinutes(it.minutes)}</span>
                        )}
                      </button>
                    ))}
                  {((mode === "month" && items.length > 3) ||
                    (mode === "week" && items.length > 12)) && (
                    <button
                      className="c-secondary c-sm"
                      onClick={() => {
                        setAnchor(d);
                        setMode("day");
                      }}
                    >
                      Ver todos os {items.length} itens
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {conflicts.length > 0 && (
        <section className="c-section">
          <div className="c-card c-pad" data-testid="card-calendar-conflicts">
            <div className="c-panel-title" style={{ marginBottom: 8 }}>
              <div className="c-panel-heading">
                <AlertTriangle size={14} color="var(--gold)" />
                <h3>Conflitos detectados no período</h3>
              </div>
              <span className="c-panel-sub">{conflicts.length}</span>
            </div>
            <div className="c-list">
              {conflicts.slice(0, 10).map((c, idx) => (
                <div className="c-item" key={`${c.date}-${c.a}-${c.b}-${idx}`}>
                  <span
                    className="c-tone-dot"
                    data-tone={c.kind === "fixed_conflict" ? "rose" : "gold"}
                  />
                  <div className="c-item-main">
                    <div className="c-item-title">
                      {fmtDate(c.date)} · {fmtClock(c.start)}–{fmtClock(c.end)}
                    </div>
                    <div className="c-item-sub">
                      {c.kind === "fixed_conflict"
                        ? "Conflito entre horários fixos"
                        : "Sobreposição flexível"}
                      {c.foreign
                        ? " · envolve tempo ocupado do outro âmbito"
                        : ""}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="c-section">
        <div className="c-panel-title">
          <div className="c-panel-heading">
            <h2>Compromissos no período</h2>
            <span className="c-panel-sub">{filteredEvents.length}</span>
          </div>
          {events.length > 5 && (
            <div className="c-search" style={{ maxWidth: 260 }}>
              <Search size={13} />
              <input
                aria-label="Filtrar compromissos"
                value={eventQuery}
                onChange={(e) => setEventQuery(e.target.value)}
                placeholder="Filtrar compromissos..."
              />
            </div>
          )}
        </div>
        {pagedEvents.length === 0 ? (
          <p style={{ color: "var(--muted-c)", fontSize: 13 }}>
            Nenhum compromisso independente neste período.
          </p>
        ) : (
          <>
            <div className="c-list">
              {pagedEvents.map((e) => (
                <div
                  className="c-item"
                  key={e.id}
                  data-testid={`row-event-${e.id}`}
                >
                  <span className="c-tone-dot" data-tone="sky" />
                  <div className="c-item-main">
                    <div className="c-item-title">{e.title}</div>
                    <div className="c-item-sub">
                      {parseDate(e.startDate).toLocaleDateString("pt-BR", {
                        weekday: "short",
                        day: "2-digit",
                        month: "short",
                      })}
                      {e.endDate !== e.startDate
                        ? ` – ${fmtDate(e.endDate)}`
                        : ""}
                      {" · "}
                      {e.allDay
                        ? "Dia inteiro"
                        : `${e.startTime?.slice(0, 5)}–${e.endTime?.slice(0, 5)}`}
                      {" · "}
                      {natureLabels[e.nature]}
                      {e.recurrence !== "none" ? (
                        <>
                          {" "}
                          · <Repeat
                            size={10}
                            style={{ display: "inline" }}
                          />{" "}
                          {recurrenceLabels[e.recurrence]}
                        </>
                      ) : null}
                      {e.location ? (
                        <>
                          {" "}
                          · <MapPin
                            size={10}
                            style={{ display: "inline" }}
                          />{" "}
                          {e.location}
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="c-item-actions">
                    <button
                      className="c-secondary c-sm"
                      onClick={() => openEdit(e)}
                      aria-label="Editar compromisso"
                      data-testid={`button-edit-event-${e.id}`}
                    >
                      <Pencil size={11} /> Editar
                    </button>
                    <button
                      className="c-secondary c-sm c-danger"
                      onClick={() =>
                        void run(
                          {
                            type: "calendarEvent.delete",
                            scope,
                            eventId: e.id,
                            expectedVersion: e.version,
                          },
                          "Compromisso removido.",
                        )
                      }
                      aria-label="Remover"
                      data-testid={`button-delete-event-${e.id}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {totalEventPages > 1 && (
              <div
                className="c-toolbar"
                style={{ marginTop: 10, justifyContent: "flex-end" }}
              >
                <span className="c-panel-sub">
                  Página {eventPage + 1} de {totalEventPages}
                </span>
                <button
                  className="c-secondary c-sm"
                  disabled={eventPage === 0}
                  onClick={() => setEventPage((p) => p - 1)}
                >
                  Anterior
                </button>
                <button
                  className="c-secondary c-sm"
                  disabled={eventPage + 1 >= totalEventPages}
                  onClick={() => setEventPage((p) => p + 1)}
                >
                  Próxima
                </button>
              </div>
            )}
          </>
        )}
        <div className="c-sync">
          <span className="c-tone-dot" data-tone="sky" /> Compromisso{" "}
          <span className="c-tone-dot" data-tone="gold" /> Prazo{" "}
          <span className="c-tone-dot" data-tone="mint" /> Foco{" "}
          <span className="c-tone-dot" data-tone="violet" /> Estudo e execução ·{" "}
          {fmtMinutes(plannedMinutesInRange)} planejados no período
        </div>
      </section>

      <Modal
        open={open}
        onClose={() => {
          if (!pending) {
            setOpen(false);
            setEditing(null);
          }
        }}
        kicker={`Compromisso · ${scope}`}
        title={editing ? "Editar compromisso" : "Novo compromisso"}
        footer={
          <>
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => {
                setOpen(false);
                setEditing(null);
              }}
            >
              Cancelar
            </button>
          </>
        }
      >
        <fieldset
          disabled={pending}
          style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
        >
          <Field label="Título *">
            <input
              className="c-input"
              autoFocus
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              placeholder="Reunião, consulta, aula..."
              data-testid="input-event-title"
            />
          </Field>
          <div className="c-row">
            <Field label="Data início">
              <DatePicker
                value={f.startDate}
                onChange={(v) =>
                  setF({
                    ...f,
                    startDate: v,
                    endDate: f.endDate < v ? v : f.endDate,
                  })
                }
                clearable={false}
                testId="input-event-date"
              />
            </Field>
            <Field label="Data fim">
              <DatePicker
                value={f.endDate}
                onChange={(v) => setF({ ...f, endDate: v })}
                clearable={false}
                testId="input-event-end-date"
              />
            </Field>
          </div>
          <Checkbox
            checked={f.allDay}
            onChange={(v) => setF({ ...f, allDay: v })}
            label="Dia inteiro"
            testId="checkbox-event-allday"
          />
          {!f.allDay && (
            <div className="c-row">
              <Field label="Início">
                <TimePicker
                  value={f.start}
                  onChange={(v) => setF({ ...f, start: v })}
                  clearable={false}
                  testId="input-event-start"
                />
              </Field>
              <Field label="Fim">
                <TimePicker
                  value={f.end}
                  onChange={(v) => setF({ ...f, end: v })}
                  clearable={false}
                  testId="input-event-end"
                />
              </Field>
            </div>
          )}
          <div className="c-row3">
            <Field label="Natureza">
              <DarkSelect
                value={f.nature}
                onChange={(v) => setF({ ...f, nature: v as CalendarNature })}
                options={[
                  { value: "fixed", label: "Fixo" },
                  { value: "flexible", label: "Flexível" },
                ]}
                testId="select-event-nature"
              />
            </Field>
            <Field label="Recorrência">
              <DarkSelect
                value={f.recurrence}
                onChange={(v) =>
                  setF({ ...f, recurrence: v as CalendarRecurrence })
                }
                options={[
                  { value: "none", label: "Não repete" },
                  { value: "daily", label: "Diário" },
                  { value: "weekly", label: "Semanal" },
                  { value: "monthly", label: "Mensal" },
                  { value: "yearly", label: "Anual" },
                ]}
                testId="select-event-recurrence"
              />
            </Field>
            {f.recurrence !== "none" && (
              <Field label="Repetir até">
                <DatePicker
                  value={f.recurrenceUntil}
                  onChange={(v) => setF({ ...f, recurrenceUntil: v })}
                  testId="input-event-recurrence-until"
                />
              </Field>
            )}
          </div>
          <Field label="Local">
            <input
              className="c-input"
              value={f.location}
              onChange={(e) => setF({ ...f, location: e.target.value })}
              data-testid="input-event-location"
            />
          </Field>
          <Field label="Descrição">
            <textarea
              className="c-input"
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
              placeholder="Pauta, link ou observações..."
              data-testid="input-event-description"
            />
          </Field>
          {editing?.nature === "fixed" && (
            <Checkbox
              label="Autorizo revisar este compromisso fixo"
              checked={allowFixed}
              onChange={setAllowFixed}
            />
          )}
          {editing?.recurrence !== "none" && editing && (
            <Checkbox
              label="Autorizo alterar a série recorrente inteira"
              checked={allowSeries}
              onChange={setAllowSeries}
            />
          )}
          <CalendarChangeReview
            change={{
              kind: "event",
              command: eventCommand,
              allowFixedChange: allowFixed,
              allowSeriesChange: allowSeries,
            }}
            valid={!!f.title.trim()}
            onApplied={() => {
              setOpen(false);
              setEditing(null);
              setF(blankForm());
            }}
          />
        </fieldset>
      </Modal>
      {itemDetail && (
        <Modal
          open
          title={itemDetail.title ?? "Detalhes do calendário"}
          kicker={`${kindLabels[itemDetail.kind]} · ${scope}`}
          onClose={() => setItemDetail(null)}
        >
          <p>
            {fmtDate(itemDetail.date)} · {itemDetail.time ?? "sem horário"} ·{" "}
            {itemDetail.minutes === null
              ? "duração não informada"
              : fmtMinutes(itemDetail.minutes)}
          </p>
          <p>
            {itemDetail.done
              ? "Realizado"
              : itemDetail.projected
                ? "Ocorrência prevista"
                : "Planejado"}{" "}
            ·{" "}
            {itemDetail.sourceType === "task" && itemDetail.kind === "deadline"
              ? "Prazo da tarefa; não é bloco de execução."
              : itemDetail.nature === "fixed"
                ? "Compromisso fixo protegido."
                : ""}
          </p>
          <div className="c-toolbar">
            {taskOf(itemDetail) && (
              <>
                <Link
                  className="c-secondary"
                  href={`/tarefas?id=${taskOf(itemDetail)!.id}`}
                >
                  Abrir prontuário
                </Link>
                <Link
                  className="c-secondary"
                  href={`/tratamento?id=${taskOf(itemDetail)!.id}`}
                >
                  Iniciar tratamento
                </Link>
                <Link
                  className="c-secondary"
                  href={`/foco?tarefa=${taskOf(itemDetail)!.id}`}
                >
                  Iniciar foco
                </Link>
              </>
            )}
            {itemDetail.sourceType === "calendar_event" && (
              <button
                className="c-secondary"
                onClick={() => {
                  const event = events.find(
                    (e) => e.id === itemDetail.sourceId,
                  );
                  setItemDetail(null);
                  if (event) openEdit(event);
                }}
              >
                Revisar compromisso
              </button>
            )}
            {itemDetail.sourceType === "task" &&
              itemDetail.kind === "execution" &&
              taskOf(itemDetail) && (
                <button
                  className="c-primary"
                  disabled={!canMove(itemDetail)}
                  onClick={() => {
                    setTaskPlan({ task: taskOf(itemDetail)! });
                    setItemDetail(null);
                  }}
                >
                  Mover ou ajustar duração
                </button>
              )}
            {itemDetail.sourceType === "study_block" && (
              <>
                <Link className="c-secondary" href="/estudos">
                  Abrir atividade de estudo
                </Link>
                <button
                  className="c-primary"
                  disabled={
                    blocks.data?.find((b) => b.id === itemDetail.sourceId)
                      ?.category === "fixed"
                  }
                  onClick={() => {
                    setStudyPlan(itemDetail.sourceId);
                    setItemDetail(null);
                  }}
                >
                  Reagendar bloco de estudo
                </button>
              </>
            )}
            {itemDetail.sourceType === "finance_obligation" && (
              <Link
                className="c-secondary"
                href={`/financeiro?id=${itemDetail.sourceId}`}
              >
                Abrir obrigação
              </Link>
            )}
          </div>
        </Modal>
      )}
      {taskPlan && (
        <CalendarTaskPlan
          task={taskPlan.task}
          date={taskPlan.date}
          onClose={() => setTaskPlan(null)}
        />
      )}
      {studyPlan && (
        <CalendarStudyPlan
          blockId={studyPlan}
          today={today}
          onClose={() => setStudyPlan(null)}
        />
      )}
    </>
  );
}
