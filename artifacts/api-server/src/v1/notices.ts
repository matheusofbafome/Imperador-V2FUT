// G1 — agendador e caixa de avisos. Gera avisos persistidos com o navegador fechado, enquanto o
// servidor roda (tick de server.ts) ou numa rota de Cron (G7) — as duas chamam runScheduledWork.
// Sem envio externo (e-mail/push): canais externos ficam para uma etapa futura.
import { randomUUID } from "node:crypto";
import type {
  DomainEvent,
  Notice,
  NoticeCommand,
  NoticeKind,
  NoticeList,
  NoticeRunResult,
  NoticeSettings,
  OperationSource,
  Scope,
  StoredNoticeSettings,
} from "@imperador/contracts";
import {
  DomainError,
  MAX_SNOOZE_MS,
  addDays,
  civilClock,
  civilDay,
  civilDateTimeToUtcInstant,
  emptyNoticeSettings,
  inQuietWindow,
  isPolicyRestDay,
  noticeKinds,
  noticeVisible,
  record,
} from "@imperador/domain";
import { loadPolicy } from "./day-plan";
import { effectiveTimeZoneName } from "./timezone";
import { iso, type Queryable } from "./read-model";
import { civil } from "./studies-storage";
import type { Store } from "./store";
import { automationNoticeIsCurrent, runAutomations } from "./automations";
import { collectNoticeContext, type ContextualNotice } from "./notice-context";
import { canonicalJson, integer } from "@imperador/domain";
import type { NoticeContext } from "@imperador/contracts";

type Row = Record<string, unknown>;
const noticeFamily = (
  n: Pick<Notice, "kind" | "sourceType" | "sourceId" | "triggerKey">,
) =>
  `${n.triggerKey.startsWith("task_context:") ? "task_context" : n.kind}:${n.sourceType}:${n.sourceId ?? "aggregate"}`;
const futureSnooze = (n: Pick<Notice, "status" | "snoozedUntil">, now: Date) =>
  n.status === "active" &&
  n.snoozedUntil !== null &&
  Date.parse(n.snoozedUntil) > now.getTime();
function currentCandidate(
  n: Notice,
  candidates: Map<string, ContextualNotice>,
  now: Date,
) {
  return (
    candidates.get(n.triggerKey) ??
    (futureSnooze(n, now)
      ? [...candidates.values()].find(
          (c) => noticeFamily(c) === noticeFamily(n),
        )
      : undefined)
  );
}

function noticeOf(row: Row): Notice {
  return {
    id: row.id as string,
    scope: row.scope as Scope,
    kind: row.kind as NoticeKind,
    triggerKey: row.trigger_key as string,
    title: row.title as string,
    body: row.body as string,
    sourceType: row.source_type as Notice["sourceType"],
    sourceId: (row.source_id as string | null) ?? null,
    link: row.link as string,
    occurrenceDate: civil(row.occurrence_date)!,
    status: row.status as Notice["status"],
    snoozedUntil: row.snoozed_until
      ? iso(row.snoozed_until as string | Date)
      : null,
    version: row.version as number,
    generatedAt: iso(row.generated_at as string | Date),
    updatedAt: iso(row.updated_at as string | Date),
    priority: (row.context as NoticeContext)?.priority ?? "normal",
    reasons: (row.context as NoticeContext)?.reasons ?? [],
    actions: (row.context as NoticeContext)?.actions ?? [],
    resolvedAt: row.resolved_at ? iso(row.resolved_at as string | Date) : null,
  };
}

