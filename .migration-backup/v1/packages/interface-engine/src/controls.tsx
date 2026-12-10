import {
  useCallback,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type AriaAttributes,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
  type TextareaHTMLAttributes,
} from 'react';
import * as Select from '@radix-ui/react-select';
import * as Checkbox from '@radix-ui/react-checkbox';
import * as Switch from '@radix-ui/react-switch';
import * as Dialog from '@radix-ui/react-dialog';
import { Slot } from '@radix-ui/react-slot';
import { isolateOutside } from './modal-isolation';
import { Check, ChevronDown, ChevronUp, Minus, X } from 'lucide-react';

interface Markers {
  'data-tour-id'?: string;
  'data-testid'?: string;
}

/** File selection stays inside the engine; it never uploads or reads a file by itself. */
export function FileField({
  label,
  accept,
  disabled,
  fileName,
  onSelect,
}: {
  label: string;
  accept: string;
  disabled?: boolean;
  fileName?: string;
  onSelect(file: File | null): void;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="engine-file-field">
      <input
        ref={field}
        type="file"
        accept={accept}
        disabled={disabled}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => onSelect(event.target.files?.[0] ?? null)}
      />
      <Button
        disabled={disabled}
        onClick={() => {
          if (field.current) {
            field.current.value = '';
            field.current.click();
          }
        }}
      >
        {label}
      </Button>
      <span className="engine-file-name">{fileName || 'Nenhum arquivo selecionado'}</span>
    </div>
  );
}

/** A quiet, keyboard-operated disclosure; values remain mounted while collapsed. */
export function Disclosure({
  label,
  children,
  defaultOpen = false,
}: {
  label: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="engine-disclosure">
      <Button variant="text" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {open ? (
          <ChevronUp size={16} strokeWidth={1.5} aria-hidden />
        ) : (
          <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
        )}
        {label}
      </Button>
      <div id={id} hidden={!open} className="engine-disclosure-content">
        {children}
      </div>
    </div>
  );
}

