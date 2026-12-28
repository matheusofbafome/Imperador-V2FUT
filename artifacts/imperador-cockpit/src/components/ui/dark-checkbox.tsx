import { useId, type ReactNode } from 'react';
import { Checkbox as DsCheckbox } from '@workspace/imperador-design-system/components/ui/checkbox';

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
  const labelId = useId();
  return (
    <span className="inline-flex w-fit items-center gap-2.5 py-0.5 text-control text-foreground">
      <DsCheckbox
        checked={checked}
        disabled={disabled}
        aria-labelledby={label ? labelId : undefined}
        data-testid={testId}
        onCheckedChange={(v) => onChange(v === true)}
      />
      {label && (
        <span
          id={labelId}
          className={`text-left leading-[1.35] ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
          onClick={(e) => {
            e.preventDefault();
            if (!disabled) onChange(!checked);
          }}
        >
          {label}
        </span>
      )}
    </span>
  );
}
