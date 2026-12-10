import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  value,
  onChange,
  options,
  placeholder = 'Selecionar...',
  disabled = false,
  compact = false,
  ariaLabel,
  style,
  testId,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  style?: CSSProperties;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const triggerId = `dark-select-trigger-${id}`;
  const listboxId = `dark-select-listbox-${id}`;

  useEffect(() => {
    if (!open) return;
    const idx = options.findIndex((o) => o.value === value);
    setHighlight(idx >= 0 ? idx : 0);
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open, options, value]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => (h + 1) % Math.max(1, options.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => (h - 1 + Math.max(1, options.length)) % Math.max(1, options.length));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHighlight(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHighlight(Math.max(0, options.length - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const opt = options[highlight];
      if (opt) {
        onChange(opt.value);
        setOpen(false);
      }
    }
  };

  const current = options.find((o) => o.value === value);

  return (
    <div className="c-ui-field" ref={rootRef} style={style} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="c-dselect-btn"
        data-compact={compact}
        data-open={open}
        disabled={disabled}
        aria-label={ariaLabel}
        id={triggerId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && highlight >= 0 && highlight < options.length ? `${listboxId}-option-${highlight}` : undefined}
        data-testid={testId}
        onClick={() => !disabled && setOpen((o) => !o)}
      >
        <span className="c-dselect-label" data-placeholder={!current}>
          {current ? current.label : placeholder}
        </span>
        <ChevronDown size={compact ? 13 : 14} className="c-dselect-chev" />
      </button>
      {open && (
        <div className="c-dselect-menu c-pop-in" id={listboxId} role="listbox" aria-labelledby={triggerId}>
          {options.map((opt, idx) => {
            const active = opt.value === value;
            return (
              <div
                key={`${opt.value}-${idx}`}
                id={`${listboxId}-option-${idx}`}
                role="option"
                tabIndex={-1}
                aria-selected={active}
                className="c-dselect-opt"
                data-active={active}
                data-hl={highlight === idx}
                onMouseEnter={() => setHighlight(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="c-dselect-opt-text">{opt.label}</span>
                {active && <Check size={13} className="c-dselect-check" />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
