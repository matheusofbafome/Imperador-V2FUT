// Shared Tailwind class sets for portal pickers, built on Design System tokens.
export const fieldCls = 'relative w-full min-w-0';
export const leadIconCls = 'flex-none text-muted-foreground';
export const clearCls =
  'absolute right-2 top-1/2 z-[2] inline-flex size-[18px] -translate-y-1/2 items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';
export const triggerCls =
  'group inline-flex w-full items-center justify-between gap-2 border border-input bg-background text-left text-foreground transition-[border-color,background-color,box-shadow] enabled:hover:border-ring/55 enabled:hover:bg-accent/35 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 data-[open=true]:border-ring data-[open=true]:ring-2 data-[open=true]:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-45 has-[+button]:pr-9';
export const triggerSize = (compact: boolean) =>
  compact ? 'h-[30px] rounded-md pl-2.5 pr-2 text-[11.5px]' : 'h-9 rounded-lg pl-3 pr-2.5 text-[13px]';
export const labelCls =
  'min-w-0 flex-1 truncate data-[placeholder=true]:text-muted-foreground';
export const popAnim =
  'animate-in fade-in-0 zoom-in-[0.98] slide-in-from-top-1 duration-150';
export const popSurface =
  'rounded-lg border border-border bg-popover text-popover-foreground shadow-xl dark:shadow-2xl';
export const calPopCls = `w-[272px] p-3 ${popSurface} ${popAnim}`;
export const timePopCls = `w-[236px] p-2.5 ${popSurface} ${popAnim}`;
export const menuCls = `grid max-h-[250px] min-w-[180px] gap-0.5 overflow-y-auto p-1 ${popSurface} ${popAnim}`;
export const optCls =
  'flex min-h-[34px] w-full items-center justify-between gap-2 rounded-md border-0 bg-transparent px-3 py-2 text-left text-[12.5px] text-popover-foreground transition-colors hover:bg-accent hover:text-accent-foreground data-[hl=true]:bg-accent data-[hl=true]:text-accent-foreground data-[active=true]:bg-primary/15 data-[active=true]:font-semibold data-[active=true]:text-primary';
export const calHeadCls = 'mb-2.5 flex items-center justify-between';
export const calNavCls =
  'grid size-7 place-items-center rounded-md border border-border bg-muted text-foreground transition-colors hover:border-ring/50 hover:bg-accent';
export const calWkCls = 'mb-1 grid grid-cols-7 gap-0.5 text-center font-mono text-[10px] text-muted-foreground';
export const calDaysCls = 'grid grid-cols-7 gap-0.5';
export const calDayCls =
  'h-8 rounded-md border border-transparent bg-transparent font-mono text-xs text-popover-foreground transition-colors hover:bg-accent hover:text-accent-foreground data-[muted=true]:text-muted-foreground/55 data-[today=true]:border-primary/55 data-[today=true]:text-primary data-[selected=true]:border-primary data-[selected=true]:bg-primary data-[selected=true]:font-semibold data-[selected=true]:text-primary-foreground';
export const calFootCls = 'mt-2.5 flex justify-between gap-1.5 border-t border-border pt-2';
export const calActionCls =
  'h-7 rounded-md border border-border bg-muted px-2.5 text-[11.5px] font-medium text-foreground hover:border-primary hover:text-primary';
export const monthGridCls = 'grid grid-cols-3 gap-1.5';
export const monthCellCls =
  'h-[34px] rounded-md border border-border bg-muted/60 text-xs font-medium text-popover-foreground hover:bg-accent hover:text-accent-foreground data-[selected=true]:border-primary data-[selected=true]:bg-primary data-[selected=true]:font-semibold data-[selected=true]:text-primary-foreground';
export const timePresetsCls = 'mb-2 flex flex-wrap gap-1 border-b border-border pb-2';
export const timePresetCls =
  'h-6 rounded-[5px] border border-border bg-muted px-[7px] font-mono text-[10.5px] text-foreground hover:border-primary hover:text-primary data-[selected=true]:border-primary data-[selected=true]:bg-primary data-[selected=true]:font-semibold data-[selected=true]:text-primary-foreground';
export const timeColsCls = 'grid grid-cols-2 gap-2';
export const timeColHeadCls = 'mb-1 text-center font-mono text-[9.5px] uppercase tracking-[0.08em] text-muted-foreground';
export const timeListCls = 'grid max-h-44 gap-0.5 overflow-y-auto pr-0.5';
export const timeCellCls =
  'h-7 rounded-[5px] border-0 bg-transparent font-mono text-xs text-popover-foreground hover:bg-accent hover:text-accent-foreground data-[selected=true]:bg-primary data-[selected=true]:font-semibold data-[selected=true]:text-primary-foreground';
