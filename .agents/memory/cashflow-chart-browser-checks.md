---
name: Cashflow chart browser checks
description: Timing and caching behavior to account for in browser tests of finance charts.
---

Wait until a Recharts bar has nonzero rendered geometry before hovering it for a tooltip assertion. When a filter returns to a previously loaded value, the query cache can update the chart without another HTTP response; verify the rendered chart for that transition instead of requiring a new request.

**Why:** The chart animates its bars, and query caching makes filter reversals behave differently from first-time selections.

**How to apply:** In browser tests, wait for a visible nonzero bar before pointer interactions. Assert request parameters and response values for a new filter; assert chart output when returning to a cached filter.

For Recharts charts in this workspace, provide an explicit numeric desktop `XAxis.height`; omitting it can produce a `NaN` plot clipping height and leave bars unrendered.

**Why:** The cashflow chart rendered an SVG with a `NaN` clip-path height when its desktop X-axis height was undefined.

**How to apply:** Give noncompact charts a numeric axis height and keep compact layouts sized to their wrapped tick labels.