/** Closed tab control. Automatic keyboard activation is safe for local projections. */
export function TabGroup<T extends string>({
  label,
  value,
  options,
  onValueChange,
  children,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onValueChange(value: T): void;
  children: ReactNode;
}) {
  const id = useId();
  const tabs = useRef(new Map<T, HTMLButtonElement>());
  const active = options.some((option) => option.value === value) ? value : options[0]?.value;
  return (
    <div className="engine-tabs">
      <div role="tablist" aria-label={label} className="engine-tab-list">
        {options.map((option, index) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            className="engine-tab"
            id={`${id}-${option.value}`}
            aria-controls={`${id}-panel`}
            aria-selected={active === option.value}
            tabIndex={active === option.value ? 0 : -1}
            ref={(node) => {
              if (node) tabs.current.set(option.value, node);
              else tabs.current.delete(option.value);
            }}
            onClick={() => onValueChange(option.value)}
            onKeyDown={(event) => {
              const target =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? options.length - 1
                    : event.key === 'ArrowRight'
                      ? (index + 1) % options.length
                      : event.key === 'ArrowLeft'
                        ? (index - 1 + options.length) % options.length
                        : null;
              if (target === null) return;
              event.preventDefault();
              const next = options[target].value;
              onValueChange(next);
              tabs.current.get(next)?.focus();
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${active}`}
        tabIndex={0}
        className="engine-tab-panel"
      >
        {children}
      </div>
    </div>
  );
}
type Accessible = Pick<
  AriaAttributes,
  | 'aria-label'
  | 'aria-labelledby'
  | 'aria-describedby'
  | 'aria-invalid'
  | 'aria-required'
  | 'aria-busy'
>;
type NativeButton = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  | 'id'
  | 'name'
  | 'value'
  | 'type'
  | 'disabled'
  | 'onClick'
  | 'onFocus'
  | 'onBlur'
  | 'onKeyDown'
  | 'onKeyUp'
  | 'onPointerDown'
  | 'form'
  | 'title'
  | 'tabIndex'
  | 'autoFocus'
  | 'aria-label'
  | 'aria-labelledby'
  | 'aria-describedby'
  | 'aria-controls'
  | 'aria-expanded'
  | 'aria-pressed'
  | 'aria-busy'
  | 'aria-haspopup'
>;
export type ButtonProps = NativeButton &
  Markers & {
    children?: ReactNode;
    variant?: 'primary' | 'secondary' | 'text';
    size?: 'default' | 'compact';
  } & (
    { asChild?: false; ref?: Ref<HTMLButtonElement> } | { asChild: true; ref?: Ref<HTMLElement> }
  );

export function Button(props: ButtonProps) {
  const Component = props.asChild ? Slot : 'button';
  const control = (
    <Component
      ref={props.ref as Ref<HTMLButtonElement>}
      className="engine-button"
      data-variant={props.variant ?? 'secondary'}
      data-size={props.size ?? 'default'}
      id={props.id}
      name={props.name}
      value={props.value}
      type={props.asChild ? undefined : (props.type ?? 'button')}
      disabled={props.asChild ? undefined : props.disabled}
      aria-disabled={props.disabled || undefined}
      tabIndex={props.asChild && props.disabled ? -1 : props.tabIndex}
      title={props.title}
      form={props.form}
      autoFocus={props.autoFocus}
      onClick={(event) => {
        if (props.disabled) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        props.onClick?.(event);
      }}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
      onKeyDown={props.onKeyDown}
      onKeyUp={props.onKeyUp}
      onPointerDown={props.onPointerDown}
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
      aria-describedby={props['aria-describedby']}
      aria-controls={props['aria-controls']}
      aria-expanded={props['aria-expanded']}
      aria-pressed={props['aria-pressed']}
      aria-busy={props['aria-busy']}
      aria-haspopup={props['aria-haspopup']}
      data-tour-id={props['data-tour-id']}
      data-testid={props['data-testid']}
    >
      {props.children}
    </Component>
  );
  return props.asChild ? (
    <span
      className="engine-button-slot"
      onClickCapture={(event) => {
        if (props.disabled) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDownCapture={(event) => {
        if (props.disabled && ['Enter', ' '].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {control}
    </span>
  ) : (
    control
  );
}

/** Native inert complements Radix's aria-hidden and preserves nested/preexisting locks. */
function useOutsideInert(open: boolean) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const release = useRef<(() => void) | null>(null);
  const clear = useCallback(() => {
    release.current?.();
    release.current = null;
  }, []);
  useLayoutEffect(() => {
    if (!open || !element?.isConnected) {
      clear();
      return;
    }
    const cleanup = isolateOutside(element);
    release.current = cleanup;
    return () => {
      cleanup();
      if (release.current === cleanup) release.current = null;
    };
  }, [open, element, clear]);
  return { ref: setElement, clear };
}

type TextNative = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  | 'id'
  | 'name'
  | 'value'
  | 'defaultValue'
  | 'onChange'
  | 'onBlur'
  | 'onFocus'
  | 'onKeyDown'
  | 'onKeyUp'
  | 'onInvalid'
  | 'disabled'
  | 'required'
  | 'readOnly'
  | 'minLength'
  | 'maxLength'
  | 'min'
  | 'max'
  | 'step'
  | 'pattern'
  | 'placeholder'
  | 'autoComplete'
  | 'autoFocus'
  | 'spellCheck'
  | 'enterKeyHint'
  | 'inputMode'
  | 'form'
  | 'tabIndex'
  | 'title'
>;
export type TextFieldProps = TextNative &
  Accessible &
  Markers & {
    ref?: Ref<HTMLInputElement>;
    type?: 'text' | 'email' | 'password' | 'search' | 'tel' | 'url' | 'number';
    size?: 'default' | 'compact';
  };
export function TextField(props: TextFieldProps) {
  return (
    <input
      ref={props.ref}
      className="engine-text-field"
      data-size={props.size ?? 'default'}
      type={props.type ?? 'text'}
      id={props.id}
      name={props.name}
      value={props.value}
      defaultValue={props.defaultValue}
      onChange={props.onChange}
      onBlur={props.onBlur}
      onFocus={props.onFocus}
      onKeyDown={props.onKeyDown}
      onKeyUp={props.onKeyUp}
      onInvalid={props.onInvalid}
      disabled={props.disabled}
      required={props.required}
      readOnly={props.readOnly}
      minLength={props.minLength}
      maxLength={props.maxLength}
      min={props.min}
      max={props.max}
      step={props.step}
      pattern={props.pattern}
      placeholder={props.placeholder}
      autoComplete={props.autoComplete}
      autoFocus={props.autoFocus}
      spellCheck={props.spellCheck}
      enterKeyHint={props.enterKeyHint}
      inputMode={props.inputMode}
      form={props.form}
      tabIndex={props.tabIndex}
      title={props.title}
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
      aria-describedby={props['aria-describedby']}
      aria-invalid={props['aria-invalid']}
      aria-required={props['aria-required']}
      aria-busy={props['aria-busy']}
      data-tour-id={props['data-tour-id']}
      data-testid={props['data-testid']}
    />
  );
}
type AreaNative = Pick<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  | 'id'
  | 'name'
  | 'value'
  | 'defaultValue'
  | 'onChange'
  | 'onBlur'
  | 'onFocus'
  | 'onKeyDown'
  | 'onKeyUp'
  | 'onInvalid'
  | 'disabled'
  | 'required'
  | 'readOnly'
  | 'minLength'
  | 'maxLength'
  | 'rows'
  | 'placeholder'
  | 'autoComplete'
  | 'autoFocus'
  | 'spellCheck'
  | 'enterKeyHint'
  | 'inputMode'
  | 'form'
  | 'tabIndex'
  | 'title'
>;
export type TextAreaFieldProps = AreaNative &
  Accessible &
  Markers & { ref?: Ref<HTMLTextAreaElement> };
export function TextAreaField(props: TextAreaFieldProps) {
  return (
    <textarea
      ref={props.ref}
      className="engine-text-area"
      id={props.id}
      name={props.name}
      value={props.value}
      defaultValue={props.defaultValue}
      onChange={props.onChange}
      onBlur={props.onBlur}
      onFocus={props.onFocus}
      onKeyDown={props.onKeyDown}
      onKeyUp={props.onKeyUp}
      onInvalid={props.onInvalid}
      disabled={props.disabled}
      required={props.required}
      readOnly={props.readOnly}
      minLength={props.minLength}
      maxLength={props.maxLength}
      rows={props.rows ?? 4}
      placeholder={props.placeholder}
      autoComplete={props.autoComplete}
      autoFocus={props.autoFocus}
      spellCheck={props.spellCheck}
      enterKeyHint={props.enterKeyHint}
      inputMode={props.inputMode}
      form={props.form}
      tabIndex={props.tabIndex}
      title={props.title}
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
      aria-describedby={props['aria-describedby']}
      aria-invalid={props['aria-invalid']}
      aria-required={props['aria-required']}
      aria-busy={props['aria-busy']}
      data-tour-id={props['data-tour-id']}
      data-testid={props['data-testid']}
    />
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}
export interface SelectFieldProps extends Accessible, Markers {
  id?: string;
  name?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  ref?: Ref<HTMLButtonElement>;
  size?: 'default' | 'compact';
  autoComplete?: string;
  onFocus?: ButtonHTMLAttributes<HTMLButtonElement>['onFocus'];
  onBlur?: ButtonHTMLAttributes<HTMLButtonElement>['onBlur'];
}
export function SelectField(props: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const isolate = useOutsideInert(open);
  const identity = useId(),
    errorId = `${identity}-select-error`;
  const trigger = useRef<HTMLButtonElement>(null);
  useImperativeHandle(props.ref, () => trigger.current!, []);
  const [invalid, setInvalid] = useState(false);
  const hasError = invalid && !props.value;
  const describedBy =
    [props['aria-describedby'], hasError ? errorId : null].filter(Boolean).join(' ') || undefined;
  if (
    props.options.some((option) => !option.value || !option.label.trim()) ||
    new Set(props.options.map((option) => option.value)).size !== props.options.length
  )
    throw new Error(
      'Cada opção precisa ter valor único e rótulo; use placeholder para a seleção vazia.',
    );
  const selected = props.options.find((option) => option.value === props.value);
  return (
    <div
      className="engine-select-field"
      data-size={props.size ?? 'default'}
      onInvalidCapture={(event) => {
        event.preventDefault();
        setInvalid(true);
        trigger.current?.focus();
      }}
    >
      <Select.Root
        open={open}
        onOpenChange={setOpen}
        value={props.value}
        onValueChange={(value) => {
          setInvalid(false);
          props.onValueChange(value);
        }}
        disabled={props.disabled}
        required={props.required}
        name={props.name}
        autoComplete={props.autoComplete}
      >
        <Select.Trigger
          ref={trigger}
          id={props.id}
          className="engine-select-trigger"
          data-size={props.size ?? 'default'}
          onFocus={props.onFocus}
          onBlur={props.onBlur}
          aria-label={props['aria-label']}
          aria-labelledby={props['aria-labelledby']}
          aria-describedby={describedBy}
          aria-invalid={hasError || props['aria-invalid'] || undefined}
          aria-required={props.required || props['aria-required']}
          aria-busy={props['aria-busy']}
          data-tour-id={props['data-tour-id']}
          data-testid={props['data-testid']}
        >
          <Select.Value placeholder={props.placeholder ?? 'Escolha uma opção'}>
            {selected?.label ??
              (props.value ? 'Opção indisponível' : (props.placeholder ?? 'Escolha uma opção'))}
          </Select.Value>
          <Select.Icon className="engine-select-icon">
            <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            ref={isolate.ref}
            className="engine-select-content engine-host"
            position="popper"
            sideOffset={8}
            collisionPadding={16}
            align="start"
            onCloseAutoFocus={(event) => {
              isolate.clear();
              event.preventDefault();
              trigger.current?.focus({ preventScroll: true });
            }}
          >
            <Select.ScrollUpButton className="engine-select-scroll">
              <ChevronUp size={16} strokeWidth={1.5} aria-hidden />
            </Select.ScrollUpButton>
            <Select.Viewport className="engine-select-viewport">
              {props.options.length ? (
                props.options.map((option) => (
                  <Select.Item
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    className="engine-select-item"
                  >
                    <Select.ItemText>{option.label}</Select.ItemText>
                    <Select.ItemIndicator className="engine-select-indicator">
                      <Check size={16} strokeWidth={1.5} aria-hidden />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))
              ) : (
                <p className="engine-field-help">Sem opções disponíveis.</p>
              )}
            </Select.Viewport>
            <Select.ScrollDownButton className="engine-select-scroll">
              <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
            </Select.ScrollDownButton>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
      {hasError && (
        <p id={errorId} className="engine-field-error" role="alert">
          Escolha uma opção.
        </p>
      )}
    </div>
  );
}

interface ToggleBase extends Accessible, Markers {
  id?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
  required?: boolean;
  label?: string;
  ref?: Ref<HTMLButtonElement>;
}
export interface CheckboxFieldProps extends ToggleBase {
  checked: boolean | 'indeterminate';
  onCheckedChange: (checked: boolean | 'indeterminate') => void;
}
export function CheckboxField(props: CheckboxFieldProps) {
  const identity = useId(),
    id = props.id ?? `${identity}-checkbox`,
    errorId = `${identity}-error`;
  const trigger = useRef<HTMLButtonElement>(null);
  useImperativeHandle(props.ref, () => trigger.current!, []);
  const [invalid, setInvalid] = useState(false),
    hasError = invalid && props.checked !== true;
  const describedBy =
    [props['aria-describedby'], hasError ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div
      className="engine-toggle-field"
      onInvalidCapture={(event) => {
        event.preventDefault();
        setInvalid(true);
        trigger.current?.focus();
      }}
    >
      <div className="engine-toggle-line">
        <Checkbox.Root
          ref={trigger}
          id={id}
          name={props.name}
          value={props.value}
          className="engine-checkbox"
          checked={props.checked}
          onCheckedChange={(value) => {
            setInvalid(false);
            props.onCheckedChange(value);
          }}
          disabled={props.disabled}
          required={props.required}
          aria-label={props['aria-label']}
          aria-labelledby={props['aria-labelledby']}
          aria-describedby={describedBy}
          aria-invalid={hasError || props['aria-invalid'] || undefined}
          aria-required={props.required || props['aria-required']}
          data-tour-id={props['data-tour-id']}
          data-testid={props['data-testid']}
        >
          <Checkbox.Indicator className="engine-checkbox-indicator">
            {props.checked === 'indeterminate' ? (
              <Minus size={14} strokeWidth={1.5} aria-hidden />
            ) : (
              <Check size={14} strokeWidth={1.5} aria-hidden />
            )}
          </Checkbox.Indicator>
        </Checkbox.Root>
        {props.label && (
          <label className="engine-toggle-label" htmlFor={id}>
            {props.label}
          </label>
        )}
      </div>
      {hasError && (
        <p id={errorId} className="engine-field-error" role="alert">
          Marque esta opção para continuar.
        </p>
      )}
    </div>
  );
}
export interface SwitchFieldProps extends ToggleBase {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}
export function SwitchField(props: SwitchFieldProps) {
  const identity = useId(),
    id = props.id ?? `${identity}-switch`,
    errorId = `${identity}-error`;
  const trigger = useRef<HTMLButtonElement>(null);
  useImperativeHandle(props.ref, () => trigger.current!, []);
  const [invalid, setInvalid] = useState(false),
    hasError = invalid && !props.checked;
  const describedBy =
    [props['aria-describedby'], hasError ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div
      className="engine-toggle-field"
      onInvalidCapture={(event) => {
        event.preventDefault();
        setInvalid(true);
        trigger.current?.focus();
      }}
    >
      <div className="engine-toggle-line">
        <Switch.Root
          ref={trigger}
          id={id}
          name={props.name}
          value={props.value}
          className="engine-switch"
          checked={props.checked}
          onCheckedChange={(value) => {
            setInvalid(false);
            props.onCheckedChange(value);
          }}
          disabled={props.disabled}
          required={props.required}
          aria-label={props['aria-label']}
          aria-labelledby={props['aria-labelledby']}
          aria-describedby={describedBy}
          aria-invalid={hasError || props['aria-invalid'] || undefined}
          aria-required={props.required || props['aria-required']}
          data-tour-id={props['data-tour-id']}
          data-testid={props['data-testid']}
        >
          <Switch.Thumb className="engine-switch-thumb" />
        </Switch.Root>
        {props.label && (
          <label className="engine-toggle-label" htmlFor={id}>
            {props.label}
          </label>
        )}
      </div>
      {hasError && (
        <p id={errorId} className="engine-field-error" role="alert">
          Ative esta opção para continuar.
        </p>
      )}
    </div>
  );
}

export interface DialogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  dismissible?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
}
export function DialogModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  dismissible = true,
  returnFocusRef,
  initialFocusRef,
}: DialogModalProps) {
  const previous = useRef<HTMLElement | null>(null);
  const isolate = useOutsideInert(open);
  const contentRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (element && element.ownerDocument.activeElement instanceof HTMLElement)
        previous.current = element.ownerDocument.activeElement;
      isolate.ref(element);
    },
    [isolate.ref],
  );
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next || dismissible) onOpenChange(next);
      }}
      modal
    >
      <Dialog.Portal>
        <Dialog.Overlay className="engine-dialog-overlay engine-host" />
        <Dialog.Content
          ref={contentRef}
          className="engine-dialog engine-host"
          onOpenAutoFocus={(event) => {
            if (initialFocusRef?.current) {
              event.preventDefault();
              initialFocusRef.current.focus();
            }
          }}
          onCloseAutoFocus={(event) => {
            isolate.clear();
            const destination = returnFocusRef?.current ?? previous.current;
            if (destination?.isConnected) {
              event.preventDefault();
              destination.focus({ preventScroll: true });
            }
          }}
          onEscapeKeyDown={(event) => {
            if (!dismissible) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (!dismissible) event.preventDefault();
          }}
        >
          <Dialog.Title className="engine-dialog-title">{title}</Dialog.Title>
          <Dialog.Description
            className={description ? 'engine-dialog-description' : 'engine-sr-only'}
          >
            {description ?? 'Confira as opções antes de continuar.'}
          </Dialog.Description>
          <div className="engine-dialog-content">{children}</div>
          <div className="engine-dialog-close">
            <Dialog.Close asChild>
              <Button
                variant="text"
                size="compact"
                disabled={!dismissible}
                aria-label="Fechar janela"
              >
                <X size={18} strokeWidth={1.5} aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/;
const brDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
function validIso(value: string): boolean {
  const match = isoDate.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function shiftIso(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
const isoToBr = (value: string) => (validIso(value) ? value.split('-').reverse().join('/') : '');
function brToIso(text: string): string | null {
  const clean = text.trim();
  if (validIso(clean)) return clean;
  const match = brDate.exec(clean);
  if (!match) return null;
  const iso = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  return validIso(iso) ? iso : null;
}
export interface DateShortcut {
  label: string;
  /** Data civil AAAA-MM-DD. */
  value: string;
}
export interface DateFieldProps extends Accessible, Markers {
  id?: string;
  /** Data civil AAAA-MM-DD, ou '' quando vazio. */
  value: string;
  onValueChange: (value: string) => void;
  /** Hoje no fuso do dono (AAAA-MM-DD); o motor não decide calendário nem descanso. */
  today: string;
  /** Próximo dia útil calculado pelo domínio (calendário único de descanso). */
  nextWorkingDay?: string;
  /** Atalhos extras, por exemplo "Mesmo dia do prazo". */
  shortcuts?: readonly DateShortcut[];
  min?: string;
  required?: boolean;
  disabled?: boolean;
  size?: 'default' | 'compact';
}
/**
 * Campo de data fechado do motor: digitação dd/mm/aaaa (pt-BR), setas ↑/↓ mudam um dia
 * (Shift: uma semana) e atalhos Hoje/Amanhã/Próximo dia útil. Emite sempre AAAA-MM-DD.
 */
export function DateField(props: DateFieldProps) {
  const [draft, setDraft] = useState(isoToBr(props.value));
  const [shown, setShown] = useState(props.value);
  if (shown !== props.value) {
    setShown(props.value);
    setDraft(isoToBr(props.value));
  }
  const emit = (value: string) => {
    if (props.min && value && value < props.min) value = props.min;
    setShown(value);
    setDraft(isoToBr(value));
    props.onValueChange(value);
  };
  const shortcuts: DateShortcut[] = [
    { label: 'Hoje', value: props.today },
    { label: 'Amanhã', value: shiftIso(props.today, 1) },
    ...(props.nextWorkingDay ? [{ label: 'Próximo dia útil', value: props.nextWorkingDay }] : []),
    ...(props.shortcuts ?? []),
  ].filter((item) => validIso(item.value) && (!props.min || item.value >= props.min));
  const invalid = draft.trim() !== '' && brToIso(draft) === null;
  return (
    <span className="engine-date-field" data-size={props.size ?? 'default'}>
      <TextField
        id={props.id}
        value={draft}
        size={props.size}
        placeholder="dd/mm/aaaa"
        inputMode="numeric"
        maxLength={10}
        autoComplete="off"
        required={props.required}
        disabled={props.disabled}
        aria-label={props['aria-label']}
        aria-labelledby={props['aria-labelledby']}
        aria-describedby={props['aria-describedby']}
        aria-required={props['aria-required']}
        aria-invalid={invalid || props['aria-invalid'] || undefined}
        data-testid={props['data-testid']}
        data-tour-id={props['data-tour-id']}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          const iso = brToIso(text);
          if (iso) {
            setShown(iso);
            props.onValueChange(iso);
          } else if (!text.trim()) {
            setShown('');
            props.onValueChange('');
          }
        }}
        onBlur={() => setDraft(isoToBr(shown) || draft)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const step = (event.shiftKey ? 7 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
          emit(validIso(shown) ? shiftIso(shown, step) : props.today);
        }}
      />
      <span className="engine-date-shortcuts" role="group" aria-label="Atalhos de data">
        {shortcuts.map((item) => (
          <Button
            key={item.label}
            size="compact"
            variant="text"
            disabled={props.disabled}
            aria-pressed={props.value === item.value}
            onClick={() => emit(item.value)}
          >
            {item.label}
          </Button>
        ))}
      </span>
    </span>
  );
}
