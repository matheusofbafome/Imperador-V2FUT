import { useId, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { LinkedInteraction } from './interaction';
export { EngineProvider, type EngineDensity, type EngineProviderProps } from './density';
export { StatBlock, type StatBlockProps } from './StatBlock';

export interface SurfaceProps {
  children: ReactNode;
  tone?: 'base' | 'muted';
  padding?: 'none' | 'normal';
  elevation?: 'flat' | 'raised';
  label?: string;
}

export function Surface({
  children,
  tone = 'base',
  padding = 'normal',
  elevation = 'flat',
  label,
}: SurfaceProps) {
  return (
    <section
      className="engine-surface"
      data-tone={tone}
      data-padding={padding}
      data-elevation={elevation}
      aria-label={label}
    >
      {children}
    </section>
  );
}

export interface SectionHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function SectionHeader({ eyebrow, title, description, actions }: SectionHeaderProps) {
  return (
    <header className="engine-section-header">
      <div className="engine-section-copy">
        {eyebrow && <p className="engine-eyebrow">{eyebrow}</p>}
        <h2 className="engine-section-title">{title}</h2>
        {description && <p className="engine-section-description">{description}</p>}
      </div>
      {actions != null && <div className="engine-section-actions">{actions}</div>}
    </header>
  );
}

export interface DataGridColumn<T> {
  key: string;
  label: string;
  align?: 'start' | 'end';
  mono?: boolean;
  size?: 'identity' | 'numeric' | 'flex';
  render: (row: T) => ReactNode;
}

export interface DataGridProps<T> {
  caption: string;
  columns: readonly DataGridColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  rowLabel?: (row: T) => string;
  layout?: 'fluid' | 'ledger';
  interaction?: LinkedInteraction;
}

function cellContent(value: ReactNode): ReactNode {
  if (value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value))) {
    return <span className="engine-data-missing">Não informado</span>;
  }
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  return value;
}

/** A semantic table, not a spreadsheet-like ARIA grid. It never mutates or sorts rows. */
export function DataGrid<T>({
  caption,
  columns,
  rows,
  rowKey,
  rowLabel,
  layout = 'fluid',
  interaction,
}: DataGridProps<T>) {
  const captionId = useId();
  return (
    <div className="engine-data-scroll" role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className="engine-data-table" data-layout={layout}>
        <caption id={captionId}>{caption}</caption>
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} data-size={column.size ?? 'flex'} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                data-align={column.align ?? 'start'}
                data-mono={column.mono || undefined}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((row) => (
              <tr
                key={rowKey(row)}
                data-row-key={rowKey(row)}
                data-active={interaction?.activeKey === rowKey(row) || undefined}
                data-selected={interaction?.selectedKey === rowKey(row) || undefined}
                onMouseEnter={() => interaction?.onHover(rowKey(row))}
                onMouseLeave={() => interaction?.onHover(null)}
                onFocus={() => interaction?.onFocus(rowKey(row))}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    interaction?.onFocus(null);
                }}
                onKeyDown={(event) => {
                  if (interaction && event.key === 'Escape') {
                    event.preventDefault();
                    interaction.onSelect(null);
                  }
                }}
              >
                {columns.map((column, index) => (
                  <td
                    key={column.key}
                    data-align={column.align ?? 'start'}
                    data-mono={column.mono || undefined}
                  >
                    {interaction && index === 0 ? (
                      <button
                        type="button"
                        className="engine-row-select"
                        aria-label={`Selecionar ${rowLabel?.(row) ?? rowKey(row)}`}
                        aria-pressed={interaction.selectedKey === rowKey(row)}
                        onClick={() =>
                          interaction.onSelect(
                            interaction.selectedKey === rowKey(row) ? null : rowKey(row),
                          )
                        }
                      >
                        {cellContent(column.render(row))}
                        <Check size={14} strokeWidth={1.5} aria-hidden />
                      </button>
                    ) : (
                      cellContent(column.render(row))
                    )}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={Math.max(1, columns.length)}>
                <EmptyState
                  title="Nenhum registro neste recorte"
                  description="Não há dados para apresentar nesta seleção."
                />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export interface SkeletonProps {
  label?: string;
  rows?: number;
}

export function Skeleton({ label = 'Carregando conteúdo…', rows = 3 }: SkeletonProps) {
  const count = Number.isFinite(rows) ? Math.min(8, Math.max(1, Math.floor(rows))) : 3;
  return (
    <div className="engine-loading">
      <p className="engine-loading-label" role="status">
        {label}
      </p>
      <div aria-busy="true">
        <div className="engine-skeleton" aria-hidden="true">
          {Array.from({ length: count }, (_, index) => (
            <span key={index} className="engine-skeleton-line" />
          ))}
        </div>
      </div>
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="engine-empty">
      <h3>{title}</h3>
      <p>{description}</p>
      {action != null && <div className="engine-empty-action">{action}</div>}
    </div>
  );
}

export interface EngineGridProps {
  children: ReactNode;
  variant?: 'analytics' | 'stats' | 'stack';
}

export function EngineGrid({ children, variant = 'stack' }: EngineGridProps) {
  return (
    <div className="engine-grid" data-layout={variant}>
      {children}
    </div>
  );
}