export async function readNoticeSettings(
  tx: Queryable,
  owner: string,
  scope: Scope,
): Promise<StoredNoticeSettings> {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM notice_settings WHERE owner_id=$1 AND scope=$2",
      [owner, scope],
    )
  ).rows[0];
  if (!row)
    return { settings: emptyNoticeSettings(), version: 0, updatedAt: null };
  const muted = (row.muted_kinds as string[]).filter(
    (kind): kind is NoticeKind => noticeKinds.includes(kind as NoticeKind),
  );
  return {
    settings: {
      quietStart: (row.quiet_start as string | null) ?? null,
      quietEnd: (row.quiet_end as string | null) ?? null,
      mutedKinds: muted,
      deliveryMode: row.delivery_mode as "individual" | "daily_digest",
      digestTime: row.digest_time as string,
    },
    version: row.version as number,
    updatedAt: iso(row.updated_at as string | Date),
  };
}

/**
 * Uma passada do agendador para um proprietário. Idempotente e segura entre instâncias: cada
 * gatilho tem chave única no banco (notices_one_per_trigger) e a inserção usa ON CONFLICT DO NOTHING.
 */
export async function generateNotices(
  tx: Queryable,
  owner: string,
  now: Date,
): Promise<NoticeRunResult> {
  const policy = (await loadPolicy(tx, owner)).policy,
    timezone = await effectiveTimeZoneName(tx, owner);
  const today = civilDay(now, timezone),
    clock = civilClock(now, timezone),
    rest = isPolicyRestDay(policy, today),
    ranAt = now.toISOString();
  let created = 0;
  const skipped: NoticeRunResult["skipped"] = [];
  for (const scope of ["pessoal", "profissional"] as const) {
    const { settings } = await readNoticeSettings(tx, owner, scope);
    const quiet = inQuietWindow(clock, settings);
    if (quiet) skipped.push({ scope, reason: "quiet_window" });
    const candidates = await collectNoticeContext(tx, owner, scope, today, now);
    const previous = (
      await tx.query<Row>(
        "SELECT * FROM notices WHERE owner_id=$1 AND scope=$2",
        [owner, scope],
      )
    ).rows;
    const byKey = new Map(previous.map((r) => [String(r.trigger_key), r]));
    const snoozedFamilies = new Set(
      previous
        .map(noticeOf)
        .filter(
          (n) =>
            n.status !== "resolved" &&
            n.snoozedUntil !== null &&
            Date.parse(n.snoozedUntil) > now.getTime(),
        )
        .map(noticeFamily),
    );
    for (const c of candidates.values()) {
      const existing = byKey.get(c.triggerKey);
      const allowed =
        !quiet &&
        !settings.mutedKinds.includes(c.kind) &&
        (!rest || c.context.restAllowed);
      if (!existing) {
        if (!allowed || snoozedFamilies.has(noticeFamily(c))) continue;
        const inserted = await tx.query(
          `INSERT INTO notices(id,owner_id,scope,kind,trigger_key,title,body,source_type,source_id,link,occurrence_date,status,version,generated_at,updated_at,context)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',1,$12,$12,$13::jsonb) ON CONFLICT ON CONSTRAINT notices_one_per_trigger DO NOTHING RETURNING id`,
          [
            randomUUID(),
            owner,
            scope,
            c.kind,
            c.triggerKey,
            c.title.slice(0, 400),
            c.body.slice(0, 600),
            c.sourceType,
            c.sourceId,
            c.link,
            c.occurrenceDate,
            ranAt,
            JSON.stringify(c.context),
          ],
        );
        created += inserted.rows.length;
        continue;
      }
      const status =
        existing.status === "resolved" && allowed ? "active" : existing.status;
      if (
        existing.title === c.title.slice(0, 400) &&
        existing.body === c.body.slice(0, 600) &&
        existing.kind === c.kind &&
        existing.source_type === c.sourceType &&
        existing.source_id === c.sourceId &&
        existing.link === c.link &&
        civil(existing.occurrence_date) === c.occurrenceDate &&
        canonicalJson(existing.context) === canonicalJson(c.context) &&
        existing.status === status
      )
        continue;
      await tx.query(
        `UPDATE notices SET kind=$4,title=$5,body=$6,link=$7,occurrence_date=$8,context=$9::jsonb,status=$10,resolved_at=CASE WHEN $10='resolved' THEN resolved_at ELSE NULL END,snoozed_until=CASE WHEN status='resolved' AND $10='active' THEN NULL ELSE snoozed_until END,version=version+1,updated_at=$11,source_type=$12,source_id=$13 WHERE owner_id=$1 AND scope=$2 AND id=$3 AND version=$14`,
        [
          owner,
          scope,
          existing.id,
          c.kind,
          c.title.slice(0, 400),
          c.body.slice(0, 600),
          c.link,
          c.occurrenceDate,
          JSON.stringify(c.context),
          status,
          ranAt,
          c.sourceType,
          c.sourceId,
          existing.version,
        ],
      );
    }
    for (const row of previous) {
      if (
        row.status !== "active" ||
        currentCandidate(noticeOf(row), candidates, now)
      )
        continue;
      if (
        row.kind === "automation" &&
        (await automationNoticeIsCurrent(tx, owner, scope, String(row.id), now))
      )
        continue;
      await tx.query(
        "UPDATE notices SET status='resolved',resolved_at=$4,version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3 AND status='active'",
        [owner, scope, row.id, ranAt],
      );
    }
    if (!quiet && !settings.mutedKinds.includes("automation"))
      created += await runAutomations(tx, owner, scope, now);
  }
  await tx.query(
    `INSERT INTO notice_scheduler_state(owner_id,last_run_at) VALUES($1,$2) ON CONFLICT (owner_id) DO UPDATE SET last_run_at=GREATEST(notice_scheduler_state.last_run_at,EXCLUDED.last_run_at)`,
    [owner, ranAt],
  );
  return { ranAt, created, skipped };
}

