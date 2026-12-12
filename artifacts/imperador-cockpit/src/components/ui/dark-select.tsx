import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { FloatingPopover } from './floating-popover';
import {
  fieldCls, triggerCls, triggerSize, labelCls, menuCls, optCls,
} from './picker-styles';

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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const triggerId = `dark-select-trigger-${id}`;
  const listboxId = `dark-select-listbox-${id}`;

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const idx = options.findIndex((o) => o.value === value);
    setHighlight(idx >= 0 ? idx : 0);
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
    <div className={fieldCls} ref={rootRef} style={style} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={`${triggerCls} ${triggerSize(compact)}`}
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
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((o) => !o);
        }}
      >
        <span className={labelCls} data-placeholder={!current}>
          {current ? current.label : placeholder}
        </span>
        <ChevronDown size={compact ? 13 : 14} className="flex-none text-muted-foreground transition-transform duration-150 group-data-[open=true]:rotate-180 group-data-[open=true]:text-primary" />
      </button>
      <FloatingPopover
        open={open}
        anchorRef={triggerRef}
        rootRef={rootRef}
        onClose={close}
        matchWidth
        minWidth={160}
        className={menuCls}
        id={listboxId}
        role="listbox"
        ariaLabelledBy={triggerId}
      >
        {options.map((opt, idx) => {
          const active = opt.value === value;
          return (
            <button
              type="button"
              key={`${opt.value}-${idx}`}
              id={`${listboxId}-option-${idx}`}
              role="option"
              tabIndex={-1}
              aria-selected={active}
              className={optCls}
              data-active={active}
              data-hl={highlight === idx}
              onMouseEnter={() => setHighlight(idx)}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange(opt.value);
                setOpen(false);
                window.requestAnimationFrame(() => triggerRef.current?.focus());
              }}
            >
              <span className="truncate">{opt.label}</span>
              {active && <Check size={13} className="flex-none text-primary" />}
            </button>
          );
        })}
      </FloatingPopover>
    </div>
  );
}
