---
name: Cashflow chart browser checks
description: Timing and caching behavior to account for in browser tests of finance charts.
---

Wait until a Recharts bar has nonzero rendered geometry before hovering it for a tooltip assertion. When a filter returns to a previously loaded value, the query cache can update the chart without another HTTP response; verify the rendered chart for that transition instead of requiring a new request.

**Why:** The chart animates its bars, and query caching makes filter reversals behave differently from first-time selections.

**How to apply:** In browser tests, wait for a visible nonzero bar before pointer interactions. Assert request parameters and response values for a new filter; assert chart output when returning to a cached filter.
