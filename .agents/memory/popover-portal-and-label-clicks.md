---
name: Popovers in Field labels and Dialogs
description: Dropdowns and date/time pickers must render via portal outside Field labels and guard Radix Dialog/Sheet outside-pointer handlers.
---

Render custom dropdowns and pickers (`Select`, `DatePicker`, `MonthPicker`, `TimePicker`) through `FloatingPopover` (portal to `document.body` with `position: fixed`, viewport auto-flip, and `stopPropagation`), using `<button type="button">` for interactive options.

**Why:** `Field` wraps controls in a `<label>`. Rendering non-button `<div>` options inline inside `<label>` causes browser synthetic click forwarding to the trigger button, immediately reopening the menu after selection. Inline `position: absolute` popovers also get clipped by `overflow-hidden` cards and scrollable modals/sheets.

**How to apply:** Reuse `FloatingPopover` for any new custom picker/menu, and include `.c-cal-pop, .c-time-pop, .c-dselect-menu` guards in `onEscapeKeyDown`, `onPointerDownOutside`, and `onFocusOutside` on Radix `Dialog`/`Sheet` containers that host those controls.

When a floating popover appears inside a modal Radix `Dialog`, register its portaled node with `useFocusScopeBranch` from `@radix-ui/react-focus-scope`; the Dialog's outside-focus guard alone does not stop its focus scope from reclaiming focus. Initial focus must wait until the positioned popover is visible and the Dialog has committed the updated branch list.

**Why:** Branch registration runs in an effect and updates the Dialog's branch list through state. Focusing in the same effect can still be redirected by the previous focus boundary, even after the popover is visible.

**How to apply:** Keep the popover node registered for the open lifetime. Gate initial focus on both positioning and the committed branch registration; avoid repeated animation-frame retries.
