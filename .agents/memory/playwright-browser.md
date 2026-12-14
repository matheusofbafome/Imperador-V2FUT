---
name: Playwright browser in Replit
description: Run browser tests with the Replit-managed Chromium executable when Playwright's downloaded browser is unavailable.
---

Set `REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE=/repl/tools/bin/chromium` when running Playwright tests in this workspace if its browser cache is empty.

**Why:** The test runner can be installed without its own Chromium download, while Replit provides a compatible browser at a stable system path.

**How to apply:** Pass the executable through the environment variable in test commands and let the test runner use it as Chromium's executable path.
