import { useRef, type ReactNode } from 'react';
import { AlertTriangle, Inbox, RotateCw, X } from 'lucide-react';
import { Alert, AlertDescription } from '@workspace/imperador-design-system/components/ui/alert';
import { Badge } from '@workspace/imperador-design-system/components/ui/badge';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@workspace/imperador-design-system/components/ui/dialog';
import { Skeleton as UiSkeleton } from '@workspace/imperador-design-system/components/ui/skeleton';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type { Scope, TaskPriority, TaskStatus } from '@imperador/contracts';
import { messageOf, scopeLabel } from '@/lib/v1-api';

export {
  Select as DarkSelect,
  Select,
  DatePicker,
  MonthPicker,
  TimePicker,
  Checkbox,
  type SelectOption,
} from './ui';

export const priorityLabel: Record<TaskPriority, string> = {
  none: 'Sem prioridade',
  low: 'Baixa',
  normal: 'Normal',
  high: 'Alta',
  urgent: 'Urgente',
};

export const statusLabel: Record<TaskStatus, string> = {
  inbox: 'Entrada',
  open: 'A fazer',
  in_progress: 'Em andamento',
  waiting: 'Aguardando',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};

export const tones = ['mint', 'sky', 'gold', 'violet'] as const;
export type Tone = (typeof tones)[number] | 'rose' | 'neutral';

const toneIconClasses: Record<string, string> = {
  mint: 'bg-chart-2/12 text-chart-2 border-chart-2/25',
  sky: 'bg-chart-4/12 text-chart-4 border-chart-4/25',
  gold: 'bg-chart-3/12 text-chart-3 border-chart-3/25',
  violet: 'bg-primary/12 text-primary border-primary/25',
  rose: 'bg-destructive/12 text-destructive border-destructive/25',
  neutral: 'bg-muted text-muted-foreground border-border',
};

const toneBadgeClasses: Record<string, string> = {
  mint: 'border-chart-2/30 bg-chart-2/10 text-chart-2',
  sky: 'border-chart-4/30 bg-chart-4/10 text-chart-4',
  gold: 'border-chart-3/30 bg-chart-3/10 text-chart-3',
  violet: 'border-primary/30 bg-primary/10 text-primary',
  rose: 'border-destructive/30 bg-destructive/10 text-destructive',
  neutral: 'border-border bg-muted/60 text-muted-foreground',
};

export const toneDotClasses: Record<string, string> = {
  mint: 'bg-chart-2',
  sky: 'bg-chart-4',
  gold: 'bg-chart-3',
  violet: 'bg-primary',
  rose: 'bg-destructive',
  neutral: 'bg-muted-foreground',
};

export const toneBarClasses: Record<string, string> = {
  mint: 'bg-chart-2',
  sky: 'bg-chart-4',
  gold: 'bg-chart-3',
  violet: 'bg-primary',
  rose: 'bg-destructive',
  neutral: 'bg-muted-foreground',
};

export function ToneBadge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'h-5 rounded-md px-2 font-mono text-[11px] font-medium uppercase tracking-[0.06em] whitespace-nowrap',
        toneBadgeClasses[tone] ?? toneBadgeClasses.neutral,
        className,
      )}
    >
      {children}
    </Badge>
  );
}

export function PriorityBadge({
  priority,
  className,
}: {
  priority: TaskPriority;
  className?: string;
}) {
  const tone: Tone =
    priority === 'urgent'
      ? 'rose'
      : priority === 'high'
        ? 'gold'
        : priority === 'normal'
          ? 'sky'
          : 'neutral';
  return (
    <ToneBadge tone={tone} className={className}>
      {priorityLabel[priority]}
    </ToneBadge>
  );
}

export function ScopeBadge({
  scope,
  className,
}: {
  scope: Scope;
  className?: string;
}) {
  return (
    <ToneBadge tone={scope === 'pessoal' ? 'mint' : 'sky'} className={className}>
      {scopeLabel(scope)}
    </ToneBadge>
  );
}

