// SAU-02 — registro em lote de fatores: vários fatores (presente/ausente) numa única operação.
// A seleção anterior entra apenas como sugestão — nunca se presume que o dia de ontem vale para hoje.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Command, HealthFactor, HealthFactorSeries } from '@imperador/contracts';
import { Button, TextField } from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { messageOf } from '../api';
import { useApp } from '../state';
import { civilToday } from '../settings/preferences';

type Mark = boolean | null;
const civilLabel = (value: string) => value.split('-').reverse().join('/');
const civilInput = (value: string) => {
  const clean = value.trim();
  return /^\d{2}\/\d{2}\/\d{4}$/.test(clean) ? clean.split('/').reverse().join('-') : clean;
};
const stateLabel = (value: Mark) => (value === null ? 'Sem registro' : value ? 'Presente' : 'Ausente');
const notice =
  'Registro descritivo e voluntário. O Imperador não interpreta, não diagnostica e não recomenda; para questões de saúde, procure um profissional habilitado.';

export function HealthBatch() {
  const factors = useEnvironmentRead<HealthFactor[]>('/api/v1/health/factors?scope=pessoal&archived=all');
  const series = useEnvironmentRead<HealthFactorSeries>('/api/v1/health/factor-series?scope=pessoal');
  const { save, busy, pending, blocked } = useApp();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [date, setDate] = useState(civilLabel(civilToday()));
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const applied = useRef<string | null>(null);

  const active = (factors.data ?? []).filter((factor) => !factor.archivedAt);

  // Sugestão: estados do dia mais recente com alguma marcação (nunca presume que hoje repete ontem).
  const suggestion = (() => {
    const s = series.data;
    if (!s) return null;
    for (let i = s.dates.length - 1; i >= 0; i--) {
      if (s.factors.some((f) => f.states[i] !== null)) {
        const map: Record<string, Mark> = {};
        s.factors.forEach((f) => {
          map[f.id] = f.states[i];
        });
        return { date: s.dates[i], map };
      }
    }
    return null;
  })();

  useEffect(() => {
    if (!suggestion || !factors.data) return;
    if (applied.current === suggestion.date) return;
    applied.current = suggestion.date;
    const next: Record<string, Mark> = {};
    for (const factor of factors.data) if (!factor.archivedAt) next[factor.id] = suggestion.map[factor.id] ?? null;
    setMarks(next);
  }, [suggestion, factors.data]);

  function setMark(factorId: string, value: Mark) {
    setSaved(false);
    setMarks((prev) => ({ ...prev, [factorId]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSaved(false);
    const entries = active
      .filter((factor) => marks[factor.id] !== null && marks[factor.id] !== undefined)
      .map((factor) => ({ factorId: factor.id, present: marks[factor.id] as boolean }));
    if (entries.length === 0) {
      setError('Marque ao menos um fator como presente ou ausente.');
      return;
    }
    try {
      await save(
        { type: 'healthFactorDay.batch', scope: 'pessoal', date: civilInput(date), entries } as Command,
        undefined,
        { quiet: true },
      );
      setSaved(true);
      series.refresh();
    } catch (cause) {
      setError(messageOf(cause));
    }
  }

  return (
    <div className="health-stack">
      <p className="field-help">{notice}</p>
      <EnvironmentBoundary data={factors.data && series.data} error={factors.error ?? series.error} refresh={() => (factors.refresh(), series.refresh())}>
        {factors.data && series.data && (
          <Surface label="Marcar em lote">
            <SectionHeader
              title="Marcar em lote"
              description="Marque vários fatores de uma vez. A seleção abaixo é só uma sugestão do último dia com registro — confira antes de salvar."
            />
            {active.length === 0 ? (
              <EmptyState title="Nenhum fator cadastrado" description="Cadastre fatores na aba Fatores antes de usar o lote." />
            ) : (
              <form className="record-form" onSubmit={(event) => void submit(event)}>
                <label className="health-factor-day">
                  Dia
                  <TextField
                    value={date}
                    placeholder="dd/mm/aaaa"
                    maxLength={10}
                    required
                    onChange={(event) => setDate(event.target.value)}
                  />
                </label>
                {suggestion && (
                  <p className="field-help">
                    Sugestão baseada em {civilLabel(suggestion.date)}. Ontem não vale para hoje: ajuste e salve.
                  </p>
                )}
                <ul className="health-factor-list">
                  {active.map((factor) => {
                    const mark = marks[factor.id] ?? null;
                    return (
                      <li key={factor.id} className="health-factor-row">
                        <span>
                          <strong>{factor.name}</strong>
                          <span className="field-help"> · {stateLabel(mark)}</span>
                        </span>
                        <span className="actions">
                          <Button size="compact" aria-pressed={mark === true} onClick={() => setMark(factor.id, true)}>
                            Presente
                          </Button>
                          <Button size="compact" aria-pressed={mark === false} onClick={() => setMark(factor.id, false)}>
                            Ausente
                          </Button>
                          <Button size="compact" variant="text" aria-pressed={mark === null} onClick={() => setMark(factor.id, null)}>
                            Sem registro
                          </Button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {error && <p role="alert">{error}</p>}
                {saved && <p role="status">Lote salvo.</p>}
                <div className="form-actions">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={blocked({ type: 'healthFactorDay.batch', scope: 'pessoal' })}
                  >
                    Salvar lote
                  </Button>
                </div>
              </form>
            )}
          </Surface>
        )}
      </EnvironmentBoundary>
    </div>
  );
}
