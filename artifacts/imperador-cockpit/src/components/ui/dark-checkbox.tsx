import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
  testId,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      className="c-ui-checkbox-row"
      data-checked={checked}
      data-testid={testId}
      onClick={() => !disabled && onChange(!checked)}
    >
      <span className="c-ui-checkbox-box" data-checked={checked}>
        {checked && <Check size={13} strokeWidth={2.75} />}
      </span>
      {label && <span className="c-ui-checkbox-label">{label}</span>}
    </button>
  );
}
