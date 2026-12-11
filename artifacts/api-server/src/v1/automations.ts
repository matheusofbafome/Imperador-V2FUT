import { createHash, randomUUID } from "node:crypto";
import type {
  AutomationCandidate,
  AutomationCommand,
  AutomationDefinition,
  AutomationEvent,
  AutomationPreview,
  AutomationRule,
  FinanceObligation,
  OperationSource,
  Scope,
} from "@imperador/contracts";
import {
  addDays,
  canonicalJson,
  civilDay,
  DomainError,
  parseAutomationDefinition,
} from "@imperador/domain";
import { iso, type Queryable } from "./read-model";
import { effectiveTimeZoneName } from "./timezone";
import { obligations as readObligations } from "./finance";

type Row = Record<string, unknown>;
function ruleOf(row: Row): AutomationRule {
  return {
    ...parseAutomationDefinition(row.definition),
    id: row.id as string,
    scope: row.scope as Scope,
    enabled: Boolean(row.enabled),
    version: row.version as number,
    activatedAt: row.activated_at ? iso(row.activated_at as Date) : null,
    createdAt: iso(row.created_at as Date),
    updatedAt: iso(row.updated_at as Date),
  };
}
async function load(tx: Queryable, owner: string, scope: Scope, id: string) {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM automation_rules WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [owner, scope, id],
    )
  ).rows[0];
  if (!row)
    throw new DomainError("NOT_FOUND", "Regra não encontrada neste âmbito.");
  return ruleOf(row);
}
export async function readAutomations(
  tx: Queryable,
  owner: string,
  scope: Scope,
) {
  const rules = (
    await tx.query<Row>(
      "SELECT * FROM automation_rules WHERE owner_id=$1 AND scope=$2 ORDER BY created_at,id",
      [owner, scope],
    )
  ).rows.map(ruleOf);
  const history = (
    await tx.query(
      'SELECT id,rule_id AS "ruleId",source_id AS "sourceId",notice_id AS "noticeId",mode,occurred_at AS "occurredAt" FROM automation_runs WHERE owner_id=$1 AND scope=$2 ORDER BY occurred_at DESC,id LIMIT 100',
      [owner, scope],
    )
  ).rows;
  const failures = (
    await tx.query(
      'SELECT id,rule_id AS "ruleId",error_code AS code,operation_id AS "operationId",occurred_at AS "occurredAt" FROM automation_failures WHERE owner_id=$1 AND scope=$2 ORDER BY occurred_at DESC LIMIT 50',
      [owner, scope],
    )
  ).rows;
  return { rules, history, failures };
}
export async function recordAutomationFailure(
  tx: Queryable,
  owner: string,
  command: { type: string; scope: Scope; id?: string | null } | null,
  error: unknown,
  now: Date,
  operationId: string | null = null,
) {
  if (!command?.type.startsWith("automation.") || !command.id) return;
  const code = error instanceof DomainError ? error.code : "INTERNAL_ERROR";
  await tx.query(
    `INSERT INTO automation_failures(id,owner_id,scope,rule_id,error_code,operation_id,occurred_at)
 SELECT $1,$2,$3,$4,$5,$6,$7 WHERE EXISTS(SELECT 1 FROM automation_rules WHERE owner_id=$2 AND scope=$3 AND id=$4)
 AND NOT EXISTS(SELECT 1 FROM automation_failures WHERE owner_id=$2 AND scope=$3 AND rule_id=$4 AND error_code=$5 AND occurred_at>$7::timestamptz-interval '1 hour')`,
    [
      randomUUID(),
      owner,
      command.scope,
      command.id,
      code,
      operationId,
      now.toISOString(),
    ],
  );
}
const actionLabel: Record<AutomationDefinition["action"], string> = {
  notice: "Aviso",
  suggest_checkin: "Avaliar acompanhamento",
  suggest_replan: "Revisar planejamento",
  suggest_study: "Próxima revisão de estudo",
};

