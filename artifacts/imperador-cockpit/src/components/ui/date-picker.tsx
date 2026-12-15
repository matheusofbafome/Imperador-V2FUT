import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Calendar, X } from 'lucide-react';
import { ptBR } from 'date-fns/locale';
import { Calendar as SystemCalendar } from '@workspace/imperador-design-system/components/ui/calendar';
import { MonthPicker as SystemMonthPicker } from '@workspace/imperador-design-system/components/ui/month-picker';
import { FloatingPopover } from './floating-popover';
import {
  formatLocalDateAsIso,
  isValidIsoYearMonth,
  parseIsoLocalDate,
} from './date-picker-date';
import {
  fieldCls,
  leadIconCls,
  clearCls,
  triggerCls,
  triggerSize,
  labelCls,
  calPopCls,
  calActionCls,
} from './picker-styles';

const MONTHS_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const PT_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('pt-BR', { weekday: 'narrow' });

function formatBrDate(iso: string) {
  if (!parseIsoLocalDate(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatBrMonth(ym: string) {
  if (!isValidIsoYearMonth(ym)) return '';
  const [y, m] = ym.split('-');
  return `${MONTHS_SHORT[Number(m) - 1]}/${y}`;
}

function todayIso() {
  return formatLocalDateAsIso(new Date());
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

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    let attempts = 0;
    const focusWhenPositioned = () => {
      const popover = document.querySelector<HTMLElement>(
        '[role="dialog"][aria-label="Selecionar data"]',
      );
      const firstButton = popover?.querySelector<HTMLElement>('button');
      if (popover?.style.visibility === 'visible' && firstButton) {
        firstButton.focus();
        if (document.activeElement === firstButton || attempts >= 10) return;
        attempts += 1;
      }
      frame = window.requestAnimationFrame(focusWhenPositioned);
    };
    frame = window.requestAnimationFrame(focusWhenPositioned);
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const selectedDate = useMemo(() => parseIsoLocalDate(value), [value]);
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
        onEscape={closeAndReturnFocus}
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
            onChange(formatLocalDateAsIso(date));
            closeAndReturnFocus();
          }}
          locale={ptBR}
          formatters={{
            formatWeekdayName: (day) => PT_WEEKDAY_FORMATTER.format(day),
          }}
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
  const display = formatBrMonth(value);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    let attempts = 0;
    const focusWhenPositioned = () => {
      const popover = document.querySelector<HTMLElement>(
        '[role="dialog"][aria-label="Selecionar mês"]',
      );
      const firstButton = popover?.querySelector<HTMLElement>('button');
      if (popover?.style.visibility === 'visible' && firstButton) {
        firstButton.focus();
        if (document.activeElement === firstButton || attempts >= 10) return;
        attempts += 1;
      }
      frame = window.requestAnimationFrame(focusWhenPositioned);
    };
    frame = window.requestAnimationFrame(focusWhenPositioned);
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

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
        onEscape={closeAndReturnFocus}
        minWidth={240}
        className={calPopCls}
        role="dialog"
        ariaLabel="Selecionar mês"
      >
        <SystemMonthPicker
          value={value}
          locale="pt-BR"
          labels={{
            previousYear: 'Ano anterior',
            nextYear: 'Próximo ano',
            clear: 'Limpar',
          }}
          onChange={(month) => {
            onChange(month);
            closeAndReturnFocus();
          }}
          onClear={() => {
            onChange('');
            closeAndReturnFocus();
          }}
        />
      </FloatingPopover>
    </div>
  );
}
