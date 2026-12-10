import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { studyTextSimilarity } from '@imperador/domain';
import type { Command, StudyPage } from '@imperador/contracts';
import { Button, DialogModal, SelectField, TextField } from '@imperador/interface-engine/controls';
import { EmptyState, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { messageOf } from '../api';
import {
  CollectionSearch,
  EnvironmentBoundary,
  useCollectionParams,
  useEnvironmentRead,
} from '../environment-ui';

export const studyPath = (
  collection: string,
  scope: string,
  values: Record<string, string | number | null | undefined> = {},
) => {
  const query = new URLSearchParams({ scope });
  if (/^[a-z-]+\/[0-9a-f-]{36}$/i.test(collection)) query.set('archived', 'all');
  for (const [key, value] of Object.entries(values))
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
  return `/api/v1/study/${collection}?${query}`;
};
export const secondsLabel = (seconds: number) =>
  `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}min ${Math.floor(seconds % 60)}s`;
/** Dia civil local (sem fuso fixo). O servidor valida "hoje" e descanso pela política salva. */
export { civilToday as today } from '../settings/preferences';
/**
 * EST-13: duração digitada em minutos ("45", "45min"), h:mm ("1:30") ou horas e minutos ("1h30", "2h");
 * devolve segundos exatos (45 min = 2700 s) ou null se inválida.
 */
export function durationSeconds(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, '');
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(text);
  const hours = /^(\d{1,2})h(?:([0-5]?\d)(?:min|m)?)?$/.exec(text);
  const plain = /^(\d{1,4})(?:min|m)?$/.exec(text);
  const minutes = clock
    ? Number(clock[1]) * 60 + Number(clock[2])
    : hours
      ? Number(hours[1]) * 60 + Number(hours[2] ?? 0)
      : plain
        ? Number(plain[1])
        : NaN;
  return Number.isFinite(minutes) && minutes >= 1 && minutes <= 1440 ? minutes * 60 : null;
}
/** EST-13: atalhos de duração (minutos). */
export const DURATION_SHORTCUTS = [15, 25, 30, 45, 60, 90, 120] as const;
export function DurationChips({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
}) {
  const current = durationSeconds(value);
  return (
    <span className="study-duration-chips" role="group" aria-label="Atalhos de duração">
      {DURATION_SHORTCUTS.map((minutes) => (
        <Button
          key={minutes}
          size="compact"
          variant="text"
          disabled={disabled}
          aria-pressed={current === minutes * 60}
          onClick={() => onChange(String(minutes))}
        >
          {minutes < 60 || minutes % 60 ? `${minutes} min` : `${minutes / 60} h`}
        </Button>
      ))}
    </span>
  );
}
export const minutesInput = (seconds: number) =>
  `${Math.floor(seconds / 3600)}:${String(Math.round((seconds % 3600) / 60)).padStart(2, '0')}`;
export const blankId = (value: string) => (value === 'none' ? null : value);
export const pagesFrom = (value: string) =>
  value.trim() ? value.split(',').map((part) => Number(part.trim())) : [];

