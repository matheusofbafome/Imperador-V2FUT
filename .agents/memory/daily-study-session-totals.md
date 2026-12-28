---
name: Daily study-session totals
description: Rules for assigning one study session's effective duration to local calendar days.
---

Calendar day breakdowns use timestamped session segments to determine which local dates received study time, but the completed session's `effectiveSeconds` remains the authoritative total. When corrections change that total, distribute the rounded daily minutes across the segment dates proportionally and use a deterministic remainder rule so the displayed daily values still sum to the session total.

**Why:** A session can cross local midnight, pause over several days, or receive a duration correction. Reassigning the whole session to its start date hides daily activity; summing raw segment durations can contradict the corrected completed-session total.

**How to apply:** Use this rule for calendar or report views that break measured study sessions into civil days. Manual sessions without timed segments remain assigned to their recorded date.
