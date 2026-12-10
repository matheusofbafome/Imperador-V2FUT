import type { Transaction } from "@electric-sql/pglite";
import type { Scope, TaskStatus } from "@imperador/contracts";
import { readTasks } from "./read-model";
import { assertAction, assertReactivation } from "./task-planning";
import { assertFollowupReopen, settleFollowupTask } from "./followups";
import {
  assertStudyTaskReopen,
  assertTaskStudyRelations,
  settleStudyTask,
} from "./preparation-resources";
import {
  releaseRecurrenceSuccessor,
  settleRecurrenceTask,
} from "./task-recurrence";

export async function recomputeTask(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  taskId: string,
  now: string,
) {
  const baseline = (
    await tx.query<{ state_revision: number; state_status: TaskStatus }>(
      "SELECT state_revision,state_status FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [ownerId, scope, taskId],
    )
  ).rows[0];
  const last = await tx.query<{ kind: "progress" | "complete" }>(
    `SELECT kind FROM task_activity WHERE owner_id=$1 AND scope=$2 AND task_id=$3 AND deleted_at IS NULL
    AND recorded_revision > GREATEST($4,COALESCE((SELECT max(revision) FROM domain_events WHERE owner_id=$1 AND scope=$2 AND entity_id=$3 AND event_type='task.reopened'),0))
    ORDER BY recorded_revision DESC,id DESC LIMIT 1`,
    [ownerId, scope, taskId, baseline.state_revision],
  );
  const status: TaskStatus = !last.rows[0]
    ? baseline.state_status
    : last.rows[0].kind === "complete"
      ? "completed"
      : "in_progress";
  const current = (await readTasks(tx, ownerId, scope)).find(
    (task) => task.id === taskId,
  )!;
  if (status !== "completed" && current.status === "completed") {
    await assertFollowupReopen(tx, ownerId, scope, taskId);
    await assertStudyTaskReopen(tx, ownerId, scope, taskId);
    await releaseRecurrenceSuccessor(tx, ownerId, scope, taskId, now);
  }
  if (status === "completed") {
    if (current.status !== "completed")
      await assertAction(tx, ownerId, scope, taskId, true);
  }
  await tx.query(
    "UPDATE tasks SET status=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3",
    [ownerId, scope, taskId, status, now],
  );
  if (status !== "completed" && current.status === "completed")
    await assertReactivation(tx, ownerId, scope, taskId);
  await assertTaskStudyRelations(tx, ownerId, scope, taskId);
  await settleFollowupTask(
    tx,
    ownerId,
    scope,
    taskId,
    current.status,
    new Date(now),
  );
  await settleStudyTask(
    tx,
    ownerId,
    scope,
    taskId,
    current.status,
    new Date(now),
  );
  await settleRecurrenceTask(
    tx,
    ownerId,
    scope,
    taskId,
    current.status,
    new Date(now),
  );
}
