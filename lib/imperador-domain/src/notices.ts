// G1 — regras puras dos avisos: comandos, janela de silêncio, descanso e gatilhos idempotentes.
import type {
  CalendarItem,
  NoticeCommand,
  NoticeKind,
  NoticeSettings,
  Notice,
  Scope,
} from "@imperador/contracts";
import { DomainError } from "./index";
import { addCivilDays, civilTimeInTimeZone } from "./time";

export const noticeKinds: readonly NoticeKind[] = [
  "automation",
  "treatment_pending",
  "task_blocked",
  "source_changed",
  "followup_due",
  "event_due",
  "study_due",
  "calendar_conflict",
  "task_due",
  "milestone_due",
  "finance_due",
  "routine_today",
  "review_due",
  "document_due",
];
export const noticeKindLabels: Record<NoticeKind, string> = {
  automation: "Automações autorizadas",
  treatment_pending: "Tratamento diário pendente",
  task_blocked: "Dependências pendentes",
  source_changed: "Alteração após tratamento",
  followup_due: "Acompanhamentos",
  event_due: "Compromissos",
  study_due: "Estudos planejados",
  calendar_conflict: "Conflitos de horários",
  task_due: "Prazos de tarefas",
  milestone_due: "Marcos de projetos",
  finance_due: "Títulos a vencer",
  routine_today: "Rotina do dia",
  review_due: "Revisões devidas",
  document_due: "Documentos (vencimento, pendência, revisão)",
};
export const noticeCommandTypes = [
  "notice.snooze",
  "notice.dismiss",
  "noticeSettings.save",
] as const;
export const emptyNoticeSettings = (): NoticeSettings => ({
  quietStart: null,
  quietEnd: null,
  mutedKinds: [],
});
/** Adiamento máximo: 30 dias. */
export const MAX_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

