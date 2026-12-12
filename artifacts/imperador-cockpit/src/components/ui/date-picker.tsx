import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ptBR } from 'date-fns/locale';
import { Calendar as SystemCalendar } from '@workspace/imperador-design-system/components/ui/calendar';
import { FloatingPopover } from './floating-popover';
import {
  fieldCls,
  leadIconCls,
  clearCls,
  triggerCls,
  triggerSize,
  labelCls,
  calPopCls,
  calHeadCls,
  calNavCls,
  calActionCls,
  monthGridCls,
  monthCellCls,
} from './picker-styles';

const MONTHS_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function parseIsoDate(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return undefined;
  }
  return date;
}

function formatIsoDate(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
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

  const selectedDate = useMemo(() => parseIsoDate(value), [value]);
  const initialMonth = useMemo(() => selectedDate ?? new Date(), [selectedDate]);
  const [viewMonth, setViewMonth] = useState(initialMonth);

  useEffect(() => {
    if (open) setViewMonth(initialMonth);
  }, [open, initialMonth]);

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
        <SystemCalendar
          mode="single"
          selected={selectedDate}
          month={viewMonth}
          onMonthChange={setViewMonth}
          onSelect={(date) => {
            if (!date) return;
            onChange(formatIsoDate(date));
            closeAndReturnFocus();
          }}
          locale={ptBR}
          weekStartsOn={0}
          className="!bg-transparent !p-0"
        />
        <div className="mt-2.5 flex justify-between gap-1.5 border-t border-border pt-2">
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
  const initialYear = useMemo(
    () => (/^\d{4}-\d{2}$/.test(value) ? Number(value.slice(0, 4)) : new Date().getFullYear()),
    [value],
  );
  const [year, setYear] = useState(initialYear);

  useEffect(() => {
    if (open) setYear(initialYear);
  }, [open, initialYear]);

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
