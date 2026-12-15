---
name: Treatment deferral storage
description: Persisting daily-treatment deferrals without changing task status or adding a database status.
---

Represent a deferred review through its treatment decision and return date; do not add a new `task_treatments.status` value or mutate the task itself.

**Why:** The treatment table constrains its status values to draft, skipped, and treated. Keeping the return date in treatment notes preserves that contract and avoids a schema migration while separating review intent from task completion.

**How to apply:** When changing deferral behavior, preserve the separate return date and keep task status, deadline, and planned date unchanged. Add a database status only with an explicit schema and rollout decision.
