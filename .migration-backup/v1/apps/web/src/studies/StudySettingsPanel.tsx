import { useState } from 'react';
import type { StudyOverview, StudySettings, StudySettingsGroup } from '@imperador/contracts';
import { Button, CheckboxField, Disclosure, TextField } from '@imperador/interface-engine/controls';
import { Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { messageOf } from '../api';

const percent = (value: number) => String(Math.round(value * 1000) / 10);
const dayLabel = (date: string) => date.split('-').reverse().slice(0, 2).join('/');

/** EST-21: retenção desejada, limites diários, grupos de configuração e previsão de volume (14 dias). */
export function StudySettingsPanel({ overview, refresh }: { overview: StudyOverview; refresh(): void }) {
  const { scope, save, state } = useApp();
  const settings = overview.settings;
  const [retention, setRetention] = useState(percent(settings?.desiredRetention ?? 0.9)),
    [newPerDay, setNewPerDay] = useState(String(settings?.newCardsPerDay ?? 20)),
    [maxReviews, setMaxReviews] = useState(settings?.maxReviewsPerDay == null ? '' : String(settings.maxReviewsPerDay)),
    [groups, setGroups] = useState<StudySettingsGroup[]>(settings?.groups ?? []),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false);
  const load = overview.reviewLoad;
  const subjects = (state?.subjects ?? []).filter((s) => !s.archivedAt);
  const patch = (index: number, change: Partial<StudySettingsGroup>) =>
    setGroups((current) => current.map((g, i) => (i === index ? { ...g, ...change } : g)));
  async function submit() {
    setError('');
    setSaved(false);
    try {
      const result = await save({
        type: 'studySettings.save',
        scope,
        desiredRetention: Number(retention.replace(',', '.')) / 100,
        newCardsPerDay: Number(newPerDay),
        maxReviewsPerDay: maxReviews.trim() ? Number(maxReviews) : null,
        groups,
      } as Parameters<typeof save>[0]);
      if (result) {
        setSaved(true);
        refresh();
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  const maxCount = Math.max(1, ...(load?.forecast ?? []).map((item) => item.count));
  return (
    <Surface label="Revisão espaçada">
      <h2>Revisão espaçada</h2>
      {load && (
        <>
          <p>
            Hoje: {load.newDueNow} novo(s) e {load.reviewsDueNow} revisão(ões) disponíveis; já feitos hoje:{' '}
            {load.newStudiedToday} novo(s) e {load.reviewsDoneToday} revisão(ões).
          </p>
          {load.forecast.length > 0 && (
            <p className="field-help">
              Previsão de volume (14 dias):{' '}
              {load.forecast.map((item) => `${dayLabel(item.date)}: ${item.count}`).join(' · ')}
              {load.forecast.some((item) => item.count === maxCount && maxCount > 20) &&
                ' · há dias com carga alta; considere reduzir cartões novos.'}
            </p>
          )}
        </>
      )}
      <Disclosure label="Preferências de revisão e limites">
        <div className="project-target-fields">
          <label>
            Retenção desejada (%)
            <TextField aria-label="Retenção desejada (%)" inputMode="decimal" value={retention} maxLength={5} onChange={(e) => setRetention(e.target.value)} />
          </label>
          <label>
            Cartões novos por dia
            <TextField aria-label="Cartões novos por dia" inputMode="numeric" value={newPerDay} maxLength={3} onChange={(e) => setNewPerDay(e.target.value)} />
          </label>
          <label>
            Limite de revisões por dia
            <TextField aria-label="Limite de revisões por dia" inputMode="numeric" placeholder="Sem limite" value={maxReviews} maxLength={4} onChange={(e) => setMaxReviews(e.target.value)} />
          </label>
        </div>
        <p className="field-help">
          Entre 70% e 99%. Maior retenção gera mais revisões. A mudança vale para cartões criados depois; os
          existentes mantêm os parâmetros com que foram registrados.
        </p>
        {groups.map((group, index) => (
          <fieldset key={group.id}>
            <legend>Grupo {index + 1}</legend>
            <div className="project-target-fields">
              <label>
                Nome do grupo
                <TextField aria-label={`Nome do grupo ${index + 1}`} value={group.name} maxLength={80} onChange={(e) => patch(index, { name: e.target.value })} />
              </label>
              <label>
                Retenção do grupo (%)
                <TextField
                  aria-label={`Retenção do grupo ${index + 1}`}
                  inputMode="decimal"
                  value={percent(group.desiredRetention)}
                  maxLength={5}
                  onChange={(e) => patch(index, { desiredRetention: Number(e.target.value.replace(',', '.')) / 100 })}
                />
              </label>
              <label>
                Novos por dia no grupo
                <TextField aria-label={`Novos por dia do grupo ${index + 1}`} inputMode="numeric" value={String(group.newCardsPerDay)} maxLength={3} onChange={(e) => patch(index, { newCardsPerDay: Number(e.target.value) || 0 })} />
              </label>
            </div>
            <div className="actions">
              {subjects.map((subject) => (
                <CheckboxField
                  key={subject.id}
                  label={subject.name}
                  checked={group.subjectIds.includes(subject.id)}
                  onCheckedChange={(checked) =>
                    patch(index, {
                      subjectIds: checked
                        ? [...group.subjectIds, subject.id]
                        : group.subjectIds.filter((id) => id !== subject.id),
                    })
                  }
                />
              ))}
            </div>
            <Button size="compact" variant="text" onClick={() => setGroups(groups.filter((_, i) => i !== index))}>
              Remover grupo
            </Button>
          </fieldset>
        ))}
        <div className="actions">
          <Button
            variant="secondary"
            onClick={() =>
              setGroups([
                ...groups,
                { id: `g${Date.now().toString(36)}`, name: 'Novo grupo', desiredRetention: Number(retention.replace(',', '.')) / 100 || 0.9, newCardsPerDay: Number(newPerDay) || 20, subjectIds: [] },
              ])
            }
          >
            Adicionar grupo de configuração
          </Button>
          <Button onClick={submit}>Salvar preferências</Button>
        </div>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Preferências salvas.</p>}
      </Disclosure>
    </Surface>
  );
}
export type { StudySettings };