async function candidates(
  tx: Queryable,
  owner: string,
  rule: AutomationRule,
  now: Date,
): Promise<AutomationCandidate[]> {
  const timezone = await effectiveTimeZoneName(tx, owner),
    today = civilDay(now, timezone),
    cutoff = addDays(today, -rule.delayDays);
  if (rule.trigger === "task_overdue" || rule.trigger === "task_waiting") {
    const rows = (
      await tx.query<{
        id: string;
        title: string;
        status: string;
        version: number;
        priority: string;
        due_date: string | null;
        updated_at: string | Date;
      }>(
        "SELECT id,title,status,version,priority,to_char(due_date,'YYYY-MM-DD') AS due_date,updated_at FROM tasks WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND archived_at IS NULL AND status NOT IN ('completed','cancelled') ORDER BY due_date NULLS LAST,id",
        [owner, rule.scope],
      )
    ).rows;
    return rows
      .filter(
        (r) =>
          (rule.minimumPriority === "any" ||
            ["high", "urgent"].includes(r.priority)) &&
          (rule.trigger === "task_overdue"
            ? r.due_date !== null && r.due_date < cutoff
            : r.status === "waiting" &&
              civilDay(new Date(r.updated_at), timezone) <= cutoff),
      )
      .map((r) => ({
        sourceId: r.id,
        sourceType: "task" as const,
        sourceKey: `${r.id}:${r.version}`,
        title: r.title,
        reason:
          rule.trigger === "task_overdue"
            ? `Prazo registrado em ${r.due_date}.`
            : `Aguardando desde ${civilDay(new Date(r.updated_at), timezone)}.`,
        date:
          rule.trigger === "task_overdue"
            ? r.due_date!
            : civilDay(new Date(r.updated_at), timezone),
        changedAt: iso(r.updated_at),
        link: `/tarefas?id=${r.id}`,
      }));
  }
  if (rule.trigger === "finance_due") {
    const obligations = await readObligations(tx, owner, rule.scope, today);
    const dates = new Map(
      (
        await tx.query<{ id: string; updated_at: string | Date }>(
          "SELECT id,updated_at FROM finance_obligations WHERE owner_id=$1 AND scope=$2",
          [owner, rule.scope],
        )
      ).rows.map((r) => [r.id, iso(r.updated_at)]),
    );
    return obligations
      .filter(
        (o) =>
          !o.cancelledAt &&
          BigInt(o.remainingCents) > 0n &&
          o.dueDate <= cutoff,
      )
      .map((o) => ({
        sourceId: o.id,
        sourceType: "finance_obligation" as const,
        sourceKey: `${o.id}:${o.version}:${o.remainingCents}`,
        title: o.description,
        reason: `Vencimento em ${o.dueDate}; conferir saldo pendente.`,
        date: o.dueDate,
        changedAt: dates.get(o.id)!,
        link: `/financeiro?id=${o.id}`,
      }));
  }
  if (rule.scope !== "pessoal") return [];
  const rows = (
    await tx.query<{
      id: string;
      version: number;
      title: string;
      date: string;
      updated_at: string | Date;
    }>(
      "SELECT id,version,coalesce(data->>'title','Revisão') AS title,to_char(planned_date,'YYYY-MM-DD') AS date,updated_at FROM study_reviews WHERE owner_id=$1 AND scope='pessoal' AND status='active' AND archived_at IS NULL AND deleted_at IS NULL AND planned_date<=$2::date ORDER BY planned_date,id",
      [owner, cutoff],
    )
  ).rows;
  return rows.map((r) => ({
    sourceId: r.id,
    sourceType: "study_review" as const,
    sourceKey: `${r.id}:${r.version}`,
    title: r.title,
    reason: `Revisão planejada para ${r.date}.`,
    date: r.date,
    changedAt: iso(r.updated_at),
    link: "/estudos?tab=reviews",
  }));
}

