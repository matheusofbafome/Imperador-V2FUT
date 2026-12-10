// G1 — agendador e caixa de avisos. Gera avisos persistidos com o navegador fechado, enquanto o
// servidor roda (tick de server.ts) ou numa rota de Cron (G7) — as duas chamam runScheduledWork.
// Sem envio externo (e-mail/push): canais externos ficam para uma etapa futura.
import { randomUUID } from 'node:crypto';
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
} from '@imperador/contracts';
import {
  DomainError,
  MAX_SNOOZE_MS,
  addDays,
  civilClock,
  civilDay,
  emptyNoticeSettings,
  inQuietWindow,
  isPolicyRestDay,
  documentNoticeCandidates,
  noticeCandidates,
  noticeKinds,
  noticeVisible,
  record,
  type DocumentNoticeRow,
} from '@imperador/domain';
import { loadPolicy, readCalendar } from './day-plan';
import { effectiveTimeZoneName } from './timezone';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';
import type { Store } from './store';

type Row = Record<string, unknown>;
const DEFAULT_TIMEZONE = 'Europe/Madrid';
const LIST_LIMIT = 200;

function noticeOf(row: Row): Notice {
  return {
    id: row.id as string,
    scope: row.scope as Scope,
    kind: row.kind as NoticeKind,
    triggerKey: row.trigger_key as string,
    title: row.title as string,
    body: row.body as string,
    sourceType: row.source_type as Notice['sourceType'],
    sourceId: (row.source_id as string | null) ?? null,
    link: row.link as string,
    occurrenceDate: civil(row.occurrence_date)!,
    status: row.status as Notice['status'],
    snoozedUntil: row.snoozed_until ? iso(row.snoozed_until as string | Date) : null,
    version: row.version as number,
    generatedAt: iso(row.generated_at as string | Date),
    updatedAt: iso(row.updated_at as string | Date),
  };
}

export async function readNoticeSettings(tx: Queryable, owner: string, scope: Scope): Promise<StoredNoticeSettings> {
  const row = (
    await tx.query<Row>('SELECT * FROM notice_settings WHERE owner_id=$1 AND scope=$2', [owner, scope])
  ).rows[0];
  if (!row) return { settings: emptyNoticeSettings(), version: 0, updatedAt: null };
  const muted = (row.muted_kinds as string[]).filter((kind): kind is NoticeKind =>
    noticeKinds.includes(kind as NoticeKind),
  );
  return {
    settings: {
      quietStart: (row.quiet_start as string | null) ?? null,
      quietEnd: (row.quiet_end as string | null) ?? null,
      mutedKinds: muted,
    },
    version: row.version as number,
    updatedAt: iso(row.updated_at as string | Date),
  };
}

async function documentRows(tx: Queryable, owner: string, scope: Scope): Promise<DocumentNoticeRow[]> {
  return (
    await tx.query<DocumentNoticeRow>(
      `SELECT r.id,r.title,to_char(d.valid_until,'YYYY-MM-DD') AS "validUntil",d.document_state AS "documentState",d.review_state AS "reviewState"
       FROM knowledge_references r JOIN knowledge_details d ON d.owner_id=r.owner_id AND d.scope=r.scope AND d.reference_id=r.id
       WHERE r.owner_id=$1 AND r.scope=$2 AND r.archived_at IS NULL AND r.deleted_at IS NULL
       AND (d.valid_until IS NOT NULL OR d.document_state IN ('prepared','rejected') OR d.review_state='needs-review') ORDER BY r.id LIMIT 200`,
      [owner, scope],
    )
  ).rows;
}
async function reviewsDue(tx: Queryable, owner: string, today: string) {
  const row = (
    await tx.query<{ count: number | string }>(
      "SELECT count(*) AS count FROM study_reviews WHERE owner_id=$1 AND scope='pessoal' AND status='active' AND archived_at IS NULL AND deleted_at IS NULL AND planned_date <= $2::date",
      [owner, today],
    )
  ).rows[0];
  return Number(row?.count ?? 0);
}

/**
 * Uma passada do agendador para um proprietário. Idempotente e segura entre instâncias: cada
 * gatilho tem chave única no banco (notices_one_per_trigger) e a inserção usa ON CONFLICT DO NOTHING.
 */
export async function generateNotices(tx: Queryable, owner: string, now: Date): Promise<NoticeRunResult> {
  const policy = (await loadPolicy(tx, owner)).policy;
  const timezone = await effectiveTimeZoneName(tx, owner);
  const today = civilDay(now, timezone);
  const clock = civilClock(now, timezone);
  const rest = isPolicyRestDay(policy, today);
  const ranAt = now.toISOString();
  let created = 0;
  const skipped: NoticeRunResult['skipped'] = [];
  for (const scope of ['pessoal', 'profissional'] as const) {
    const { settings } = await readNoticeSettings(tx, owner, scope);
    if (inQuietWindow(clock, settings)) {
      skipped.push({ scope, reason: 'quiet_window' });
      continue;
    }
    const calendar = await readCalendar(tx, owner, scope, addDays(today, -3), addDays(today, 2), now);
    const candidates = noticeCandidates({
      scope,
      today,
      rest,
      muted: settings.mutedKinds,
      calendar: calendar.items,
      reviewsDue: scope === 'pessoal' ? await reviewsDue(tx, owner, today) : 0,
    });
    candidates.push(
      ...documentNoticeCandidates({ today, muted: settings.mutedKinds, rows: await documentRows(tx, owner, scope) }),
    );
    for (const c of candidates) {
      const inserted = await tx.query(
        `INSERT INTO notices(id,owner_id,scope,kind,trigger_key,title,body,source_type,source_id,link,occurrence_date,status,version,generated_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',1,$12,$12)
         ON CONFLICT ON CONSTRAINT notices_one_per_trigger DO NOTHING RETURNING id`,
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
        ],
      );
      created += inserted.rows.length;
    }
  }
  await tx.query(
    `INSERT INTO notice_scheduler_state(owner_id,last_run_at) VALUES($1,$2)
     ON CONFLICT (owner_id) DO UPDATE SET last_run_at=GREATEST(notice_scheduler_state.last_run_at, EXCLUDED.last_run_at)`,
    [owner, ranAt],
  );
  return { ranAt, created, skipped };
}

