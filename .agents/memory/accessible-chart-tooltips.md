---
name: Accessible custom chart tooltips
description: Recharts 2.x keyboard navigation and accessible announcements for custom tooltip components.
---

When a Recharts categorical chart uses `accessibilityLayer`, it becomes keyboard-navigable, but custom tooltip content does not automatically inherit the live-region behavior of Recharts' default tooltip content. The custom tooltip must explicitly expose its text as a live status announcement. Include zero-valued series too, since zero is meaningful chart data.

**Why:** Recharts handles keyboard movement at the chart level, while custom content replaces the built-in component that normally applies the announcement semantics.

**How to apply:** When supplying custom tooltip content to an accessible chart, forward the tooltip's accessibility setting into that component and expose its current content through an atomic live status region.