export async function previewAutomation(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
  now: Date,
  scheduled = false,
): Promise<AutomationPreview> {
  const rule = await load(tx, owner, scope, id);
  const tz = await effectiveTimeZoneName(tx, owner),
    date = civilDay(now, tz);
  const ran = (
    await tx.query<{ source_key: string; rule_version: number; date: string }>(
      "SELECT source_key,rule_version,to_char(run_date,'YYYY-MM-DD') AS date FROM automation_runs WHERE owner_id=$1 AND scope=$2 AND rule_id=$3",
      [owner, scope, id],
    )
  ).rows;
  const seen = new Set(
    ran.filter((r) => r.rule_version === rule.version).map((r) => r.source_key),
  );
  const daily = ran.filter((r) => r.date === date).length;
  let items = (await candidates(tx, owner, rule, now)).filter(
    (c) => !seen.has(c.sourceKey),
  );
  if (scheduled)
    items = items.filter(
      (c) =>
        rule.activatedAt !== null &&
        (c.changedAt > rule.activatedAt ||
          addDays(
            c.date,
            rule.delayDays + (rule.trigger === "task_overdue" ? 1 : 0),
          ) > civilDay(new Date(rule.activatedAt), tz)),
    );
  const total = items.length,
    remainingLimit = Math.max(0, rule.dailyLimit - daily);
  items = items.slice(0, remainingLimit);
  const fingerprint = createHash("sha256")
    .update(canonicalJson({ rule, date, daily, items, total }))
    .digest("hex");
  return {
    rule,
    candidates: items,
    total,
    fingerprint,
    date,
    alreadyRun: daily,
    remainingLimit,
  };
}

export async function automationNoticeIsCurrent(
  tx: Queryable,
  owner: string,
  scope: Scope,
  noticeId: string,
  now: Date,
): Promise<boolean> {
  const run = (
    await tx.query<{ rule_id: string; source_id: string }>(
      "SELECT rule_id,source_id FROM automation_runs WHERE owner_id=$1 AND scope=$2 AND notice_id=$3",
      [owner, scope, noticeId],
    )
  ).rows[0];
  if (!run) return false;
  const rule = await load(tx, owner, scope, run.rule_id);
  return (await candidates(tx, owner, rule, now)).some(
    (candidate) => candidate.sourceId === run.source_id,
  );
}

async function persistCandidates(
  tx: Queryable,
  owner: string,
  preview: AutomationPreview,
  now: Date,
  mode: "scheduled" | "confirmed",
) {
  let count = 0;
  for (const candidate of preview.candidates) {
    const triggerKey = `automation:${preview.rule.id}:${preview.rule.version}:${candidate.sourceKey}`;
    const noticeId = randomUUID();
    const inserted = await tx.query(
      `INSERT INTO notices(id,owner_id,scope,kind,trigger_key,title,body,source_type,source_id,link,occurrence_date,status,version,generated_at,updated_at)
      VALUES($1,$2,$3,'automation',$4,$5,$6,$7,$8,$9,$10,'active',1,$11,$11) ON CONFLICT ON CONSTRAINT notices_one_per_trigger DO NOTHING RETURNING id`,
      [
        noticeId,
        owner,
        preview.rule.scope,
        triggerKey,
        `${actionLabel[preview.rule.action]}: ${candidate.title}`.slice(0, 400),
        `${candidate.reason} Regra: ${preview.rule.name}.`.slice(0, 600),
        candidate.sourceType,
        candidate.sourceId,
        candidate.link,
        preview.date,
        now.toISOString(),
      ],
    );
    if (!inserted.rows.length) continue;
    await tx.query(
      "INSERT INTO automation_runs(id,owner_id,scope,rule_id,rule_version,source_id,source_key,run_date,notice_id,mode,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [
        randomUUID(),
        owner,
        preview.rule.scope,
        preview.rule.id,
        preview.rule.version,
        candidate.sourceId,
        candidate.sourceKey,
        preview.date,
        noticeId,
        mode,
        now.toISOString(),
      ],
    );
    count++;
  }
  return count;
}

