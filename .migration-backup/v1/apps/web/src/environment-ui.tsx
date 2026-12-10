import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, SelectField, TextField } from '@imperador/interface-engine/controls';
import {
  EmptyState,
  SectionHeader,
  Skeleton,
  Surface,
} from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf, request } from './api';

/** Scope, query and revision form the identity of a read. Old responses cannot cross it. */
export function useEnvironmentRead<T>(path: string | null) {
  const { scope, state } = useApp();
  const key = `${scope}:${path ?? ''}`;
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>({ key });
  const [loading, setLoading] = useState(Boolean(path));
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((value) => value + 1), []);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void request<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setResult((previous) => ({
            key,
            data: previous.key === key ? previous.data : undefined,
            error: messageOf(reason),
          }));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, key, state?.revision, generation]);
  return {
    data: result.key === key && path ? result.data : undefined,
    error: result.key === key ? result.error : undefined,
    loading,
    refresh,
  };
}
export function EnvironmentBoundary({
  data,
  error,
  refresh,
  children,
}: {
  data: unknown;
  error?: string;
  refresh(): void;
  children: ReactNode;
}) {
  if (!data)
    return (
      <Surface>
        {error ? (
          <EmptyState
            title="Não foi possível abrir estes registros"
            description={error}
            action={<Button onClick={refresh}>Tentar novamente</Button>}
          />
        ) : (
          <Skeleton label="Consultando registros…" />
        )}
      </Surface>
    );
  return (
    <>
      {error && (
        <div role="alert" className="environment-read-error">
          <p>{error} Os últimos dados confirmados continuam visíveis.</p>
          <Button size="compact" onClick={refresh}>
            Atualizar
          </Button>
        </div>
      )}
      {children}
    </>
  );
}
export function EnvironmentNav({
  label,
  items,
  path,
}: {
  label: string;
  items: readonly { label: string; path: string; matches?: string[] }[];
  path: string;
}) {
  return (
    <nav className="environment-nav" aria-label={label}>
      {items.map((item) => (
        <Link
          key={item.path}
          to={item.path}
          aria-current={
            path === item.path || item.matches?.some((prefix) => path.startsWith(prefix))
              ? 'page'
              : undefined
          }
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
export function CollectionSearch({
  label,
  value,
  onSearch,
  children,
}: {
  label: string;
  value: string;
  onSearch(value: string): void;
  children?: ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    if (last.current !== value) {
      last.current = value;
      setDraft(value);
    }
  }, [value]);
  return (
    <div className="collection-search" role="search" aria-label={label}>
      <label>
        {label}
        <TextField
          type="search"
          value={draft}
          maxLength={300}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onSearch(draft.trim());
            }
          }}
        />
      </label>
      <Button onClick={() => onSearch(draft.trim())}>Buscar</Button>
      {children}
    </div>
  );
}
export function CollectionPages({
  page,
  pageSize,
  total,
  onPage,
  onSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage(value: number): void;
  onSize?(value: number): void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="collection-pages" aria-label="Páginas dos registros">
      <span className="mono">
        {total
          ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} de ${total}`
          : 'Nenhum registro'}
      </span>
      <div className="actions">
        <Button size="compact" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Anterior
        </Button>
        <span className="mono">
          {page} / {pages}
        </span>
        <Button size="compact" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Próxima
        </Button>
        {onSize && (
          <SelectField
            aria-label="Registros por página"
            value={String(pageSize)}
            onValueChange={(value) => onSize(Number(value))}
            options={[
              { value: '25', label: '25 por página' },
              { value: '50', label: '50 por página' },
            ]}
          />
        )}
      </div>
    </nav>
  );
}
export function useCollectionParams() {
  const [params, setParams] = useSearchParams();
  const set = (values: Record<string, string | number | null>) =>
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(values)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, String(value));
      }
      return next;
    });
  return {
    params,
    set,
    page: Math.max(1, Number(params.get('page')) || 1),
    pageSize: params.get('pageSize') === '50' ? 50 : 25,
  };
}
export function RecordSection({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Surface>
      <SectionHeader title={title} actions={actions} />
      {children}
    </Surface>
  );
}