/**
 * Trabalho periódico único do servidor: reconciliação (acompanhamentos/programas) + avisos.
 * Chamado pelo tick de server.ts e pela rota de Cron hospedada (G7). Pode rodar em duas
 * instâncias ao mesmo tempo sem duplicar avisos (restrição UNIQUE no banco).
 */
export async function runScheduledWork(store: Store, now: Date = new Date()): Promise<NoticeRunResult> {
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
  const q = record(input ?? {}, [], ['status']);
  const status = q.status ?? 'active';
  if (!['active', 'snoozed', 'dismissed', 'all'].includes(status as string))
    throw new DomainError('VALIDATION_ERROR', 'Situação: use active, snoozed, dismissed ou all.');
  const settings = await readNoticeSettings(tx, owner, scope);
  const muted = settings.settings.mutedKinds;
  const rows = (
    await tx.query<Row>(
      `SELECT * FROM notices WHERE owner_id=$1 AND scope=$2 ORDER BY occurrence_date DESC, generated_at DESC, id LIMIT ${LIST_LIMIT * 5}`,
      [owner, scope],
    )
  ).rows.map(noticeOf);
  const snoozed = (n: Notice) =>
    n.status === 'active' && n.snoozedUntil !== null && Date.parse(n.snoozedUntil) > now.getTime();
  const visible = rows.filter((n) => noticeVisible(n, now, muted));
  const items =
    status === 'active'
      ? visible
      : status === 'snoozed'
        ? rows.filter(snoozed)
        : status === 'dismissed'
          ? rows.filter((n) => n.status === 'dismissed')
          : rows;
  const timezone = await effectiveTimeZoneName(tx, owner);
  const state = (
    await tx.query<Row>('SELECT last_run_at FROM notice_scheduler_state WHERE owner_id=$1', [owner])
  ).rows[0];
  return {
    scope,
    items: items.slice(0, LIST_LIMIT),
    activeCount: visible.length,
    snoozedCount: rows.filter(snoozed).length,
    settings,
    lastRunAt: state ? iso(state.last_run_at as string | Date) : null,
    timezone,
  };
}

async function lockNotice(tx: Queryable, owner: string, scope: Scope, id: string, expected: number) {
  const row = (
    await tx.query<Row>('SELECT * FROM notices WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE', [owner, scope, id])
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Aviso não encontrado neste âmbito.');
  if (row.version !== expected) throw new DomainError('VERSION_CONFLICT', 'O aviso mudou. Confira a versão atual.');
  return noticeOf(row);
}

/** Extensão do executor: recibo, evento e auditoria continuam centrais. */
export async function executeNotice(
  tx: Queryable,
  owner: string,
  command: NoticeCommand,
  now: string,
  source: OperationSource,
): Promise<{ entityId: string; projectId: string | null; eventType: DomainEvent['type']; before: unknown; after: unknown }> {
  if (command.type === 'noticeSettings.save') {
    const current = await readNoticeSettings(tx, owner, command.scope);
    if (current.version !== command.expectedVersion)
      throw new DomainError('VERSION_CONFLICT', 'As preferências de avisos mudaram. Confira a versão atual.');
    const settings: NoticeSettings = {
      quietStart: command.quietStart,
      quietEnd: command.quietEnd,
      mutedKinds: command.mutedKinds,
    };
    if (current.version === 0)
      await tx.query(
        `INSERT INTO notice_settings(owner_id,scope,quiet_start,quiet_end,muted_kinds,version,source,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,1,$6,$7,$7)`,
        [owner, command.scope, settings.quietStart, settings.quietEnd, JSON.stringify(settings.mutedKinds), source, now],
      );
    else
      await tx.query(
        `UPDATE notice_settings SET quiet_start=$3, quiet_end=$4, muted_kinds=$5, version=version+1, source=$6, updated_at=$7
         WHERE owner_id=$1 AND scope=$2`,
        [owner, command.scope, settings.quietStart, settings.quietEnd, JSON.stringify(settings.mutedKinds), source, now],
      );
    return {
      entityId: owner,
      projectId: null,
      eventType: 'noticeSettings.saved',
      before: current.version ? { ...current.settings, version: current.version } : null,
      after: { ...settings, version: current.version + 1 },
    };
  }
  const notice = await lockNotice(tx, owner, command.scope, command.id, command.expectedVersion);
  if (notice.status === 'dismissed') throw new DomainError('INVALID_STATE', 'Este aviso já foi dispensado.');
  if (command.type === 'notice.snooze') {
    const until = Date.parse(command.until),
      at = Date.parse(now);
    if (until <= at) throw new DomainError('VALIDATION_ERROR', 'Adie para um momento futuro.');
    if (until - at > MAX_SNOOZE_MS) throw new DomainError('VALIDATION_ERROR', 'Adie por no máximo 30 dias.');
    await tx.query(
      'UPDATE notices SET snoozed_until=$4, version=version+1, source=$5, updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, command.scope, notice.id, command.until, source, now],
    );
    return {
      entityId: notice.id,
      projectId: null,
      eventType: 'notice.snoozed',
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
    eventType: 'notice.dismissed',
    before: { status: 'active', version: notice.version },
    after: { status: 'dismissed', version: notice.version + 1 },
  };
}
