---
name: Picker hit targets
description: Keep date, time, and selection controls usable on PC and iPad without overlapping target areas.
---

Use real controls of at least 40 × 40 px wherever the layout allows. Keep labels and icons visually compact, but expand the actual button or option rather than layering invisible hitboxes over adjacent controls.

**Why:** Date/time grids and tightly spaced options can produce overlapping pointer targets when hit areas extend beyond their visual bounds; real geometry is more predictable for touch and keyboard users.

**How to apply:** For picker changes, verify measured width and height for triggers, options, calendar cells, and clear actions on desktop and tablet. Check that popovers remain usable after their content grows.