const invalid = (message: string): never => {
  throw new DomainError("VALIDATION_ERROR", message);
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function exact(raw: Record<string, unknown>, keys: readonly string[]) {
  for (const key of Object.keys(raw))
    if (!keys.includes(key)) invalid(`Campo não aceito: ${key}.`);
  for (const key of keys)
    if (!(key in raw)) invalid(`Campo obrigatório ausente: ${key}.`);
}
const scopeOf = (value: unknown): Scope =>
  value === "pessoal" || value === "profissional"
    ? value
    : invalid("Âmbito inválido.");
const idOf = (value: unknown) =>
  typeof value === "string" && UUID.test(value)
    ? value.toLowerCase()
    : invalid("Aviso inválido.");
const versionOf = (value: unknown, minimum = 1) =>
  Number.isInteger(value) &&
  (value as number) >= minimum &&
  (value as number) < 2_147_483_647
    ? (value as number)
    : invalid("Versão inválida.");

export function isNotice(value: { type: string }): value is NoticeCommand {
  return (noticeCommandTypes as readonly string[]).includes(value.type);
}
export function parseNoticeSettings(value: unknown): NoticeSettings {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("Preferências de avisos inválidas.");
  const raw = value as Record<string, unknown>;
  exact(raw, [
    "quietStart",
    "quietEnd",
    "mutedKinds",
    ...("deliveryMode" in raw ? ["deliveryMode"] : []),
    ...("digestTime" in raw ? ["digestTime"] : []),
  ]);
  const time = (input: unknown, label: string) =>
    input === null
      ? null
      : typeof input === "string" && TIME.test(input)
        ? input
        : invalid(`${label}: use hh:mm (24h).`);
  const quietStart = time(raw.quietStart, "Início do silêncio");
  const quietEnd = time(raw.quietEnd, "Fim do silêncio");
  if ((quietStart === null) !== (quietEnd === null))
    invalid(
      "Informe início e fim da janela de silêncio, ou deixe os dois vazios.",
    );
  if (quietStart !== null && quietStart === quietEnd)
    invalid("A janela de silêncio precisa ter duração.");
  if (
    !Array.isArray(raw.mutedKinds) ||
    raw.mutedKinds.length > noticeKinds.length
  )
    invalid("Tipos silenciados inválidos.");
  const muted = raw.mutedKinds as unknown[];
  for (const kind of muted)
    if (!noticeKinds.includes(kind as NoticeKind))
      invalid("Tipo de aviso desconhecido.");
  if (new Set(muted).size !== muted.length)
    invalid("Cada tipo aparece uma única vez.");
  if (
    raw.deliveryMode !== undefined &&
    !["individual", "daily_digest"].includes(String(raw.deliveryMode))
  )
    invalid("Escolha avisos individuais ou resumo diário.");
  if (
    raw.digestTime !== undefined &&
    (typeof raw.digestTime !== "string" || !TIME.test(raw.digestTime))
  )
    invalid("Hora do resumo: use hh:mm.");
  return {
    quietStart,
    quietEnd,
    mutedKinds: noticeKinds.filter((kind) => muted.includes(kind)),
    ...(raw.deliveryMode !== undefined
      ? { deliveryMode: raw.deliveryMode as "individual" | "daily_digest" }
      : {}),
    ...(raw.digestTime !== undefined
      ? { digestTime: raw.digestTime as string }
      : {}),
  };
}
export function parseNoticeCommand(value: unknown): NoticeCommand | null {
  if (
    !value ||
    typeof value !== "object" ||
    !isNotice(value as { type: string })
  )
    return null;
  const raw = value as Record<string, unknown>;
  const scope = scopeOf(raw.scope);
  if (raw.type === "noticeSettings.save") {
    exact(raw, [
      "type",
      "scope",
      "expectedVersion",
      "quietStart",
      "quietEnd",
      "mutedKinds",
      ...("deliveryMode" in raw ? ["deliveryMode"] : []),
      ...("digestTime" in raw ? ["digestTime"] : []),
    ]);
    const settings = parseNoticeSettings({
      quietStart: raw.quietStart,
      quietEnd: raw.quietEnd,
      mutedKinds: raw.mutedKinds,
      ...(raw.deliveryMode !== undefined
        ? { deliveryMode: raw.deliveryMode }
        : {}),
      ...(raw.digestTime !== undefined ? { digestTime: raw.digestTime } : {}),
    });
    return {
      type: "noticeSettings.save",
      scope,
      expectedVersion: versionOf(raw.expectedVersion, 0),
      ...settings,
    };
  }
  if (raw.type === "notice.snooze") {
    exact(raw, ["type", "scope", "id", "expectedVersion", "until"]);
    const until =
      typeof raw.until === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(
        raw.until,
      ) &&
      !Number.isNaN(Date.parse(raw.until))
        ? new Date(raw.until).toISOString()
        : invalid("Adiar até: informe data e hora com fuso (ISO 8601).");
    return {
      type: "notice.snooze",
      scope,
      id: idOf(raw.id),
      expectedVersion: versionOf(raw.expectedVersion),
      until,
    };
  }
  exact(raw, ["type", "scope", "id", "expectedVersion"]);
  return {
    type: "notice.dismiss",
    scope,
    id: idOf(raw.id),
    expectedVersion: versionOf(raw.expectedVersion),
  };
}

/** Hora civil (hh:mm) no fuso informado. */
export function civilClock(now: Date, timezone: string): string {
  return civilTimeInTimeZone(now, timezone);
}
/** Janela [início, fim) que pode atravessar a meia-noite (ex.: 22:00–07:00). */
export function inQuietWindow(
  clock: string,
  settings: Pick<NoticeSettings, "quietStart" | "quietEnd">,
): boolean {
  const { quietStart: start, quietEnd: end } = settings;
  if (!start || !end) return false;
  return start < end
    ? clock >= start && clock < end
    : clock >= start || clock < end;
}

/** Visível agora: ativo, sem adiamento vigente e de tipo não silenciado. */
export function noticeVisible(
  notice: Pick<Notice, "status" | "snoozedUntil" | "kind">,
  now: Date,
  muted: readonly NoticeKind[],
) {
  return (
    notice.status === "active" &&
    !muted.includes(notice.kind) &&
    (notice.snoozedUntil === null ||
      Date.parse(notice.snoozedUntil) <= now.getTime())
  );
}

export interface NoticeCandidate {
  kind: NoticeKind;
  triggerKey: string;
  title: string;
  body: string;
  sourceType: Notice["sourceType"];
  sourceId: string | null;
  link: string;
  occurrenceDate: string;
}
const dayLabel = (day: string) => day.split("-").reverse().join("/");
const addDay = addCivilDays;
/** Antecedência por tipo e retroativo (para não perder um gatilho se o servidor esteve parado). */
export const NOTICE_WINDOW = {
  lookbackDays: 3,
  taskLeadDays: 1,
  milestoneLeadDays: 1,
  financeLeadDays: 2,
} as const;

function relative(
  day: string,
  today: string,
  verb: { past: string; today: string; future: string },
) {
  if (day < today) return `${verb.past} em ${dayLabel(day)}`;
  if (day === today) return `${verb.today} hoje`;
  if (day === addDay(today, 1)) return `${verb.future} amanhã`;
  return `${verb.future} em ${dayLabel(day)}`;
}

/** BIB-07: janela de antecedência do vencimento/renovação de documentos. */
export const DOCUMENT_LEAD_DAYS = 30;
export interface DocumentNoticeRow {
  id: string;
  title: string;
  validUntil: string | null;
  documentState:
    "prepared" | "sent" | "received" | "accepted" | "rejected" | null;
  reviewState: "current" | "needs-review";
}
/**
 * Avisos de gestão documental a partir do estado REGISTRADO. Nunca afirmam envio, aceite ou validação
 * externos: só repetem o que há em evidência na referência.
 */
export function documentNoticeCandidates(input: {
  today: string;
  muted: readonly NoticeKind[];
  rows: readonly DocumentNoticeRow[];
}): NoticeCandidate[] {
  if (input.muted.includes("document_due")) return [];
  const { today } = input;
  const out: NoticeCandidate[] = [];
  const base = (row: DocumentNoticeRow) => ({
    kind: "document_due" as const,
    sourceType: "knowledge_reference" as const,
    sourceId: row.id,
    link: `/conhecimento/biblioteca/${row.id}`,
  });
  for (const row of input.rows) {
    if (row.validUntil && row.validUntil <= addDay(today, DOCUMENT_LEAD_DAYS))
      out.push({
        ...base(row),
        triggerKey: `document_due:${row.id}:${row.validUntil}:expiry`,
        title: `Documento: ${row.title}`,
        body: `Validade registrada ${relative(row.validUntil, today, { past: "venceu", today: "vence", future: "vence" })}. Verifique a renovação.`,
        occurrenceDate: row.validUntil < today ? today : row.validUntil,
      });
    if (row.documentState === "prepared" || row.documentState === "rejected")
      out.push({
        ...base(row),
        triggerKey: `document_due:${row.id}:pending:${row.documentState}`,
        title: `Documento pendente: ${row.title}`,
        body:
          row.documentState === "prepared"
            ? "Preparado, sem registro de envio."
            : "Registrado como recusado; avalie o ajuste ou novo envio.",
        occurrenceDate: today,
      });
    if (row.reviewState === "needs-review")
      out.push({
        ...base(row),
        triggerKey: `document_due:${row.id}:review`,
        title: `Revisão necessária: ${row.title}`,
        body: "Marcado como precisando de revisão.",
        occurrenceDate: today,
      });
  }
  return out;
}

/**
 * Gatilhos a partir da mesma projeção do calendário (uma verdade). Em dia de descanso só entram
 * prazos externos e títulos a vencer, que têm consequência fora daqui; o resto espera o próximo
 * dia útil pelo retroativo. Tipos silenciados não geram aviso.
 */
export function noticeCandidates(input: {
  scope: Scope;
  today: string;
  rest: boolean;
  muted: readonly NoticeKind[];
  calendar: readonly CalendarItem[];
  reviewsDue: number;
  includeOverdue?: boolean;
}): NoticeCandidate[] {
  const { today, rest } = input;
  const out: NoticeCandidate[] = [];
  const from = addDay(today, -NOTICE_WINDOW.lookbackDays);
  const allow = (kind: NoticeKind) => !input.muted.includes(kind);
  for (const item of input.calendar) {
    if (item.done || (!input.includeOverdue && item.date < from)) continue;
    if (
      item.kind === "deadline" &&
      item.sourceType === "task" &&
      allow("task_due")
    ) {
      if (item.date > addDay(today, NOTICE_WINDOW.taskLeadDays)) continue;
      if (rest && item.dueKind !== "external") continue;
      const title = item.title ?? "Tarefa";
      out.push({
        kind: "task_due",
        triggerKey: `task_due:${item.sourceId}:${item.date}`,
        title: `Prazo: ${title}`,
        body: `${item.dueKind === "external" ? "Prazo externo" : "Prazo"} ${relative(item.date, today, { past: "venceu", today: "vence", future: "vence" })}${item.time ? ` às ${item.time}` : ""}.`,
        sourceType: "task",
        sourceId: item.sourceId,
        link: `/tarefas/${item.sourceId}`,
        occurrenceDate: item.date,
      });
    } else if (item.kind === "milestone" && allow("milestone_due") && !rest) {
      if (item.date > addDay(today, NOTICE_WINDOW.milestoneLeadDays)) continue;
      out.push({
        kind: "milestone_due",
        triggerKey: `milestone_due:${item.sourceId}:${item.date}`,
        title: `Marco: ${item.title ?? "Marco do projeto"}`,
        body: `Data-alvo ${relative(item.date, today, { past: "passou", today: "é", future: "é" })}.`,
        sourceType: "milestone",
        sourceId: item.sourceId,
        link: `/marcos/${item.sourceId}`,
        occurrenceDate: item.date,
      });
    } else if (item.kind === "finance_due" && allow("finance_due")) {
      if (item.date > addDay(today, NOTICE_WINDOW.financeLeadDays)) continue;
      out.push({
        kind: "finance_due",
        triggerKey: `finance_due:${item.sourceId}:${item.date}`,
        title: `Título: ${item.title ?? "Título financeiro"}`,
        body: `Vencimento ${relative(item.date, today, { past: "passou", today: "é", future: "é" })}. Confira o valor em aberto no Financeiro.`,
        sourceType: "finance_obligation",
        sourceId: item.sourceId,
        link: `/financeiro/titulos/${item.sourceId}`,
        occurrenceDate: item.date,
      });
    }
  }
  if (!rest && allow("routine_today")) {
    const routines = input.calendar.filter(
      (item) => item.kind === "routine" && item.date === today && !item.done,
    );
    if (routines.length)
      out.push({
        kind: "routine_today",
        triggerKey: `routine_today:${today}`,
        title: "Rotina de hoje",
        body: `${routines.length} ${routines.length === 1 ? "ocorrência prevista" : "ocorrências previstas"} para hoje.`,
        sourceType: "routine",
        sourceId: null,
        link: `/rotina/hoje?data=${today}`,
        occurrenceDate: today,
      });
  }
  if (
    !rest &&
    input.scope === "pessoal" &&
    input.reviewsDue > 0 &&
    allow("review_due")
  )
    out.push({
      kind: "review_due",
      triggerKey: `review_due:${today}`,
      title: "Revisões devidas",
      body: `${input.reviewsDue} ${input.reviewsDue === 1 ? "revisão devida" : "revisões devidas"} até hoje.`,
      sourceType: "study_review",
      sourceId: null,
      link: "/estudos/revisoes",
      occurrenceDate: today,
    });
  return out;
}