export function PageHead({
  kicker,
  title,
  sub,
  children,
  titleTestId = 'text-page-title',
}: {
  kicker: string;
  title: string;
  sub?: ReactNode;
  children?: ReactNode;
  titleTestId?: string;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.11em] text-muted-foreground">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
          <span className="truncate">{kicker}</span>
        </div>
        <h1
          tabIndex={-1}
          data-testid={titleTestId}
          className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground focus:outline-none md:text-[28px] md:leading-tight"
        >
          {title}
        </h1>
        {sub ? (
          <p className="mt-1 text-sm text-muted-foreground">{sub}</p>
        ) : null}
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}

export function Skeleton({ rows = 4, h = 52 }: { rows?: number; h?: number }) {
  return (
    <div
      className="grid gap-2.5"
      role="status"
      aria-label="Carregando conteúdo"
      aria-busy="true"
      data-testid="status-loading"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <UiSkeleton
          key={i}
          aria-hidden="true"
          className="w-full rounded-lg"
          style={{ height: h, opacity: Math.max(0.35, 1 - i * 0.14) }}
        />
      ))}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <Alert
      variant="destructive"
      role="alert"
      data-testid="status-error"
      className="flex flex-wrap items-center gap-3 rounded-xl border-destructive/40 bg-destructive/10 px-4 py-3 text-destructive"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <AlertDescription className="min-w-0 flex-1 text-xs font-medium text-foreground">
        {messageOf(error)}
      </AlertDescription>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRetry}
        className="h-8 border-destructive/40 bg-card text-foreground hover:bg-accent"
        data-testid="button-retry"
      >
        <RotateCw className="h-3.5 w-3.5" />
        Tentar de novo
      </Button>
    </Alert>
  );
}

export function Empty({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/50 px-6 py-8 text-center"
      data-testid="status-empty"
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="flex flex-col items-center gap-2"
      >
        <div
          aria-hidden="true"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted/60 text-muted-foreground"
        >
          {icon ?? <Inbox className="h-4 w-4" />}
        </div>
        <strong className="text-sm font-semibold text-foreground">{title}</strong>
        {children ? (
          <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
            {children}
          </p>
        ) : null}
      </div>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  kicker,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  kicker?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const wasOpen = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  if (open && !wasOpen.current) {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : document.querySelector<HTMLElement>(
            '[data-testid="text-page-title"], [data-testid="text-greeting"]',
          );
  }
  wasOpen.current = open;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-w-[640px] gap-0 overflow-hidden border-border bg-popover p-0 text-popover-foreground shadow-xl [&>button]:hidden"
        onEscapeKeyDown={(event) => {
          if (
            document.querySelector('[data-floating-popover]')
          ) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (
            (event.target as HTMLElement | null)?.closest(
              '[data-floating-popover]',
            )
          ) {
            event.preventDefault();
          }
        }}
        onFocusOutside={(event) => {
          if (
            (event.target as HTMLElement | null)?.closest(
              '[data-floating-popover]',
            )
          ) {
            event.preventDefault();
          }
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocusRef.current?.isConnected) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
      >
        <DialogHeader className="flex flex-row items-center justify-between gap-3 space-y-0 border-b border-border px-5 py-4 text-left">
          <div className="min-w-0 flex-1">
            {kicker ? (
              <div className="mb-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {kicker}
              </div>
            ) : null}
            <DialogTitle className="text-base font-semibold tracking-tight text-foreground">
              {title}
            </DialogTitle>
          </div>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={`Fechar ${title}`}
              data-testid="button-close-modal"
            >
              <X className="h-4 w-4" />
            </Button>
          </DialogClose>
        </DialogHeader>
        <div className="grid max-h-[74vh] content-start gap-4 overflow-y-auto px-5 py-4">
          {children}
        </div>
        {footer ? (
          <DialogFooter className="border-t border-border px-5 py-3">
            {footer}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid content-start gap-1.5">
      <span className="font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

export function Stat({
  tone,
  icon,
  label,
  value,
  detail,
  testid,
}: {
  tone: string;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  testid: string;
}) {
  return (
    <div className="flex h-full min-h-[118px] flex-col justify-between rounded-xl border border-border bg-card p-5 transition-colors hover:border-border/80">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
          {label}
        </span>
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
            toneIconClasses[tone] ?? toneIconClasses.neutral,
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
      </div>
      <div
        className="mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground"
        data-testid={testid}
      >
        {value}
      </div>
      <div className="mt-1.5 min-h-[16px] truncate text-xs text-muted-foreground">
        {detail ?? '\u00A0'}
      </div>
    </div>
  );
}