/**
 * Trabalho periódico único do servidor: reconciliação (acompanhamentos/programas) + avisos.
 * Chamado pelo tick de server.ts e pela rota de Cron hospedada (G7). Pode rodar em duas
 * instâncias ao mesmo tempo sem duplicar avisos (restrição UNIQUE no banco).
 */
export async function runScheduledWork(
  store: Store,
  now: Date = new Date(),
): Promise<NoticeRunResult> {
  await store.reconcile();
  return store.generateNotices(now);
}

export async function readNotices(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
  now: Date,
): Promise<NoticeList> {
  const q = record(input ?? {}, [], ["status", "offset", "limit"]);
  const status = q.status ?? "active";
  if (
    !["active", "snoozed", "dismissed", "resolved", "all"].includes(
      String(status),
    )
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Situação: use active, snoozed, dismissed, resolved ou all.",
    );
  const offset = integer(q.offset ?? 0, "Página", 0),
    limit = integer(q.limit ?? 100, "Quantidade", 1);
  if (limit > 200)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Leia até 200 avisos por página.",
    );
  const settings = await readNoticeSettings(tx, owner, scope),
    timezone = await effectiveTimeZoneName(tx, owner),
    today = civilDay(now, timezone),
    clock = civilClock(now, timezone);
  const quietNow = inQuietWindow(clock, settings.settings),
    rest = isPolicyRestDay((await loadPolicy(tx, owner)).policy, today);
  const digestReady =
    settings.settings.deliveryMode !== "daily_digest" ||
    clock >= (settings.settings.digestTime ?? "08:00");
  const candidates = await collectNoticeContext(tx, owner, scope, today, now);
  const rows = (
    await tx.query<Row>(
      "SELECT * FROM notices WHERE owner_id=$1 AND scope=$2 ORDER BY occurrence_date DESC,generated_at DESC,id",
      [owner, scope],
    )
  ).rows;
  const projected: Notice[] = [];
  const restAllowed = new Map<string, boolean>();
  for (const row of rows) {
    const n = noticeOf(row),
      candidate = currentCandidate(n, candidates, now);
    if (candidate) {
      const { context, ...value } = candidate;
      projected.push({
        ...n,
        ...value,
        triggerKey: n.triggerKey,
        priority: context.priority,
        reasons: context.reasons,
        actions: context.actions,
      });
      restAllowed.set(n.id, context.restAllowed);
    } else {
      const current =
        n.kind === "automation" && n.status === "active"
          ? await automationNoticeIsCurrent(tx, owner, scope, n.id, now)
          : false;
      const source =
        n.kind === "automation"
          ? [...candidates.values()].find(
              (c) => c.sourceType === n.sourceType && c.sourceId === n.sourceId,
            )
          : undefined;
      projected.push(
        n.status === "active" && !current
          ? {
              ...n,
              status: "resolved",
              resolvedAt: n.resolvedAt ?? now.toISOString(),
            }
          : source
            ? {
                ...n,
                priority: source.context.priority,
                reasons: source.context.reasons,
                actions: source.context.actions,
              }
            : n,
      );
      restAllowed.set(
        n.id,
        source?.context.restAllowed ?? n.kind === "automation",
      );
    }
  }
  const snoozed = (n: Notice) =>
    n.status === "active" &&
    n.snoozedUntil !== null &&
    Date.parse(n.snoozedUntil) > now.getTime();
  const eligible = projected.filter(
    (n) =>
      noticeVisible(n, now, settings.settings.mutedKinds) &&
      (!rest || restAllowed.get(n.id)),
  );
  const visible = eligible.filter(
    (n) => !quietNow && (digestReady || n.priority === "high"),
  );
  const selected =
    status === "active"
      ? visible
      : status === "snoozed"
        ? projected.filter(snoozed)
        : status === "all"
          ? projected
          : projected.filter((n) => n.status === status);
  selected.sort(
    (a, b) =>
      Number(b.priority === "high") - Number(a.priority === "high") ||
      a.occurrenceDate.localeCompare(b.occurrenceDate) ||
      a.id.localeCompare(b.id),
  );
  const byKind = new Map<NoticeKind, number>();
  for (const n of eligible) byKind.set(n.kind, (byKind.get(n.kind) ?? 0) + 1);
  const state = (
    await tx.query<Row>(
      "SELECT last_run_at FROM notice_scheduler_state WHERE owner_id=$1",
      [owner],
    )
  ).rows[0];
  return {
    scope,
    items: selected.slice(offset, offset + limit),
    total: selected.length,
    nextOffset: offset + limit < selected.length ? offset + limit : null,
    activeCount: visible.length,
    snoozedCount: projected.filter(snoozed).length,
    resolvedCount: projected.filter((n) => n.status === "resolved").length,
    settings,
    lastRunAt: state ? iso(state.last_run_at as string | Date) : null,
    timezone,
    serverNow: now.toISOString(),
    nextMorning: civilDateTimeToUtcInstant(
      addDays(today, 1),
      "08:00",
      timezone,
    ),
    quietNow,
    summary: {
      available: !quietNow && digestReady,
      high: eligible.filter((n) => n.priority === "high").length,
      normal: eligible.filter((n) => n.priority !== "high").length,
      byKind: [...byKind].map(([kind, count]) => ({ kind, count })),
    },
  };
}

