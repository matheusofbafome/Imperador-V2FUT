import { useCallback, useRef, useState, type CSSProperties } from 'react';
import { Clock, X } from 'lucide-react';
import { FloatingPopover } from './floating-popover';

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
  const close = useCallback(() => setOpen(false), []);
  const closeAndReturnFocus = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const [hh, mm] = /^\d{2}:\d{2}$/.test(value) ? value.split(':') : ['09', '00'];

  return (
    <div className="c-ui-field" ref={rootRef} style={style}>
      <button
        ref={triggerRef}
        type="button"
        className="c-dselect-btn"
        data-compact={compact}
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
        <Clock size={compact ? 13 : 14} className="c-ui-lead-icon" />
        <span className="c-dselect-label c-mono" style={{ fontSize: compact ? 11.5 : 12.5 }} data-placeholder={!value}>
          {value || placeholder}
        </span>
      </button>
      {clearable && value && !disabled && (
        <button
          type="button"
          className="c-ui-clear c-ui-clear-button"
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
        minWidth={240}
        className="c-time-pop c-pop-in"
        role="dialog"
        ariaLabel="Selecionar horário"
      >
        <div className="c-time-presets">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className="c-time-preset"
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
        <div className="c-time-cols">
          <div className="c-time-col" role="group" aria-label="Selecionar hora">
            <div className="c-time-col-head">Hora</div>
            <div className="c-time-list">
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  className="c-time-cell"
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
          <div className="c-time-col" role="group" aria-label="Selecionar minutos">
            <div className="c-time-col-head">Min</div>
            <div className="c-time-list">
              {MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="c-time-cell"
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
