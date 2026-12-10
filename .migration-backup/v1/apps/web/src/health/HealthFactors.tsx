// F2 — fatores presente/ausente por dia. Registro pessoal e descritivo: o Imperador não interpreta,
// não relaciona causa e não orienta. Dia sem marcação aparece como "sem registro", nunca como ausente.
import { useEffect, useState, type FormEvent } from 'react';
import type { Command, HealthFactor, HealthFactorSeries } from '@imperador/contracts';
import { Button, Disclosure, SelectField, TextField } from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  SectionHeader,
  Surface,
} from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { messageOf } from '../api';
import { useApp } from '../state';

const civilLabel = (value: string) => value.split('-').reverse().join('/');
const stateLabel = (value: boolean | null) =>
  value === null ? 'Sem registro' : value ? 'Presente' : 'Ausente';
const notice =
  'Contagens descritivas das suas marcações. Coocorrência não indica causa nem relação de saúde; o Imperador não tira conclusões nem orienta. Para questões de saúde, procure um profissional habilitado.';

const monthNames = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const shiftMonth = (month: string, delta: number) => {
  const [y, m] = month.split('-').map(Number);
  const value = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}`;
};
const monthEnd = (month: string, today: string) => {
  const [y, m] = month.split('-').map(Number);
  const last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  return today && last > today ? today : last;
};
export function HealthFactors() {
  // G3: qualquer dia passado é marcável — navegação por mês (o servidor recusa dias futuros).
  const [month, setMonth] = useState<string | null>(null);
  const [today, setToday] = useState('');
  const series = useEnvironmentRead<HealthFactorSeries>(
    `/api/v1/health/factor-series?scope=pessoal${month ? `&from=${month}-01&to=${monthEnd(month, today)}` : ''}`,
  );
  useEffect(() => {
    if (!month && series.data?.dates.length) setToday(series.data.dates.at(-1)!);
  }, [month, series.data]);
  const currentMonth = today.slice(0, 7);
  function goMonth(next: string | null) {
    setDay('');
    setMonth(next && next >= currentMonth ? null : next);
  }
  const periodLabel = month ? `${monthNames[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}` : 'Últimos 30 dias';
  const all = useEnvironmentRead<HealthFactor[]>(
    '/api/v1/health/factors?scope=pessoal&archived=all',
  );
  const { save, busy, pending, blocked } = useApp();
  const [error, setError] = useState('');
  const s = series.data;
  const dates = s ? [...s.dates].reverse() : [];
  const [day, setDay] = useState('');
  const selectedDay = day || dates[0] || '';
  const at = s ? s.dates.indexOf(selectedDay) : -1;
  const active = (all.data ?? []).filter((factor) => !factor.archivedAt);
  const blockedFactor = (factorId: string) =>
    blocked({ type: 'healthFactorDay.set', scope: 'pessoal', factorId });
  async function run(command: Record<string, unknown>) {
    setError('');
    try {
      const result = await save({ scope: 'pessoal', ...command } as Command, undefined, {
        quiet: true,
      });
      if (result) {
        series.refresh();
        all.refresh();
      }
      return result;
    } catch (cause) {
      setError(messageOf(cause));
      return null;
    }
  }
  function mark(factorId: string, present: boolean | null) {
    const row = s?.factors.find((factor) => factor.id === factorId);
    const current = row && at >= 0 ? row.states[at] : null,
      version = row && at >= 0 ? row.versions[at] : null;
    if (present === null) {
      if (current === null || version === null) return;
      void run({
        type: 'healthFactorDay.clear',
        factorId,
        date: selectedDay,
        expectedVersion: version,
      });
      return;
    }
    if (current === present) return;
    void run({
      type: 'healthFactorDay.set',
      factorId,
      date: selectedDay,
      present,
      expectedVersion: current === null ? null : version,
    });
  }
  const names = new Map((s?.factors ?? []).map((factor) => [factor.id, factor.name]));
  return (
    <div className="health-stack">
      <p className="field-help">{notice}</p>
      <EnvironmentBoundary
        data={s && all.data}
        error={series.error ?? all.error}
        refresh={() => (series.refresh(), all.refresh())}
      >
        {s && all.data && (
          <>
            <Surface label="Marcar o dia">
              <SectionHeader
                title="Marcar o dia"
                description="Escolha o dia e marque cada fator como presente ou ausente. Sem marcação, o dia fica sem registro."
              />
              <div className="actions health-factor-months" aria-label="Período da marcação">
                <Button size="compact" variant="text" disabled={!today} onClick={() => goMonth(shiftMonth(month ?? currentMonth, -1))}>
                  Mês anterior
                </Button>
                <span className="status" aria-live="polite">{periodLabel}</span>
                <Button size="compact" variant="text" disabled={!month} onClick={() => goMonth(shiftMonth(month!, 1))}>
                  Próximo mês
                </Button>
                {month && (
                  <Button size="compact" variant="text" onClick={() => goMonth(null)}>
                    Últimos 30 dias
                  </Button>
                )}
              </div>
              {active.length === 0 ? (
                <EmptyState
                  title="Nenhum fator cadastrado"
                  description="Cadastre abaixo o que quer acompanhar, por exemplo “[Fictício] dormiu após 23h”."
                />
              ) : (
                <>
                  <label className="health-factor-day">
                    Dia
                    <SelectField
                      aria-label="Dia da marcação"
                      value={selectedDay}
                      onValueChange={setDay}
                      options={dates.map((date) => ({ value: date, label: civilLabel(date) }))}
                    />
                  </label>
                  <ul className="health-factor-list">
                    {active.map((factor) => {
                      const row = s.factors.find((item) => item.id === factor.id);
                      const state = row && at >= 0 ? row.states[at] : null;
                      return (
                        <li key={factor.id} className="health-factor-row">
                          <span>
                            <strong>{factor.name}</strong>
                            <span className="field-help"> · {stateLabel(state)}</span>
                          </span>
                          <span className="actions">
                            <Button
                              size="compact"
                              aria-pressed={state === true}
                              disabled={blockedFactor(factor.id)}
                              onClick={() => mark(factor.id, true)}
                            >
                              Presente
                            </Button>
                            <Button
                              size="compact"
                              aria-pressed={state === false}
                              disabled={blockedFactor(factor.id)}
                              onClick={() => mark(factor.id, false)}
                            >
                              Ausente
                            </Button>
                            <Button
                              size="compact"
                              variant="text"
                              disabled={state === null || blockedFactor(factor.id)}
                              onClick={() => mark(factor.id, null)}
                            >
                              Limpar
                            </Button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {error && <p role="alert">{error}</p>}
            </Surface>
            {s.factors.length > 0 && (
              <Surface label="Série dos fatores">
                <SectionHeader
                  title={periodLabel}
                  description="P = presente, A = ausente, — = sem registro."
                />
                <DataGrid
                  caption="Marcações por dia"
                  rows={s.dates.map((date, i) => ({ date, i })).reverse()}
                  rowKey={(row) => row.date}
                  columns={[
                    {
                      key: 'date',
                      label: 'Dia',
                      mono: true,
                      render: (row) => civilLabel(row.date),
                    },
                    ...s.factors.map((factor) => ({
                      key: factor.id,
                      label: factor.archived ? `${factor.name} (arquivado)` : factor.name,
                      align: 'end' as const,
                      mono: true,
                      render: (row: { i: number }) => {
                        const value = factor.states[row.i];
                        return value === null ? '—' : value ? 'P' : 'A';
                      },
                    })),
                  ]}
                />
                <DataGrid
                  caption="Contagens no período"
                  rows={s.factors}
                  rowKey={(row) => row.id}
                  columns={[
                    { key: 'name', label: 'Fator', render: (row) => row.name },
                    {
                      key: 'present',
                      label: 'Presente',
                      align: 'end',
                      mono: true,
                      render: (row) => String(row.presentDays),
                    },
                    {
                      key: 'absent',
                      label: 'Ausente',
                      align: 'end',
                      mono: true,
                      render: (row) => String(row.absentDays),
                    },
                    {
                      key: 'none',
                      label: 'Sem registro',
                      align: 'end',
                      mono: true,
                      render: (row) => String(row.unrecordedDays),
                    },
                  ]}
                />
                {s.cooccurrence.length > 0 && (
                  <Disclosure label="Coocorrência descritiva">
                    <p className="field-help">{notice}</p>
                    <DataGrid
                      caption="Dias em que dois fatores foram marcados presentes"
                      rows={s.cooccurrence}
                      rowKey={(row) => `${row.firstId}:${row.secondId}`}
                      columns={[
                        {
                          key: 'pair',
                          label: 'Fatores',
                          render: (row) => `${names.get(row.firstId)} + ${names.get(row.secondId)}`,
                        },
                        {
                          key: 'both',
                          label: 'Ambos presentes',
                          align: 'end',
                          mono: true,
                          render: (row) => String(row.bothPresent),
                        },
                        {
                          key: 'recorded',
                          label: 'Dias com os dois marcados',
                          align: 'end',
                          mono: true,
                          render: (row) => String(row.bothRecorded),
                        },
                      ]}
                    />
                  </Disclosure>
                )}
              </Surface>
            )}
            <FactorManager factors={all.data} run={run} />
          </>
        )}
      </EnvironmentBoundary>
    </div>
  );
}

function FactorManager({
  factors,
  run,
}: {
  factors: HealthFactor[];
  run(command: Record<string, unknown>): Promise<unknown>;
}) {
  const { busy, pending, blocked } = useApp();
  const [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [editing, setEditing] = useState<HealthFactor | null>(null);
  const blockedRow = (row: HealthFactor) =>
    blocked({ type: 'healthFactor.update', scope: 'pessoal', factorId: row.id });
  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await run(
      editing
        ? {
            type: 'healthFactor.update',
            factorId: editing.id,
            expectedVersion: editing.version,
            name,
            description,
          }
        : { type: 'healthFactor.create', name, description },
    );
    if (result) {
      setName('');
      setDescription('');
      setEditing(null);
    }
  }
  return (
    <Surface label="Fatores">
      <SectionHeader
        title="Fatores"
        description="Nomes curtos e pessoais. Arquivar preserva as marcações anteriores."
      />
      <form className="record-form health-factor-editor" onSubmit={(event) => void submit(event)}>
        <div className="task-plan-row health-factor-form">
          <label>
            {editing ? 'Novo nome' : 'Nome do fator'}
            <TextField
              required
              maxLength={120}
              value={name}
              placeholder="[Fictício] dormiu após 23h"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Descrição (opcional)
            <TextField
              maxLength={500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
        </div>
        <div className="form-actions">
          <Button
            type="submit"
            variant="primary"
            disabled={
              blocked(
                editing
                  ? { type: 'healthFactor.update', scope: 'pessoal', factorId: editing.id }
                  : { type: 'healthFactor.create', scope: 'pessoal' },
              ) || !name.trim()
            }
          >
            {editing ? 'Salvar fator' : 'Cadastrar fator'}
          </Button>
          {editing && (
            <Button
              variant="text"
              onClick={() => {
                setEditing(null);
                setName('');
                setDescription('');
              }}
            >
              Cancelar edição
            </Button>
          )}
        </div>
      </form>
      {factors.length > 0 && (
        <DataGrid
          caption="Fatores cadastrados"
          rows={factors}
          rowKey={(row) => row.id}
          columns={[
            { key: 'name', label: 'Fator', render: (row) => row.name },
            {
              key: 'state',
              label: 'Situação',
              render: (row) => (row.archivedAt ? 'Arquivado' : 'Ativo'),
            },
            {
              key: 'actions',
              label: 'Ações',
              render: (row) => (
                <span className="actions">
                  <Button
                    size="compact"
                    variant="text"
                    disabled={blockedRow(row)}
                    onClick={() => {
                      setEditing(row);
                      setName(row.name);
                      setDescription(row.description);
                    }}
                  >
                    Editar
                  </Button>
                  <Button
                    size="compact"
                    variant="text"
                    disabled={blockedRow(row)}
                    onClick={() =>
                      void run({
                        type: row.archivedAt ? 'healthFactor.restore' : 'healthFactor.archive',
                        factorId: row.id,
                        expectedVersion: row.version,
                      })
                    }
                  >
                    {row.archivedAt ? 'Restaurar' : 'Arquivar'}
                  </Button>
                </span>
              ),
            },
          ]}
        />
      )}
    </Surface>
  );
}
