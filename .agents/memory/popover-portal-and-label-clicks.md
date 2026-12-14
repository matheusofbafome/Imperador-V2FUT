---
name: Popovers in Field labels and Dialogs
description: Dropdowns and date/time pickers must render via portal outside Field labels and guard Radix Dialog/Sheet outside-pointer handlers.
---

Render custom dropdowns and pickers (`Select`, `DatePicker`, `MonthPicker`, `TimePicker`) through `FloatingPopover` (portal to `document.body` with `position: fixed`, viewport auto-flip, and `stopPropagation`), using `<button type="button">` for interactive options.

**Why:** `Field` wraps controls in a `<label>`. Rendering non-button `<div>` options inline inside `<label>` causes browser synthetic click forwarding to the trigger button, immediately reopening the menu after selection. Inline `position: absolute` popovers also get clipped by `overflow-hidden` cards and scrollable modals/sheets.

**How to apply:** Reuse `FloatingPopover` for any new custom picker/menu, and include `.c-cal-pop, .c-time-pop, .c-dselect-menu` guards in `onEscapeKeyDown`, `onPointerDownOutside`, and `onFocusOutside` on Radix `Dialog`/`Sheet` containers that host those controls.

When a floating popover appears inside a modal Radix `Dialog`, register its portaled node with `useFocusScopeBranch` from `@radix-ui/react-focus-scope`; the Dialog's outside-focus guard alone does not stop its focus scope from reclaiming focus. For an initial focus target, wait until the positioned popover is visible before focusing it.

**Why:** The modal FocusScope only treats registered branches as inside its focus boundary, and `FloatingPopover` starts hidden while it calculates viewport placement.

**How to apply:** Keep the popover node registered for the open lifetime and focus its first useful control only after positioning completes.
