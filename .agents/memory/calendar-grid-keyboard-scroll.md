---
name: Calendar grid keyboard scrolling
description: Keyboard and focus behavior for horizontally scrollable calendar grids on iPad.
---

Scrollable calendar regions with `tabIndex=0` may not respond to arrow keys consistently across browser and tablet input paths. Explicitly handle left/right arrows and bring focused date controls into the visible region.

**Why:** In iPad browser testing, focusing the overflow region did not move it with native arrow-key behavior, and tabbing to a date outside the initial viewport did not reliably reveal that date.

**How to apply:** When changing the weekly or monthly calendar grid, verify both arrow-key scrolling and Tab navigation to the final visible date on supported iPad widths.
