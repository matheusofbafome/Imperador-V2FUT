import type {
  StudyReview,
  StudySettings,
} from "@imperador/contracts/src/studies";
import type { Queryable } from "./read-model";
import { civilDateInTimeZone } from "@imperador/domain";
import { effectiveTimeZoneName } from "./timezone";
import { studyPolicy, studyRestDay } from "./study-calendar";
import { effectiveStudyConfig, readStudySettings } from "./study-settings";

export interface ReviewEligibilityContext {
  now: Date;
  today: string;
  timezone: string;
  rest: boolean;
  settings: StudySettings;
  newByGroup: Map<string | null, number>;
  reviewsDone: number;
}
/** Contagens por dia civil e grupo. Uma resposta nova pertence a um único grupo. */
export async function readReviewEligibilityContext(
  tx: Queryable,
  owner: string,
  now: Date,
): Promise<ReviewEligibilityContext> {
  const timezone = await effectiveTimeZoneName(tx, owner);
  const today = civilDateInTimeZone(now, timezone);
  const settings = await readStudySettings(tx, owner);
  const logs = (
    await tx.query<{ subject_id: string | null; repetitions: number }>(
      `SELECT data->'before'->>'subjectId' subject_id,coalesce((data->'before'->>'repetitions')::integer,0) repetitions
     FROM study_review_logs WHERE owner_id=$1 AND scope='pessoal' AND data->>'rating' IS NOT NULL
     AND ((data->>'reviewedAt')::timestamptz AT TIME ZONE $3)::date=$2::date`,
      [owner, today, timezone],
    )
  ).rows;
  const newByGroup = new Map<string | null, number>();
  let reviewsDone = 0;
  for (const log of logs) {
    if (Number(log.repetitions) > 0) reviewsDone++;
    else {
      const key = effectiveStudyConfig(settings, log.subject_id).groupId;
      newByGroup.set(key, (newByGroup.get(key) ?? 0) + 1);
    }
  }
  return {
    now,
    today,
    timezone,
    settings,
    newByGroup,
    reviewsDone,
    rest: studyRestDay(await studyPolicy(tx, owner), today),
  };
}

export function reviewEligibility(
  review: StudyReview,
  ctx: ReviewEligibilityContext,
): NonNullable<StudyReview["eligibility"]> {
  let reason: string | null = null;
  let message: string | null = null;
  const deny = (code: string, detail: string) => {
    reason = code;
    message = detail;
  };
  if (review.status !== "active" || review.archivedAt)
    deny("inactive", "Reative a revisão antes de responder.");
  else if (review.validated === false)
    deny("unvalidated", "Confirme o conteúdo do cartão antes de revisar.");
  else if (Date.parse(review.dueAt) > ctx.now.getTime())
    deny("not_due", "A revisão ainda não venceu.");
  else if (review.plannedDate > ctx.today)
    deny("deferred", `A revisão foi adiada para ${review.plannedDate}.`);
  else if (ctx.rest) deny("rest", "Hoje é descanso na política configurada.");
  else if (review.mode === "fsrs") {
    const config = effectiveStudyConfig(ctx.settings, review.subjectId);
    if (
      review.repetitions === 0 &&
      (ctx.newByGroup.get(config.groupId) ?? 0) >= config.newCardsPerDay
    )
      deny(
        "new_limit",
        "O limite diário de cartões novos deste grupo foi atingido.",
      );
    else if (
      review.repetitions > 0 &&
      ctx.settings.maxReviewsPerDay !== null &&
      ctx.reviewsDone >= ctx.settings.maxReviewsPerDay
    )
      deny("review_limit", "O limite diário de revisões foi atingido.");
  }
  return {
    canReview: reason === null,
    reason,
    message,
    serverNow: ctx.now.toISOString(),
    today: ctx.today,
    timezone: ctx.timezone,
  };
}
