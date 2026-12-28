---
name: Tablet Focus Inspector Layout
description: Measured layout rule for the Focus inspector on iPad landscape and portrait.
---

Keep the Focus inspector beside the timer at 1024px landscape and stack it below at 834px portrait. At 1024px, the collapsed navigation rail leaves about 900px for the page, enough for a 520px timer, a 360px inspector, and a 20px gap without horizontal overflow.

**Why:** The authenticated 1024×768 check showed enough room for the inspector beside the timer. Keeping it stacked hid the inspector below the fold despite usable horizontal space; the 834×1194 portrait check still needs the stacked layout.

**How to apply:** Preserve the landscape two-column layout only while the shell leaves enough content width after navigation. Recheck actual geometry if sidebar behavior or the inspector width changes.