async function lockNotice(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
  expected: number,
) {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM notices WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE",
      [owner, scope, id],
    )
  ).rows[0];
  if (!row)
    throw new DomainError("NOT_FOUND", "Aviso não encontrado neste âmbito.");
  if (row.version !== expected)
    throw new DomainError(
      "VERSION_CONFLICT",
      "O aviso mudou. Confira a versão atual.",
    );
  return noticeOf(row);
}

/** Extensão do executor: recibo, evento e auditoria continuam centrais. */
export async function executeNotice(
  tx: Queryable,
  owner: string,
  command: NoticeCommand,
  now: string,
  source: OperationSource,
): Promise<{
  entityId: string;
  projectId: string | null;
  eventType: DomainEvent["type"];
  before: unknown;
  after: unknown;
}> {
  if (command.type === "noticeSettings.save") {
    const current = await readNoticeSettings(tx, owner, command.scope);
    if (current.version !== command.expectedVersion)
      throw new DomainError(
        "VERSION_CONFLICT",
        "As preferências de avisos mudaram. Confira a versão atual.",
      );
    const settings: NoticeSettings = {
      quietStart: command.quietStart,
      quietEnd: command.quietEnd,
      mutedKinds: command.mutedKinds,
      deliveryMode:
        command.deliveryMode ?? current.settings.deliveryMode ?? "individual",
      digestTime: command.digestTime ?? current.settings.digestTime ?? "08:00",
    };
    if (current.version === 0)
      await tx.query(
        `INSERT INTO notice_settings(owner_id,scope,quiet_start,quiet_end,muted_kinds,version,source,created_at,updated_at,delivery_mode,digest_time)
         VALUES($1,$2,$3,$4,$5,1,$6,$7,$7,$8,$9)`,
        [
          owner,
          command.scope,
          settings.quietStart,
          settings.quietEnd,
          JSON.stringify(settings.mutedKinds),
          source,
          now,
          settings.deliveryMode,
          settings.digestTime,
        ],
      );
    else
      await tx.query(
        `UPDATE notice_settings SET quiet_start=$3, quiet_end=$4, muted_kinds=$5, version=version+1, source=$6, updated_at=$7
          ,delivery_mode=$8,digest_time=$9 WHERE owner_id=$1 AND scope=$2`,
        [
          owner,
          command.scope,
          settings.quietStart,
          settings.quietEnd,
          JSON.stringify(settings.mutedKinds),
          source,
          now,
          settings.deliveryMode,
          settings.digestTime,
        ],
      );
    return {
      entityId: owner,
      projectId: null,
      eventType: "noticeSettings.saved",
      before: current.version
        ? { ...current.settings, version: current.version }
        : null,
      after: { ...settings, version: current.version + 1 },
    };
  }
  const notice = await lockNotice(
    tx,
    owner,
    command.scope,
    command.id,
    command.expectedVersion,
  );
  if (notice.status !== "active")
    throw new DomainError(
      "INVALID_STATE",
      "Este aviso já foi dispensado ou resolvido.",
    );
  const today = civilDay(new Date(now), await effectiveTimeZoneName(tx, owner));
  const current =
    notice.kind === "automation"
      ? await automationNoticeIsCurrent(
          tx,
          owner,
          command.scope,
          notice.id,
          new Date(now),
        )
      : !!currentCandidate(
          notice,
          await collectNoticeContext(
            tx,
            owner,
            command.scope,
            today,
            new Date(now),
          ),
          new Date(now),
        );
  if (!current)
    throw new DomainError(
      "INVALID_STATE",
      "A condição de origem já foi resolvida. Atualize os avisos.",
    );
  if (command.type === "notice.snooze") {
    const until = Date.parse(command.until),
      at = Date.parse(now);
    if (until <= at)
      throw new DomainError("VALIDATION_ERROR", "Adie para um momento futuro.");
    if (until - at > MAX_SNOOZE_MS)
      throw new DomainError("VALIDATION_ERROR", "Adie por no máximo 30 dias.");
    await tx.query(
      "UPDATE notices SET snoozed_until=$4, version=version+1, source=$5, updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [owner, command.scope, notice.id, command.until, source, now],
    );
    return {
      entityId: notice.id,
      projectId: null,
      eventType: "notice.snoozed",
      before: { snoozedUntil: notice.snoozedUntil, version: notice.version },
      after: { snoozedUntil: command.until, version: notice.version + 1 },
    };
  }
  await tx.query(
    "UPDATE notices SET status='dismissed', dismissed_at=$4, version=version+1, source=$5, updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3",
    [owner, command.scope, notice.id, now, source],
  );
  return {
    entityId: notice.id,
    projectId: null,
    eventType: "notice.dismissed",
    before: { status: "active", version: notice.version },
    after: { status: "dismissed", version: notice.version + 1 },
  };
}