export function SubjectField({
  value,
  onChange,
  disabled = false,
  allowNone = false,
  noneLabel = 'Tema livre (sem matéria)',
  allowCreate = false,
}: {
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
  allowNone?: boolean;
  /** Rótulo da opção "sem matéria" (padrão: tema livre). */
  noneLabel?: string;
  /** EST-02/04: cria a matéria ali mesmo, avisando sobre nomes parecidos antes de duplicar. */
  allowCreate?: boolean;
}) {
  const { state, scope, save } = useApp();
  const [newName, setNewName] = useState(''),
    [createError, setCreateError] = useState('');
  const similar = newName.trim()
    ? (state?.subjects ?? []).filter(
        (item) => !item.archivedAt && studyTextSimilarity(item.name, newName) >= 0.6,
      )
    : [];
  async function create() {
    setCreateError('');
    try {
      const result = await save({ type: 'subject.create', scope, name: newName.trim(), objective: '' } as Command);
      if (result) {
        setNewName('');
        onChange(result.receipt.entityId);
      }
    } catch (reason) {
      setCreateError(messageOf(reason));
    }
  }
  return (
    <>
    <label>
      Matéria
      <SelectField
        aria-label="Matéria"
        required={!allowNone}
        disabled={disabled}
        value={value || (allowNone ? 'none' : '')}
        onValueChange={(next) => onChange(allowNone && next === 'none' ? '' : next)}
        placeholder={allowNone ? 'Escolha a matéria ou o tema livre' : 'Escolha a matéria'}
        options={[
          ...(allowNone ? [{ value: 'none', label: noneLabel }] : []),
          ...(state?.subjects ?? [])
            .filter((item) => !item.archivedAt || item.id === value)
            .map((item) => ({
              value: item.id,
              label: `${item.name}${item.archivedAt ? ' · arquivada' : ''}`,
            })),
        ]}
      />
    </label>
    {allowCreate && !disabled && (
      <div className="project-target-fields">
        <label>
          Ou criar matéria nova
          <TextField
            aria-label="Nome da nova matéria"
            maxLength={100}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
        </label>
        <Button size="compact" variant="secondary" disabled={!newName.trim()} onClick={create}>
          {similar.length ? 'Criar mesmo assim' : 'Criar e usar'}
        </Button>
        {similar.map((item) => (
          <Button key={item.id} size="compact" variant="text" onClick={() => onChange(item.id)}>
            Usar "{item.name}"
          </Button>
        ))}
        {createError && <p role="alert">{createError}</p>}
      </div>
    )}
    </>
  );
}
export function ReferenceField({
  value,
  onChange,
  required = false,
  disabled = false,
}: {
  value: string | null;
  onChange(value: string | null): void;
  required?: boolean;
  disabled?: boolean;
}) {
  const { state } = useApp();
  return (
    <label>
      Fonte da Biblioteca
      <SelectField
        aria-label="Fonte da Biblioteca"
        required={required}
        disabled={disabled}
        value={value || (required ? '' : 'none')}
        onValueChange={(next) => onChange(blankId(next))}
        placeholder="Escolha uma fonte"
        options={[
          ...(required ? [] : [{ value: 'none', label: 'Sem fonte vinculada' }]),
          ...(state?.references ?? [])
            .filter((item) => !item.archivedAt || item.id === value)
            .map((item) => ({
              value: item.id,
              label: `${item.title}${item.archivedAt ? ' · arquivada' : ''}`,
            })),
        ]}
      />
    </label>
  );
}
export function ProjectField({
  value,
  onChange,
}: {
  value: string | null;
  onChange(value: string | null): void;
}) {
  const { state } = useApp();
  return (
    <label>
      Projeto
      <SelectField
        aria-label="Projeto do currículo"
        value={value ?? 'none'}
        onValueChange={(next) => onChange(blankId(next))}
        options={[
          { value: 'none', label: 'Sem projeto' },
          ...(state?.projects ?? [])
            .filter((item) => !item.archivedAt || item.id === value)
            .map((item) => ({ value: item.id, label: item.name })),
        ]}
      />
    </label>
  );
}
export function CivilField({
  label,
  value,
  onChange,
  required = true,
}: {
  label: string;
  value: string | null;
  onChange(value: string): void;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <TextField
        required={required}
        placeholder="aaaa-mm-dd"
        inputMode="numeric"
        maxLength={10}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
export function MutationButton({
  label,
  command,
  description,
  onDone,
}: {
  label: string;
  command: Command;
  description?: string;
  onDone?(): void;
}) {
  const { save, busy, pending, blocked } = useApp(),
    [open, setOpen] = useState(false),
    [error, setError] = useState('');
  async function execute() {
    setError('');
    if (document.querySelector('[data-dirty="true"]')) {
      setError('Salve ou descarte o rascunho antes desta ação.');
      return;
    }
    try {
      if (await save(command)) {
        setOpen(false);
        onDone?.();
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      <Button
        size="compact"
        variant="text"
        disabled={blocked(command)}
        onClick={() => (description ? setOpen(true) : void execute())}
      >
        {label}
      </Button>
      {!open && error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <DialogModal open={open} onOpenChange={setOpen} title={label} description={description}>
        <div className="actions">
          <Button onClick={() => setOpen(false)}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={blocked(command)}
            onClick={() => void execute()}
          >
            Confirmar
          </Button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </DialogModal>
    </>
  );
}
export function StudyCollection<T>({
  collection,
  title,
  filters = {},
  children,
  actions,
  search = true,
}: {
  collection: string;
  title: string;
  filters?: Record<string, string | null | undefined>;
  children(items: T[]): ReactNode;
  actions?: ReactNode;
  search?: boolean;
}) {
  const { scope } = useApp(),
    { params, pageSize } = useCollectionParams();
  const [query, setQuery] = useState({ q: '', archived: 'active', cursor: null as string | null });
  const [previous, setPrevious] = useState<Array<string | null>>([]);
  const set = (next: Partial<typeof query>) => {
    setQuery((value) => ({ ...value, ...next }));
    if ('q' in next || 'archived' in next) setPrevious([]);
  };
  const read = useEnvironmentRead<StudyPage<T>>(
    studyPath(collection, scope, {
      ...filters,
      search: query.q,
      subjectId: filters.subjectId ?? params.get('subjectId'),
      archived: query.archived,
      cursor: query.cursor,
      pageSize,
    }),
  );
  return (
    <Surface>
      <div className="collection-heading">
        <h2>{title}</h2>
        <div className="actions">{actions}</div>
      </div>
      {search && (
        <CollectionSearch
          label={`Buscar em ${title.toLocaleLowerCase('pt')}`}
          value={query.q}
          onSearch={(q) => set({ q, cursor: null })}
        >
          <SelectField
            aria-label="Arquivo dos registros"
            value={query.archived}
            onValueChange={(archived) => set({ archived, cursor: null })}
            options={[
              { value: 'active', label: 'Disponíveis' },
              { value: 'archived', label: 'Arquivados' },
              { value: 'all', label: 'Todos' },
            ]}
          />
        </CollectionSearch>
      )}
      {read.error && query.cursor && (
        <Button
          onClick={() => {
            set({ cursor: null });
            setPrevious([]);
          }}
        >
          Atualizar a primeira página
        </Button>
      )}
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && (
          <>
            {read.data.items.length ? (
              children(read.data.items)
            ) : (
              <EmptyState
                title="Nenhum registro neste recorte"
                description="Os registros aparecerão aqui após serem salvos."
              />
            )}
            <nav className="collection-pages" aria-label={`Páginas de ${title}`}>
              <span className="mono">{read.data.total} registro(s)</span>
              <div className="actions">
                {query.cursor && (
                  <Button
                    size="compact"
                    onClick={() => {
                      set({ cursor: previous.at(-1) ?? null });
                      setPrevious((values) => values.slice(0, -1));
                    }}
                  >
                    Página anterior
                  </Button>
                )}
                <Button
                  size="compact"
                  disabled={!read.data.nextCursor}
                  onClick={() => {
                    setPrevious((values) => [...values, query.cursor]);
                    set({ cursor: read.data!.nextCursor });
                  }}
                >
                  Próxima página
                </Button>
              </div>
            </nav>
          </>
        )}
      </EnvironmentBoundary>
    </Surface>
  );
}
export function SourceLink({ id }: { id: string | null }) {
  const { state } = useApp();
  return id ? (
    <Link to={`/conhecimento/biblioteca/${id}`}>
      {state?.references.find((item) => item.id === id)?.title ?? 'Consultar fonte'}
    </Link>
  ) : (
    <span className="field-help">Sem fonte vinculada</span>
  );
}
