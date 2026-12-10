import { useState, type ReactNode, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Command } from '@imperador/contracts';
import { Button, Disclosure } from '@imperador/interface-engine/controls';
import { Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf } from './api';
import { useDraftGuard } from './ui';

/** A local draft is independent of refreshed reads. Only reviewed versions authorize a retry. */
export function EnvironmentEditor<T extends object>({
  initial,
  current,
  version,
  recoveryVersion,
  recovery,
  command,
  destination,
  children,
  preview,
  label = 'Salvar',
  locked = false,
}: {
  initial: T;
  current: T;
  version: number;
  recoveryVersion?: number;
  recovery?: T;
  command(draft: T, expectedVersion: number): Command;
  destination(resultId: string): string;
  children(draft: T, setDraft: (value: T) => void): ReactNode;
  preview(value: T): ReactNode;
  label?: string;
  locked?: boolean;
}) {
  const { save, busy, pending, blocked } = useApp();
  const [base, setBase] = useState(initial),
    [draft, setDraft] = useState(recovery ?? initial);
  const [expected, setExpected] = useState(recoveryVersion ?? version);
  const [error, setError] = useState('');
  const dirty = Boolean(recovery) || JSON.stringify(base) !== JSON.stringify(draft);
  const stale = expected !== version;
  const blockedCommand = blocked(command(draft, expected));
  const { release, confirmLeave } = useDraftGuard(dirty);
  const navigate = useNavigate();
  function review() {
    setDraft(
      Object.fromEntries(
        Object.keys(draft).map((field) => {
          const key = field as keyof T;
          return [
            key,
            JSON.stringify(draft[key]) === JSON.stringify(base[key]) ? current[key] : draft[key],
          ];
        }),
      ) as T,
    );
    setBase(current);
    setExpected(version);
    setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await save(command(draft, expected));
      if (result) {
        release();
        navigate(destination(result.receipt.entityId));
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      {confirmLeave}
      <Surface>
        <form className="record-form" data-dirty={dirty} onSubmit={submit}>
          {stale && (
            <div className="management-review" role="alert">
              <p>
                O registro mudou. Confira a versão atual; os campos que você editou permanecerão no
                rascunho.
              </p>
              <Disclosure label="Conferir registro atual">{preview(current)}</Disclosure>
              <Button disabled={blockedCommand} onClick={review}>
                Revisar versão atual
              </Button>
            </div>
          )}
          <fieldset disabled={blockedCommand || locked}>
            <legend className="engine-sr-only">{label}</legend>
            {children(draft, setDraft)}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit" disabled={stale}>
                {label}
              </Button>
            </div>
          </fieldset>
        </form>
      </Surface>
    </>
  );
}
