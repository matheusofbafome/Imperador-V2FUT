import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Clock, X } from 'lucide-react';
import { FloatingPopover } from './floating-popover';
import {
  fieldCls, leadIconCls, clearCls, triggerCls, triggerSize, labelCls, timePopCls, timePresetsCls, timePresetCls, timeColsCls, timeColHeadCls, timeListCls, timeCellCls,
} from './picker-styles';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];
const PRESETS = ['08:00', '09:00', '14:00', '18:00', '20:00'];

export function TimePicker({
  value,
  onChange,
  placeholder = 'hh:mm',
  disabled = false,
  compact = false,
  clearable = true,
  ariaLabel,
  style,
  testId,
}: {
  value: string;
  onChange: (hhmm: string) => void;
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
  const focusOnOpenRef = useRef(false);
  const close = useCallback(() => setOpen(false), []);
  const closeAndReturnFocus = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);
  const focusFirstOption = useCallback((popover: HTMLDivElement) => {
    if (!focusOnOpenRef.current) return;
    const firstOption = popover.querySelector<HTMLElement>("button");
    if (!firstOption) return;
    // Let the dialog commit its registered focus branch before moving focus.
    window.setTimeout(() => {
      if (!focusOnOpenRef.current || !firstOption.isConnected) return;
      focusOnOpenRef.current = false;
      firstOption.focus();
    }, 0);
  }, []);

  const [hh, mm] = /^\d{2}:\d{2}$/.test(value) ? value.split(':') : ['09', '00'];

  return (
    <div className={fieldCls} ref={rootRef} style={style}>
      <button
        ref={triggerRef}
        type="button"
        className={`${triggerCls} ${triggerSize(compact)}`}
        data-compact={compact}
        data-open={open}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) {
            const next = !open;
            focusOnOpenRef.current = next;
            setOpen(next);
          }
        }}
      >
        <Clock size={compact ? 13 : 14} className={leadIconCls} />
        <span className={`${labelCls} font-mono text-meta`} data-placeholder={!value}>
          {value || placeholder}
        </span>
      </button>
      {clearable && value && !disabled && (
        <button
          type="button"
          className={clearCls}
          aria-label="Limpar horário"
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
        onPositioned={focusFirstOption}
        minWidth={240}
        className={timePopCls}
        role="dialog"
        ariaLabel="Selecionar horário"
      >
        <div className={timePresetsCls}>
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={timePresetCls}
              data-selected={value === p}
              aria-pressed={value === p}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange(p);
                closeAndReturnFocus();
              }}
            >
              {p}
            </button>
          ))}
        </div>
        <div className={timeColsCls}>
          <div role="group" aria-label="Selecionar hora">
            <div className={timeColHeadCls}>Hora</div>
            <div className={timeListCls}>
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  className={timeCellCls}
                  data-selected={value ? hh === h : false}
                  aria-label={`${Number(h)} horas`}
                  aria-pressed={value ? hh === h : false}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onChange(`${h}:${value ? mm : '00'}`);
                  }}
                >
                  {h}
                </button>
              ))}
            </div>
          </div>
          <div role="group" aria-label="Selecionar minutos">
            <div className={timeColHeadCls}>Min</div>
            <div className={timeListCls}>
              {MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={timeCellCls}
                  data-selected={value ? mm === m : false}
                  aria-label={`${Number(m)} minutos`}
                  aria-pressed={value ? mm === m : false}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onChange(`${value ? hh : '09'}:${m}`);
                    closeAndReturnFocus();
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
      </FloatingPopover>
    </div>
  );
}
