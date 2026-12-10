// G2 — componente reutilizável de estados de dados. Outras telas adotam quando forem revisadas.
//
// Uso (exemplo):
//   const kind = resolveDataState({ loading: !data && !error, error, total: all.length, visible: shown.length });
//   if (kind !== 'ready')
//     return (
//       <DataState
//         kind={kind}
//         subject="tarefas"
//         error={error}
//         onRetry={reload}
//         create={{ label: 'Criar tarefa', to: '/tarefas/nova' }}
//         onClearFilters={() => setFilters(initialFilters)}
//       />
//     );
//   // Valores: <RecordedValue value={day.sleepMinutes} format={minutes} /> mostra "Sem registro" para null e "0 min" para 0.
//
// Textos padrão são factuais e curtos; title/description sobrescrevem quando a tela tiver algo mais específico.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@imperador/interface-engine/controls';
import { EmptyState, Skeleton } from '@imperador/interface-engine/primitives';
import { recordedText, type DataStateKind } from './data-state';
import './states.css';

export { resolveDataState, recordedText, type DataStateKind, type DataStateInput } from './data-state';

export interface DataStateProps {
  kind: Exclude<DataStateKind, 'ready'>;
  /** Plural do que a tela lista, em minúsculas (ex.: "tarefas"). */
  subject: string;
  title?: string;
  description?: string;
  error?: string | null;
  onRetry?: () => void;
  /** CTA do vazio inicial. */
  create?: { label: string; to: string };
  /** CTA do filtro sem resultado. */
  onClearFilters?: () => void;
  /** CTA da falta de configuração. */
  configure?: { label: string; to: string };
  /** Ação extra livre (substitui as padrão). */
  action?: ReactNode;
}

const defaults: Record<DataStateProps['kind'], (subject: string) => { title: string; description: string }> = {
  loading: (s) => ({ title: `Carregando ${s}…`, description: '' }),
  error: (s) => ({
    title: `Não foi possível carregar ${s}`,
    description: 'Seus registros não foram alterados. Tente novamente em instantes.',
  }),
  'not-configured': () => ({
    title: 'Falta uma configuração',
    description: 'Este recurso depende de uma escolha sua antes de mostrar resultados.',
  }),
  rest: () => ({ title: 'Dia de descanso', description: 'Nada é sugerido hoje, de propósito.' }),
  'initial-empty': (s) => ({ title: `Ainda não há ${s}`, description: `Quando você registrar ${s}, eles aparecem aqui.` }),
  'filtered-empty': (s) => ({
    title: 'Nenhum resultado neste recorte',
    description: `Existem ${s}, mas nenhum corresponde aos filtros atuais.`,
  }),
};

export function DataState(props: DataStateProps) {
  const text = defaults[props.kind](props.subject);
  if (props.kind === 'loading') return <Skeleton label={props.title ?? text.title} />;
  const description =
    props.description ?? (props.kind === 'error' && props.error ? `${props.error} ${text.description}` : text.description);
  const action =
    props.action ??
    (props.kind === 'error' && props.onRetry ? (
      <Button variant="secondary" onClick={props.onRetry}>
        Tentar novamente
      </Button>
    ) : props.kind === 'initial-empty' && props.create ? (
      <Button asChild variant="secondary">
        <Link to={props.create.to}>{props.create.label}</Link>
      </Button>
    ) : props.kind === 'filtered-empty' && props.onClearFilters ? (
      <Button variant="secondary" onClick={props.onClearFilters}>
        Limpar filtros
      </Button>
    ) : props.kind === 'not-configured' && props.configure ? (
      <Button asChild variant="secondary">
        <Link to={props.configure.to}>{props.configure.label}</Link>
      </Button>
    ) : undefined);
  return (
    <div className="data-state" data-state={props.kind} role={props.kind === 'error' ? 'alert' : undefined}>
      <EmptyState title={props.title ?? text.title} description={description} action={action} />
    </div>
  );
}

/** Valor registrado: "Sem registro" (lacuna) é visualmente distinto de zero. */
export function RecordedValue({ value, format }: { value: number | null | undefined; format?: (value: number) => string }) {
  const missing = value === null || value === undefined;
  return (
    <span className="recorded-value" data-missing={missing || undefined}>
      {recordedText(value, format)}
    </span>
  );
}
