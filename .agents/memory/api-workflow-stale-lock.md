---
name: API workflow PGlite locks
description: Safe handling of stale local database locks after managed API workflow restarts.
---

In this workspace, restarting the managed API workflow can terminate its process without releasing the local PGlite lock file. A new process then fails at startup even though the old PID is no longer running.

**Why:** The workflow restart left a lock with an exited PID during MCP server verification; removing it while its owner is alive could corrupt local data.

**How to apply:** Before removing a stale lock, read its PID and confirm that process is not running. Never remove the lock while the owning API process is active. Restart the managed workflow after clearing only a confirmed stale lock.
