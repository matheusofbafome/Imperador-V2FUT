import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { FloatingPopover } from './floating-popover';
import {
  fieldCls, leadIconCls, clearCls, triggerCls, triggerSize, labelCls, calPopCls, calHeadCls, calNavCls, calWkCls, calDaysCls, calDayCls, calFootCls, calActionCls, monthGridCls, monthCellCls,
} from './picker-styles';

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
const MONTHS_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function formatBrDate(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatBrMonth(ym: string) {
  if (!/^\d{4}-\d{2}$/.test(ym)) return '';
  const [y, m] = ym.split('-');
  return `${MONTHS_SHORT[Number(m) - 1] ?? m}/${y}`;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'dd/mm/aaaa',
  disabled = false,
  compact = false,
  clearable = true,
  ariaLabel,
  style,
  testId,
}: {
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  clearable?: boolean;
  ariaLabel?: string;
  style?: CSSProperties;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const closeAndReturnFocus = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const initial = useMemo(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m] = value.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [value]);

  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);

  useEffect(() => {
    if (open) {
      setViewYear(initial.year);
      setViewMonth(initial.month);
    }
  }, [open, initial.year, initial.month]);

  const cells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevDays = new Date(viewYear, viewMonth, 0).getDate();
    const list: Array<{ iso: string; day: number; muted: boolean }> = [];
    for (let i = firstDow - 1; i >= 0; i--) {
      const d = prevDays - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      list.push({ iso: `${py}-${pad2(pm + 1)}-${pad2(d)}`, day: d, muted: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ iso: `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`, day: d, muted: false });
    }
    const rem = 42 - list.length;
    for (let d = 1; d <= rem; d++) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      list.push({ iso: `${ny}-${pad2(nm + 1)}-${pad2(d)}`, day: d, muted: true });
    }
    return list;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const today = todayIso();
  const display = formatBrDate(value);

  return (
    <div className={fieldCls} ref={rootRef} style={style}>
      <button
        ref={triggerRef}
        type="button"
        className={`${triggerCls} ${triggerSize(compact)}`}
        data-open={open}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((o) => !o);
        }}
      >
        <Calendar size={compact ? 13 : 14} className={leadIconCls} />
        <span className={`${labelCls} font-mono`} style={{ fontSize: compact ? 11.5 : 12.5 }} data-placeholder={!display}>
          {display || placeholder}
        </span>
      </button>
      {clearable && value && !disabled && (
        <button
          type="button"
          className={clearCls}
          aria-label="Limpar data"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onChange('');
            window.requestAnimationFrame(() => triggerRef.current?.focus());
          }}
        >
          <X size={12} />
        </button>
      )}

      <FloatingPopover
        open={open}
        anchorRef={triggerRef}
        rootRef={rootRef}
        onClose={close}
        minWidth={272}
        className={calPopCls}
        role="dialog"
        ariaLabel="Selecionar data"
      >
        <div className={calHeadCls}>
          <button
            type="button"
            className={calNavCls}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              shiftMonth(-1);
            }}
            aria-label="Mês anterior"
          >
            <ChevronLeft size={14} />
          </button>
          <strong className="text-[13px] font-semibold text-popover-foreground">{MONTHS[viewMonth]} {viewYear}</strong>
          <button
            type="button"
            className={calNavCls}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              shiftMonth(1);
            }}
            aria-label="Próximo mês"
          >
            <ChevronRight size={14} />
          </button>
        </div>
        <div className={calWkCls}>
          {WEEKDAYS.map((w, i) => <span key={i}>{w}</span>)}
        </div>
        <div className={calDaysCls}>
          {cells.map((c) => (
            <button
              key={c.iso}
              type="button"
              className={calDayCls}
              data-muted={c.muted}
              data-today={c.iso === today && c.iso !== value}
              data-selected={c.iso === value}
              aria-label={new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' }).format(new Date(`${c.iso}T12:00:00`))}
              aria-current={c.iso === today ? 'date' : undefined}
              aria-pressed={c.iso === value}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange(c.iso);
                closeAndReturnFocus();
              }}
            >
              {c.day}
            </button>
          ))}
        </div>
        <div className={calFootCls}>
          <button
            type="button"
            className={calActionCls}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onChange(today);
              closeAndReturnFocus();
            }}
          >
            Hoje
          </button>
          {clearable && value && (
            <button
              type="button"
              className={calActionCls}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
                closeAndReturnFocus();
              }}
            >
              Limpar
            </button>
          )}
        </div>
      </FloatingPopover>
    </div>
  );
}

export function MonthPicker({
  value,
  onChange,
  placeholder = 'mm/aaaa',
  disabled = false,
  ariaLabel,
  style,
  testId,
}: {
  value: string;
  onChange: (ym: string) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  style?: CSSProperties;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const closeAndReturnFocus = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);
  const [year, setYear] = useState(() => (/^\d{4}-\d{2}$/.test(value) ? Number(value.slice(0, 4)) : new Date().getFullYear()));

  const display = formatBrMonth(value);

  return (
    <div className={fieldCls} ref={rootRef} style={style}>
      <button
        ref={triggerRef}
        type="button"
        className={`${triggerCls} ${triggerSize(false)}`}
        data-open={open}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((o) => !o);
        }}
      >
        <Calendar size={14} className={leadIconCls} />
        <span className={`${labelCls} font-mono`} style={{ fontSize: 12.5 }} data-placeholder={!display}>
          {display || placeholder}
        </span>
      </button>
      {value && !disabled && (
        <button
          type="button"
          className={clearCls}
          aria-label="Limpar mês"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onChange('');
            window.requestAnimationFrame(() => triggerRef.current?.focus());
          }}
        >
          <X size={12} />
        </button>
      )}

      <FloatingPopover
        open={open}
        anchorRef={triggerRef}
        rootRef={rootRef}
        onClose={close}
        minWidth={240}
        className={calPopCls}
        role="dialog"
        ariaLabel="Selecionar mês"
      >
        <div className={calHeadCls}>
          <button
            type="button"
            className={calNavCls}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setYear((y) => y - 1);
            }}
            aria-label="Ano anterior"
          >
            <ChevronLeft size={14} />
          </button>
          <strong className="text-[13px] font-semibold text-popover-foreground">{year}</strong>
          <button
            type="button"
            className={calNavCls}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setYear((y) => y + 1);
            }}
            aria-label="Próximo ano"
          >
            <ChevronRight size={14} />
          </button>
        </div>
        <div className={monthGridCls}>
          {MONTHS_SHORT.map((m, idx) => {
            const ym = `${year}-${pad2(idx + 1)}`;
            return (
              <button
                key={ym}
                type="button"
                className={monthCellCls}
                data-selected={ym === value}
                aria-label={`${MONTHS_SHORT[idx]} ${year}`}
                aria-pressed={ym === value}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange(ym);
                  closeAndReturnFocus();
                }}
              >
                {m}
              </button>
            );
          })}
        </div>
      </FloatingPopover>
    </div>
  );
}
