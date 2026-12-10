import { useRef, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AlertTriangle, Inbox, RotateCw, X } from 'lucide-react';
import type { TaskPriority, TaskStatus } from '@imperador/contracts';
import { messageOf } from '@/lib/v1-api';
export { Select as DarkSelect, Select, DatePicker, MonthPicker, TimePicker, Checkbox, type SelectOption } from './ui';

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

export function PageHead({ kicker, title, sub, children }: { kicker: string; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="c-pagehead">
      <div>
        <div className="c-date"><span className="c-live-dot" /> {kicker}</div>
        <h1 tabIndex={-1} data-testid="text-page-title">{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="c-pagehead-actions">{children}</div>}
    </div>
  );
}

export function Skeleton({ rows = 4, h = 52 }: { rows?: number; h?: number }) {
  return (
    <div className="c-list" role="status" aria-label="Carregando conteúdo" aria-busy="true" data-testid="status-loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="c-skel" aria-hidden="true" style={{ height: h, opacity: 1 - i * 0.15 }} />
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="c-error" role="alert" data-testid="status-error">
      <AlertTriangle size={17} aria-hidden="true" />
      <span style={{ flex: 1 }}>{messageOf(error)}</span>
      <button className="c-secondary c-sm" onClick={onRetry} data-testid="button-retry">
        <RotateCw size={12} /> Tentar de novo
      </button>
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="c-empty" data-testid="status-empty">
      {icon ?? <Inbox size={18} />}
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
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
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : document.querySelector<HTMLElement>('[data-testid="text-page-title"], [data-testid="text-greeting"]');
  }
  wasOpen.current = open;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogPrimitive.Portal>
        {open && (
          <div className="c-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <DialogPrimitive.Content
              className="c-modal"
              aria-modal="true"
              aria-describedby={undefined}
              onEscapeKeyDown={(event) => {
                if (document.querySelector('.c-cal-pop, .c-time-pop, .c-dselect-menu')) {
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
              <div className="c-modal-head">
                <div style={{ flex: 1 }}>
                  {kicker && <small>{kicker}</small>}
                  <DialogPrimitive.Title asChild><h2>{title}</h2></DialogPrimitive.Title>
                </div>
                <DialogPrimitive.Close asChild>
                  <button className="c-iconbtn" aria-label={`Fechar ${title}`} data-testid="button-close-modal">
                    <X size={15} />
                  </button>
                </DialogPrimitive.Close>
              </div>
              <div className="c-modal-body">{children}</div>
              {footer && <div className="c-modal-foot">{footer}</div>}
            </DialogPrimitive.Content>
          </div>
        )}
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="c-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Stat({ tone, icon, label, value, detail, testid }: { tone: string; icon: ReactNode; label: string; value: ReactNode; detail?: ReactNode; testid: string }) {
  return (
    <div className="c-stat" data-tone={tone}>
      <div className="c-stat-label">{icon}{label}</div>
      <div className="c-stat-value" data-testid={testid}>{value}</div>
      {detail && <div className="c-stat-detail">{detail}</div>}
    </div>
  );
}
