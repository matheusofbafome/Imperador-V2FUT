---
name: Playwright browser in Replit
description: Run browser tests with the Replit-managed Chromium executable when Playwright's downloaded browser is unavailable.
---

Set `REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE=/repl/tools/bin/chromium` when running Playwright tests in this workspace if its browser cache is empty.

**Why:** The test runner can be installed without its own Chromium download, while Replit provides a compatible browser at a stable system path.

**How to apply:** Pass the executable through the environment variable in test commands and let the test runner use it as Chromium's executable path.

When asserting computed colors after changing the design-system theme, wait for color transitions to finish first. Chromium can return intermediate colors during `transition-colors`, and computed backgrounds may use `oklab()` rather than `rgb()`.

**Why:** Measuring during the transition creates false contrast failures, and parsers limited to RGB cannot evaluate the final computed color.

**How to apply:** Allow the transition to settle before contrast assertions and use browser-native color parsing (such as a canvas) for computed CSS colors.

Headless Playwright does not change Chromium's browser zoom when sending Ctrl+Plus or Ctrl+Shift+Equal; narrower viewports and `deviceScaleFactor` are not valid substitutes for real browser zoom.

**Why:** Those shortcuts leave the CSS viewport, computed font sizes, and device pixel ratio unchanged in this environment.

**How to apply:** Mark browser or OS text zoom as not measurable unless a real browser UI or supported zoom control is available. Test narrow layouts separately without labeling them as zoom.
