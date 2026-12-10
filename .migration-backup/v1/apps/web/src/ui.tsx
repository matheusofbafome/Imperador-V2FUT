import { Button, DialogModal } from '@imperador/interface-engine/controls';
import { useEffect, useRef, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import type { TaskStatus } from '@imperador/contracts';
import { EmptyState, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { currentTimeZone } from './settings/preferences';

export const statusLabels: Record<TaskStatus, string> = {
  inbox: 'Entrada',
  open: 'A fazer',
  in_progress: 'Em andamento',
  waiting: 'Aguardando',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};
export function Status({ value }: { value: TaskStatus }) {
  return (
    <span className="status" data-status={value}>
      {statusLabels[value]}
    </span>
  );
}
export function PageTitle({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-title">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1 tabIndex={-1}>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}
export function DataBoundary({ children }: { children: ReactNode }) {
  const { state, loading, loadError, retryLoad } = useApp();
  if (!state && loading)
    return (
      <Surface>
        <Skeleton label="Abrindo seus registros…" />
      </Surface>
    );
  if (!state)
    return (
      <Surface>
        <EmptyState
          title="Os dados ainda não estão disponíveis"
          description={loadError || 'Aguarde a conexão com o servidor local.'}
          action={
            <Button variant="secondary" onClick={retryLoad}>
              Tentar novamente
            </Button>
          }
        />
      </Surface>
    );
  return children;
}
export function useDraftGuard(dirty: boolean) {
  const { recovered, pending } = useApp();
  const released = useRef(false);
  if (recovered) released.current = true;
  const dirtyRef = useRef(dirty);
  const returnFocus = useRef<HTMLElement | null>(null);
  dirtyRef.current = dirty && !pending;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !released.current &&
      dirtyRef.current &&
      currentLocation.pathname + currentLocation.search !==
        nextLocation.pathname + nextLocation.search,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    returnFocus.current = document.querySelector<HTMLElement>(
      '[data-dirty] input, [data-dirty] textarea, [data-dirty] [role="combobox"], [data-draft-focus]',
    );
  }, [blocker.state]);
  useEffect(() => {
    const discard = () => {
      released.current = true;
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!released.current && dirtyRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('imperador:discard-draft', discard);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('imperador:discard-draft', discard);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);
  return {
    release: () => {
      released.current = true;
    },
    confirmLeave: (
      <DialogModal
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
        title="Sair sem salvar o rascunho?"
        description="Seu texto ainda não foi salvo. Você pode continuar preenchendo ou descartá-lo para sair desta tela."
        returnFocusRef={returnFocus}
      >
        <div className="actions">
          <Button
            variant="primary"
            onClick={() => {
              if (blocker.state === 'blocked') blocker.reset();
            }}
          >
            Continuar preenchendo
          </Button>
          <Button
            onClick={() => {
              if (blocker.state === 'blocked') blocker.proceed();
            }}
          >
            Descartar e sair
          </Button>
        </div>
      </DialogModal>
    ),
  };
}
export function dateTime(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    // G2: fuso das Configurações (Europe/Madrid até o proprietário escolher outro).
    timeZone: currentTimeZone(),
  }).format(new Date(value));
}