/** Eventos vêm somente das entidades originais. Avisos e execuções de regras nunca disparam regras. */
export async function runAutomations(
  tx: Queryable,
  owner: string,
  scope: Scope,
  now: Date,
) {
  const rows = (
    await tx.query<{ id: string }>(
      "SELECT id FROM automation_rules WHERE owner_id=$1 AND scope=$2 AND enabled=true ORDER BY id",
      [owner, scope],
    )
  ).rows;
  let count = 0;
  for (const row of rows) {
    await tx.query("SAVEPOINT automation_rule_run");
    try {
      count += await persistCandidates(
        tx,
        owner,
        await previewAutomation(tx, owner, scope, row.id, now, true),
        now,
        "scheduled",
      );
    } catch (error) {
      await tx.query("ROLLBACK TO SAVEPOINT automation_rule_run");
      await recordAutomationFailure(
        tx,
        owner,
        { type: "automation.run", scope, id: row.id },
        error,
        now,
      );
    } finally {
      await tx.query("RELEASE SAVEPOINT automation_rule_run");
    }
  }
  return count;
}

export async function executeAutomation(
  tx: Queryable,
  owner: string,
  command: AutomationCommand,
  now: string,
  source: OperationSource,
) {
  if (source !== "user" && source !== "dot")
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "Somente o proprietário ou operador autorizado configura ou confirma automações.",
    );
  const before = command.id
    ? await load(tx, owner, command.scope, command.id)
    : null;
  if ((before?.version ?? 0) !== command.expectedVersion)
    throw new DomainError(
      "VERSION_CONFLICT",
      "A regra mudou. Reabra para conferir.",
    );
  const id = command.id ?? randomUUID();
  let eventType: AutomationEvent = "automation.saved";
  let after: unknown;
  if (command.type === "automation.save") {
    if (
      command.definition.trigger === "study_review" &&
      command.scope !== "pessoal"
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Revisões de estudo pertencem ao âmbito pessoal.",
      );
    if (
      !before &&
      (
        await tx.query(
          "SELECT id FROM automation_rules WHERE owner_id=$1 AND scope=$2",
          [owner, command.scope],
        )
      ).rows.length >= 50
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Use no máximo 50 regras por âmbito.",
      );
    if (before)
      await tx.query(
        "UPDATE automation_rules SET definition=$4::jsonb,enabled=false,activated_at=NULL,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3",
        [owner, command.scope, id, JSON.stringify(command.definition), now],
      );
    else
      await tx.query(
        "INSERT INTO automation_rules(id,owner_id,scope,definition,created_at,updated_at) VALUES($1,$2,$3,$4::jsonb,$5,$5)",
        [id, owner, command.scope, JSON.stringify(command.definition), now],
      );
    after = await load(tx, owner, command.scope, id);
  } else if (command.type === "automation.setEnabled") {
    if (command.enabled && !command.confirmed)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Confirme a permissão de gerar avisos para ativar a regra.",
      );
    await tx.query(
      "UPDATE automation_rules SET enabled=$4,activated_at=CASE WHEN $4 THEN $5::timestamptz ELSE activated_at END,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [owner, command.scope, id, command.enabled, now],
    );
    eventType = command.enabled ? "automation.enabled" : "automation.paused";
    after = await load(tx, owner, command.scope, id);
  } else {
    if (!command.confirmed)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Confirme a simulação para gerar os avisos existentes.",
      );
    const preview = await previewAutomation(
      tx,
      owner,
      command.scope,
      id,
      new Date(now),
    );
    if (command.fingerprint !== preview.fingerprint)
      throw new DomainError(
        "VERSION_CONFLICT",
        "A simulação mudou. Revise novamente.",
      );
    after = {
      created: await persistCandidates(
        tx,
        owner,
        preview,
        new Date(now),
        "confirmed",
      ),
      date: preview.date,
    };
    eventType = "automation.ran";
  }
  return { entityId: id, projectId: null, eventType, before, after };
}
