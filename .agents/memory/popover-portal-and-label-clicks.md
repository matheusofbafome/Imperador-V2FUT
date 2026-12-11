---
name: Popovers in Field labels and Dialogs
description: Dropdowns and date/time pickers must render via portal outside Field labels and guard Radix Dialog/Sheet outside-pointer handlers.
---

Render custom dropdowns and pickers (`Select`, `DatePicker`, `MonthPicker`, `TimePicker`) through `FloatingPopover` (portal to `document.body` with `position: fixed`, viewport auto-flip, and `stopPropagation`), using `<button type="button">` for interactive options.

**Why:** `Field` wraps controls in a `<label>`. Rendering non-button `<div>` options inline inside `<label>` causes browser synthetic click forwarding to the trigger button, immediately reopening the menu after selection. Inline `position: absolute` popovers also get clipped by `overflow-hidden` cards and scrollable modals/sheets.

**How to apply:** Reuse `FloatingPopover` for any new custom picker/menu, and include `.c-cal-pop, .c-time-pop, .c-dselect-menu` guards in `onEscapeKeyDown`, `onPointerDownOutside`, and `onFocusOutside` on Radix `Dialog`/`Sheet` containers that host those controls.
