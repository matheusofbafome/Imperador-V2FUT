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
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/imperador-design-system/components/ui/card";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
import { cn } from "@workspace/imperador-design-system/lib/utils";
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
import {
  addDays,
  fmtCount,
  fmtDate,
  fmtMinutes,
  fmtMonth,
  isoDate,
  parseDate,
} from "@/lib/v1-api";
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
  ToneBadge,
  toneDotClasses,
  type Tone,
} from "@/components/kit";

const toneOf = (it: CalendarItem): Tone =>
  it.kind === "event"
    ? "sky"
    : it.kind === "deadline"
      ? "gold"
      : it.kind === "focus"
        ? "mint"
        : it.kind === "finance_due"
          ? "rose"
          : "violet";

const chipToneClasses: Record<Tone, string> = {
  sky: "border-chart-4/40 bg-chart-4/10 text-foreground hover:border-chart-4/70",
  gold: "border-chart-3/40 bg-chart-3/10 text-foreground hover:border-chart-3/70",
  mint: "border-chart-2/40 bg-chart-2/10 text-foreground hover:border-chart-2/70",
  rose: "border-destructive/40 bg-destructive/10 text-foreground hover:border-destructive/70",
  violet: "border-primary/40 bg-primary/10 text-foreground hover:border-primary/70",
  neutral: "border-border bg-muted/40 text-foreground hover:border-border",
};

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
      ? `${fmtDate(isoDate(from), { day: "2-digit", month: "short" })} – ${fmtDate(isoDate(to), { day: "2-digit", month: "short", year: "numeric" })}`
      : fmtMonth(isoDate(anchor).slice(0, 7));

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

  const plannedMinutesInRange = (q.data?.items ?? [])
    .filter((i) => !i.done && i.minutes != null)
    .reduce((s, i) => s + (i.minutes ?? 0), 0);

  return (
    <div className="space-y-5">
      <PageHead
        kicker="Ambiente · Calendário"
        title="Calendário"
        sub="Prazos, execuções, estudo e compromissos em uma única linha do tempo."
      >
        <Button
          type="button"
          size="sm"
          className="h-9"
          onClick={() => openCreate()}
          data-testid="button-new-event"
        >
          <Plus className="h-3.5 w-3.5" />
          Novo compromisso
        </Button>
      </PageHead>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-1">
          {(
            [
              ["day", "Dia", undefined],
              ["week", "Semana", "button-mode-week"],
              ["month", "Mês", "button-mode-month"],
              ["agenda", "Agenda", undefined],
            ] as const
          ).map(([key, label, testId]) => (
            <Button
              key={key}
              type="button"
              variant={mode === key ? "secondary" : "ghost"}
              size="sm"
              className={cn(
                "h-7 px-3 text-xs",
                mode === key && "bg-card text-foreground shadow-xs",
              )}
              data-active={mode === key}
              onClick={() => setMode(key)}
              data-testid={testId}
            >
              {label}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => shift(-1)}
            aria-label="Anterior"
            data-testid="button-prev"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-3 text-xs"
            onClick={() => setAnchor(new Date())}
            data-testid="button-today"
          >
            Hoje
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => shift(1)}
            aria-label="Próximo"
            data-testid="button-next"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <strong
          className="text-sm font-semibold capitalize text-foreground"
          data-testid="text-calendar-range"
        >
          {title}
        </strong>

        <div className="flex-1" />

        {conflicts.length > 0 && (
          <ToneBadge tone="gold" className="h-6 px-2.5">
            <AlertTriangle className="mr-1 h-3 w-3" />
            <span data-testid="badge-calendar-conflicts">
              {fmtCount(conflicts.length, "conflito", "conflitos")}
            </span>
          </ToneBadge>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
              ...Object.entries(kindLabels).map(([value, label]) => ({
                value,
                label,
              })),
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

      <p className="text-xs leading-relaxed text-muted-foreground">
        Arraste um item flexível para outro dia ou abra seus detalhes para mover
        e ajustar a duração com prévia. Itens fixos e prazos não são
        arrastáveis.
      </p>
      {(mode === "month" || mode === "week") && (
        <p
          id="calendar-scroll-hint"
          data-testid="calendar-scroll-hint"
          className="mb-2 flex items-center justify-end gap-1 text-label text-muted-foreground"
        >
          <span>
            Use as setas esquerda e direita ou deslize horizontalmente para ver
            os demais dias.
          </span>
          <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
        </p>
      )}

      {q.isLoading ? (
        <Skeleton rows={2} h={140} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div
          role={mode === "month" || mode === "week" ? "region" : undefined}
          aria-label={
            mode === "month"
              ? "Calendário mensal, grade com rolagem horizontal"
              : mode === "week"
                ? "Calendário semanal, grade com rolagem horizontal"
                : undefined
          }
          aria-describedby={
            mode === "month" || mode === "week"
              ? "calendar-scroll-hint"
              : undefined
          }
          tabIndex={mode === "month" || mode === "week" ? 0 : undefined}
          onFocusCapture={(event) => {
            if (
              (mode === "month" || mode === "week") &&
              event.target !== event.currentTarget &&
              event.target instanceof HTMLElement
            ) {
              event.target.scrollIntoView({
                block: "nearest",
                inline: "nearest",
              });
            }
          }}
          onKeyDown={(event) => {
            if (
              (mode === "month" || mode === "week") &&
              (event.key === "ArrowLeft" || event.key === "ArrowRight")
            ) {
              event.preventDefault();
              event.currentTarget.scrollLeft +=
                (event.key === "ArrowRight" ? 1 : -1) *
                event.currentTarget.clientWidth *
                0.75;
            }
          }}
          className={cn(
            (mode === "month" || mode === "week") &&
              "overflow-x-auto pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          )}
          data-testid="calendar-grid-scroll"
        >
          <div className={cn(mode === "month" ? "min-w-[740px]" : mode === "week" ? "min-w-[820px]" : "w-full")}>
            {mode === "month" && (
              <div className="mb-2 grid grid-cols-7 gap-2">
                {weekdays.map((w) => (
                  <div
                    key={w}
                    className="text-center font-mono text-label font-medium uppercase tracking-label text-muted-foreground"
                  >
                    {w}
                  </div>
                ))}
              </div>
            )}

            <div
              className={cn(
                "grid gap-2",
                mode === "month" || mode === "week"
                  ? "grid-cols-7"
                  : "grid-cols-1",
              )}
            >
              {days.map((d) => {
                const key = isoDate(d);
                const items = filteredItems
                  .filter((i) => i.date === key)
                  .sort((a, b) =>
                    (a.time ?? "99").localeCompare(b.time ?? "99"),
                  );
                const isToday = key === today;
                const isMuted =
                  mode === "month" && d.getMonth() !== anchor.getMonth();

                return (
                  <div
                    key={key}
                    role="group"
                    aria-label={fmtDate(isoDate(d), {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                    data-today={isToday}
                    data-muted={isMuted}
                    data-testid={`cell-day-${key}`}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOnDate(
                        e.dataTransfer.getData("text/calendar-item"),
                        key,
                      );
                    }}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl border p-2.5 transition-colors",
                      mode === "month" && "min-h-[132px]",
                      mode === "week" && "min-h-[260px]",
                      isToday
                        ? "border-primary/60 bg-primary/8"
                        : isMuted
                          ? "border-border/60 bg-muted/20 opacity-50"
                          : "border-border bg-card",
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      {mode !== "month" && (
                        <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                          {weekdays[(d.getDay() + 6) % 7]}
                        </span>
                      )}
                      <span
                        className={cn(
                          "inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 font-mono text-xs font-semibold tabular-nums",
                          isToday
                            ? "bg-primary text-primary-foreground"
                            : "text-foreground",
                        )}
                      >
                        {d.getDate()}
                      </span>
                      {mode === "agenda" && (
                        <span className="text-xs text-muted-foreground">
                          {fmtDate(isoDate(d), { month: "short" })}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="ml-auto h-6 w-6 text-muted-foreground hover:text-foreground"
                        aria-label={`Criar compromisso em ${key}`}
                        onClick={() => openCreate(key)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    {mode === "day" && (
                      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-12">
                        {Array.from({ length: 24 }, (_, h) => (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-1.5 font-mono text-label tabular-nums"
                            key={h}
                            onClick={() =>
                              openCreate(
                                key,
                                `${String(h).padStart(2, "0")}:00`,
                              )
                            }
                          >
                            {String(h).padStart(2, "0")}:00
                          </Button>
                        ))}
                      </div>
                    )}

                    <div className="grid gap-1.5">
                      {items
                        .slice(
                          0,
                          mode === "month"
                            ? 3
                            : mode === "week"
                              ? 12
                              : items.length,
                        )
                        .map((it) => {
                          const tone = toneOf(it);
                          const movable = !!canMove(it);
                          return (
                            <button
                              type="button"
                              key={`${it.sourceType}:${it.sourceId}:${it.occurrenceKey}`}
                              data-tone={tone}
                              data-done={it.done}
                              onClick={() => setItemDetail(it)}
                              draggable={movable}
                              onDragStart={(e) =>
                                e.dataTransfer.setData(
                                  "text/calendar-item",
                                  `${it.sourceType}:${it.sourceId}:${it.occurrenceKey}`,
                                )
                              }
                              title={`${kindLabels[it.kind]} · ${it.title ?? "Ocupação"} · abrir detalhes`}
                              className={cn(
                                "w-full rounded-lg border px-2 py-1.5 text-left text-xs leading-snug break-words transition-colors",
                                chipToneClasses[tone],
                                movable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                                it.done && "line-through opacity-55",
                              )}
                            >
                              {(it.kind === "deadline" ||
                                it.kind === "execution") && (
                                <span
                                  className={cn(
                                    "mr-1.5 inline-block rounded px-1 py-0.5 font-mono text-meta font-medium",
                                    it.kind === "deadline"
                                    ? "bg-chart-3/20 text-foreground"
                                    : "bg-primary/20 text-foreground",
                                  )}
                                  data-testid="cal-kind-tag"
                                >
                                  {it.kind === "deadline" ? "Prazo" : "Planejado"}
                                </span>
                              )}
                              {it.time && (
                                <span className="font-mono text-label tabular-nums text-muted-foreground">
                                  {it.time.slice(0, 5)} ·{" "}
                                </span>
                              )}
                              <span className="font-medium">
                                {it.title ?? "Ocupação"}
                              </span>
                              {it.minutes !== null && (
                                <span className="font-mono text-label tabular-nums text-muted-foreground">
                                  {" "}
                                  · {fmtMinutes(it.minutes)}
                                </span>
                              )}
                            </button>
                          );
                        })}

                      {((mode === "month" && items.length > 3) ||
                        (mode === "week" && items.length > 12)) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 w-full text-label"
                          onClick={() => {
                            setAnchor(d);
                            setMode("day");
                          }}
                        >
                          Ver todos os {fmtCount(items.length, "item", "itens")}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {conflicts.length > 0 && (
        <Card data-testid="card-calendar-conflicts">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="h-4 w-4 text-chart-3" />
              Conflitos detectados no período
            </CardTitle>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {conflicts.length}
            </span>
          </CardHeader>
          <CardContent className="grid gap-2">
            {conflicts.slice(0, 10).map((c, idx) => (
              <div
                className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/20 p-3"
                key={`${c.date}-${c.a}-${c.b}-${idx}`}
              >
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    c.kind === "fixed_conflict" ? "bg-destructive" : "bg-chart-3",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-xs font-semibold tabular-nums text-foreground">
                    {fmtDate(c.date)} · {fmtClock(c.start)}–{fmtClock(c.end)}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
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
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-4">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base font-semibold">
              Compromissos no período
            </CardTitle>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {filteredEvents.length}
            </span>
          </div>
          {events.length > 5 && (
            <div className="relative w-full max-w-[260px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-8 pl-8 text-xs"
                aria-label="Filtrar compromissos"
                value={eventQuery}
                onChange={(e) => setEventQuery(e.target.value)}
                placeholder="Filtrar compromissos..."
              />
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {pagedEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum compromisso independente neste período.
            </p>
          ) : (
            <>
              <div className="grid gap-2">
                {pagedEvents.map((e) => (
                  <div
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/20 p-3"
                    key={e.id}
                    data-testid={`row-event-${e.id}`}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full bg-chart-4" />
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-medium text-foreground">
                        {e.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          {fmtDate(e.startDate, {
                            weekday: "short",
                            day: "2-digit",
                            month: "short",
                          })}
                          {e.endDate !== e.startDate
                            ? ` – ${fmtDate(e.endDate)}`
                            : ""}
                        </span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">
                          {e.allDay
                            ? "Dia inteiro"
                            : `${e.startTime?.slice(0, 5)}–${e.endTime?.slice(0, 5)}`}
                        </span>
                        <span>·</span>
                        <span>{natureLabels[e.nature]}</span>
                        {e.recurrence !== "none" && (
                          <span className="inline-flex items-center gap-1">
                            · <Repeat className="h-3 w-3" />{" "}
                            {recurrenceLabels[e.recurrence]}
                          </span>
                        )}
                        {e.location && (
                          <span className="inline-flex items-center gap-1">
                            · <MapPin className="h-3 w-3" /> {e.location}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={() => openEdit(e)}
                        aria-label="Editar compromisso"
                        data-testid={`button-edit-event-${e.id}`}
                      >
                        <Pencil className="h-3 w-3" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:text-destructive"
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
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {totalEventPages > 1 && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    Página {eventPage + 1} de {totalEventPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={eventPage === 0}
                    onClick={() => setEventPage((p) => p - 1)}
                  >
                    Anterior
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={eventPage + 1 >= totalEventPages}
                    onClick={() => setEventPage((p) => p + 1)}
                  >
                    Próxima
                  </Button>
                </div>
              )}
            </>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("h-2 w-2 rounded-full", toneDotClasses.sky)} />
              Compromisso
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("h-2 w-2 rounded-full", toneDotClasses.gold)} />
              Prazo
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("h-2 w-2 rounded-full", toneDotClasses.mint)} />
              Foco
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("h-2 w-2 rounded-full", toneDotClasses.violet)} />
              Estudo e execução
            </span>
            <span className="font-mono tabular-nums text-foreground">
              · {fmtMinutes(plannedMinutesInRange)} planejados no período
            </span>
          </div>
        </CardContent>
      </Card>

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
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setOpen(false);
                setEditing(null);
              }}
            >
              Cancelar
            </Button>
          </>
        }
      >
        <fieldset
          disabled={pending}
          className="m-0 grid min-w-0 gap-3.5 border-0 p-0"
        >
          <Field label="Título *">
            <Input
              autoFocus
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              placeholder="Reunião, consulta, aula..."
              data-testid="input-event-title"
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
            <Input
              value={f.location}
              onChange={(e) => setF({ ...f, location: e.target.value })}
              data-testid="input-event-location"
            />
          </Field>
          <Field label="Descrição">
            <Textarea
              rows={3}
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
            actionsInFooter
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
          <div className="space-y-2 text-sm">
            <p className="font-mono text-xs tabular-nums text-foreground">
              {fmtDate(itemDetail.date)} · {itemDetail.time ?? "sem horário"} ·{" "}
              {itemDetail.minutes === null
                ? "duração não informada"
                : fmtMinutes(itemDetail.minutes)}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {itemDetail.done
                ? "Realizado"
                : itemDetail.projected
                  ? "Ocorrência prevista"
                  : "Planejado"}
              {itemDetail.sourceType === "task" &&
              itemDetail.kind === "deadline"
                ? " · Prazo da tarefa; não é bloco de execução."
                : itemDetail.nature === "fixed"
                  ? " · Compromisso fixo protegido."
                  : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            {taskOf(itemDetail) && (
              <>
                <Button variant="outline" size="sm" className="h-9" asChild>
                  <Link href={`/tarefas?id=${taskOf(itemDetail)!.id}`}>
                    Abrir prontuário
                  </Link>
                </Button>
                <Button variant="outline" size="sm" className="h-9" asChild>
                  <Link href={`/tratamento?id=${taskOf(itemDetail)!.id}`}>
                    Iniciar tratamento
                  </Link>
                </Button>
                <Button variant="outline" size="sm" className="h-9" asChild>
                  <Link href={`/foco?tarefa=${taskOf(itemDetail)!.id}`}>
                    Iniciar foco
                  </Link>
                </Button>
              </>
            )}
            {itemDetail.sourceType === "calendar_event" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => {
                  const event = events.find(
                    (e) => e.id === itemDetail.sourceId,
                  );
                  setItemDetail(null);
                  if (event) openEdit(event);
                }}
              >
                Revisar compromisso
              </Button>
            )}
            {itemDetail.sourceType === "task" &&
              itemDetail.kind === "execution" &&
              taskOf(itemDetail) && (
                <Button
                  type="button"
                  size="sm"
                  className="h-9"
                  disabled={!canMove(itemDetail)}
                  onClick={() => {
                    setTaskPlan({ task: taskOf(itemDetail)! });
                    setItemDetail(null);
                  }}
                >
                  Mover ou ajustar duração
                </Button>
              )}
            {itemDetail.sourceType === "study_block" && (
              <>
                <Button variant="outline" size="sm" className="h-9" asChild>
                  <Link href="/estudos">Abrir atividade de estudo</Link>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-9"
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
                </Button>
              </>
            )}
            {itemDetail.sourceType === "finance_obligation" && (
              <Button variant="outline" size="sm" className="h-9" asChild>
                <Link href={`/financeiro?id=${itemDetail.sourceId}`}>
                  Abrir obrigação
                </Link>
              </Button>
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
    </div>
  );
}
