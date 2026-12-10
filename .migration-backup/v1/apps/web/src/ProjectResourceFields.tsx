import type { ReferenceInput, StudySubjectInput, StudyProgramInput, StudyWeeklySlot } from '@imperador/contracts';
import { studyTextSimilarity } from '@imperador/domain';
import { useApp } from './state';
import {
  CheckboxField,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';

export const initialReference = (): ReferenceInput => ({
  title: '',
  kind: 'url',
  locator: '',
  excerpt: '',
  provenance: '',
  atenaAllowed: false,
});

export function ReferenceFields({
  value,
  onChange,
  prefix = 'reference',
}: {
  value: ReferenceInput;
  onChange(value: ReferenceInput): void;
  prefix?: string;
}) {
  return (
    <>
      <label htmlFor={`${prefix}-title`}>Título da referência</label>
      <TextField
        id={`${prefix}-title`}
        required
        maxLength={200}
        value={value.title}
        onChange={(event) => onChange({ ...value, title: event.target.value })}
      />
      <label htmlFor={`${prefix}-kind`}>Tipo de referência</label>
      <SelectField
        id={`${prefix}-kind`}
        aria-label="Tipo de referência"
        value={value.kind}
        onValueChange={(kind) => onChange({ ...value, kind: kind as ReferenceInput['kind'] })}
        options={[
          { value: 'url', label: 'Link' },
          { value: 'text', label: 'Texto ou anotação' },
        ]}
      />
      <label htmlFor={`${prefix}-locator`}>
        {value.kind === 'url' ? 'Endereço do link' : 'Origem ou localização'}
      </label>
      <TextField
        id={`${prefix}-locator`}
        value={value.locator}
        required
        maxLength={2000}
        autoComplete="off"
        type={value.kind === 'url' ? 'url' : 'text'}
        onChange={(event) => onChange({ ...value, locator: event.target.value })}
      />
      <label htmlFor={`${prefix}-excerpt`}>
        {value.kind === 'text' ? 'Texto da referência' : 'Trecho ou anotação'}
      </label>
      <TextAreaField
        id={`${prefix}-excerpt`}
        value={value.excerpt}
        rows={4}
        maxLength={12000}
        onChange={(event) => onChange({ ...value, excerpt: event.target.value })}
      />
      <Disclosure label="Origem e uso pela Atena">
        <label htmlFor={`${prefix}-provenance`}>Proveniência</label>
        <TextAreaField
          id={`${prefix}-provenance`}
          value={value.provenance}
          rows={2}
          maxLength={2000}
          onChange={(event) => onChange({ ...value, provenance: event.target.value })}
        />
        <CheckboxField
          label="Permitir que a Atena consulte este conteúdo"
          checked={value.atenaAllowed}
          onCheckedChange={(checked) => onChange({ ...value, atenaAllowed: checked === true })}
        />
      </Disclosure>
    </>
  );
}

const WEEKDAY_LABELS: Array<[number, string]> = [
  [1, 'Segunda-feira'],
  [2, 'Terça-feira'],
  [3, 'Quarta-feira'],
  [4, 'Quinta-feira'],
  [5, 'Sexta-feira'],
  [6, 'Sábado'],
  [0, 'Domingo'],
];

export function SubjectFields({
  value,
  onChange,
  prefix = 'subject',
}: {
  value: StudySubjectInput;
  onChange(value: StudySubjectInput): void;
  prefix?: string;
}) {
  const slots = value.weeklyPlan ?? [];
  const { state } = useApp();
  // EST-04: sugere reutilizar matéria ativa com nome parecido, sem bloquear a criação.
  const similar =
    value.name.trim().length >= 3
      ? (state?.subjects ?? [])
          .filter(
            (item) =>
              !item.archivedAt &&
              item.name !== value.name &&
              studyTextSimilarity(item.name, value.name) >= 0.6,
          )
          .slice(0, 3)
      : [];
  const setMinutes = (weekday: number, text: string) => {
    const rest = slots.filter((slot) => slot.weekday !== weekday);
    const minutes = Number(text);
    const next: StudyWeeklySlot[] =
      text.trim() === '' ? rest : [...rest, { weekday, minutes }];
    onChange({ ...value, weeklyPlan: next.sort((a, b) => a.weekday - b.weekday) });
  };
  return (
    <>
      <label htmlFor={`${prefix}-name`}>Nome da matéria</label>
      <TextField
        id={`${prefix}-name`}
        required
        maxLength={100}
        value={value.name}
        onChange={(event) => onChange({ ...value, name: event.target.value })}
      />
      {similar.length > 0 && (
        <p className="field-help" role="status">
          Já existe matéria parecida: {similar.map((item) => item.name).join(', ')}. Considere
          reutilizá-la em vez de criar outra.
        </p>
      )}
      <label htmlFor={`${prefix}-tags`}>Etiquetas (separadas por vírgula)</label>
      <TextField
        id={`${prefix}-tags`}
        maxLength={400}
        value={(value.tags ?? []).join(', ')}
        onChange={(event) =>
          onChange({ ...value, tags: event.target.value.split(',').map((t) => t.trim()).filter(Boolean) })
        }
      />
      {(state?.subjects ?? []).filter((item) => !item.archivedAt && item.name !== value.name).length > 0 && (
        <fieldset>
          <legend>Relacionada a (interdisciplinar)</legend>
          <div className="actions">
            {(state?.subjects ?? [])
              .filter((item) => !item.archivedAt && item.name !== value.name)
              .map((item) => (
                <CheckboxField
                  key={item.id}
                  label={item.name}
                  checked={(value.relatedSubjectIds ?? []).includes(item.id)}
                  onCheckedChange={(checked) =>
                    onChange({
                      ...value,
                      relatedSubjectIds: checked
                        ? [...(value.relatedSubjectIds ?? []), item.id]
                        : (value.relatedSubjectIds ?? []).filter((id) => id !== item.id),
                    })
                  }
                />
              ))}
          </div>
        </fieldset>
      )}
      <label htmlFor={`${prefix}-objective`}>Objetivo de aprendizagem</label>
      <TextAreaField
        id={`${prefix}-objective`}
        rows={3}
        maxLength={2000}
        value={value.objective}
        onChange={(event) => onChange({ ...value, objective: event.target.value })}
      />
      <Disclosure label="Cronograma semanal (opcional)">
        <div className="study-inline-fields">
          {WEEKDAY_LABELS.map(([weekday, label]) => (
            <label key={weekday} htmlFor={`${prefix}-weekly-${weekday}`}>
              {label} (minutos)
              <TextField
                id={`${prefix}-weekly-${weekday}`}
                type="number"
                min={5}
                max={600}
                step={5}
                placeholder="—"
                value={String(slots.find((slot) => slot.weekday === weekday)?.minutes ?? '')}
                onChange={(event) => setMinutes(weekday, event.target.value)}
              />
            </label>
          ))}
        </div>
        <p className="field-help">
          De 5 a 600 minutos por dia. Dias em branco não entram no cronograma; o horário será
          proposto no dia escolhido.
        </p>
      </Disclosure>
    </>
  );
}

export type ProgramScheduleDraft = Pick<
  StudyProgramInput,
  'title' | 'goal' | 'startDate' | 'weekdays'
> & {
  endDate: string;
  minutes: string;
  time: string;
  /** EST-06/07: recorrência avançada (só nos formulários de programa de estudo). */
  adv?: ProgramAdvancedDraft;
};
export interface ProgramAdvancedDraft {
  intervalDays: string;
  weeklyMinutes: string;
  sessionsPerWeek: string;
  overduePolicy: string;
  pauses: string;
  skipDates: string;
}
const overdueLabels: Array<[string, string]> = [
  ['skip', 'Pular o atraso e seguir (sem dívida)'],
  ['keep', 'Manter o atraso pendente'],
  ['reschedule', 'Reagendar a prática atrasada'],
  ['redistribute', 'Redistribuir o tempo na próxima prática'],
  ['weekly_only', 'Cumprir somente a meta semanal'],
];
export const initialProgramAdvanced = (value?: Partial<StudyProgramInput>): ProgramAdvancedDraft => ({
  intervalDays: value?.intervalDays == null ? '' : String(value.intervalDays),
  weeklyMinutes: value?.weeklyMinutes == null ? '' : String(value.weeklyMinutes),
  sessionsPerWeek: value?.sessionsPerWeek == null ? '' : String(value.sessionsPerWeek),
  overduePolicy: value?.overduePolicy ?? 'skip',
  pauses: (value?.pauses ?? []).map((p) => `${p.from} ${p.to}${p.kind === 'vacation' ? ' férias' : ''}`).join('\n'),
  skipDates: (value?.skipDates ?? []).join(' '),
});
/** Converte o rascunho avançado em campos do comando (erro de texto vira mensagem de validação). */
export function programAdvancedInput(adv: ProgramAdvancedDraft | undefined): Partial<StudyProgramInput> {
  if (!adv) return {};
  const num = (text: string) => (text.trim() ? Number(text.trim()) : null);
  return {
    intervalDays: num(adv.intervalDays),
    weeklyMinutes: num(adv.weeklyMinutes),
    sessionsPerWeek: num(adv.sessionsPerWeek),
    overduePolicy: adv.overduePolicy as StudyProgramInput['overduePolicy'],
    pauses: adv.pauses
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [from, to, kind] = line.split(/\s+/);
        return { from, to: to ?? from, kind: /^f[eé]rias$/i.test(kind ?? '') ? ('vacation' as const) : ('pause' as const) };
      }),
    skipDates: adv.skipDates.split(/[\s,;]+/).filter(Boolean),
  };
}
export const initialProgramSchedule = (
  value?: Partial<StudyProgramInput>,
  withAdvanced = false,
): ProgramScheduleDraft => ({
  ...(withAdvanced ? { adv: initialProgramAdvanced(value) } : {}),
  title: value?.title ?? '',
  goal: value?.goal ?? '',
  startDate: value?.startDate ?? '',
  endDate: value?.endDate ?? '',
  weekdays: value?.weekdays ?? [1, 2, 3, 4, 5],
  minutes: value?.minutes == null ? '' : String(value.minutes),
  time: value?.time ?? '',
});
/** EST-06: qualquer dia da semana (valor 0 = domingo). */
const weekdays: Array<[number, string]> = [
  [1, 'Segunda-feira'],
  [2, 'Terça-feira'],
  [3, 'Quarta-feira'],
  [4, 'Quinta-feira'],
  [5, 'Sexta-feira'],
  [6, 'Sábado'],
  [0, 'Domingo'],
];

export function ProgramScheduleFields({
  value,
  onChange,
  prefix = 'study-program',
  showTitle = true,
}: {
  value: ProgramScheduleDraft;
  onChange(value: ProgramScheduleDraft): void;
  prefix?: string;
  showTitle?: boolean;
}) {
  const adv = value.adv;
  const setAdv = (patch: Partial<ProgramAdvancedDraft>) => onChange({ ...value, adv: { ...adv!, ...patch } });
  return (
    <>
      {showTitle && (
        <>
          <label htmlFor={`${prefix}-title`}>Nome da prática</label>
          <TextField
            id={`${prefix}-title`}
            required
            maxLength={180}
            value={value.title}
            onChange={(event) => onChange({ ...value, title: event.target.value })}
          />
        </>
      )}
      <div className="project-target-fields">
        <label>
          Começar em
          <TextField
            aria-label="Começar em"
            id={`${prefix}-start`}
            required
            placeholder="aaaa-mm-dd"
            value={value.startDate}
            maxLength={10}
            onChange={(event) => onChange({ ...value, startDate: event.target.value })}
          />
        </label>
        <label>
          Repetir até
          <TextField
            aria-label="Repetir até"
            id={`${prefix}-end`}
            placeholder="Opcional · aaaa-mm-dd"
            value={value.endDate}
            maxLength={10}
            onChange={(event) => onChange({ ...value, endDate: event.target.value })}
          />
        </label>
      </div>
      <fieldset>
        <legend>Dias de estudo</legend>
        <div className="actions">
          {weekdays.map(([day, label]) => (
            <CheckboxField
              key={label}
              label={label}
              checked={value.weekdays.includes(day)}
              onCheckedChange={(checked) =>
                onChange({
                  ...value,
                  weekdays: checked
                    ? [...new Set([...value.weekdays, day])].sort((a, b) => a - b)
                    : value.weekdays.filter((item) => item !== day),
                })
              }
            />
          ))}
        </div>
      </fieldset>
      <div className="project-target-fields">
        <label>
          Minutos por prática
          <TextField
            aria-label="Minutos por prática"
            id={`${prefix}-minutes`}
            required
            inputMode="numeric"
            value={value.minutes}
            maxLength={3}
            onChange={(event) => onChange({ ...value, minutes: event.target.value })}
          />
        </label>
        <label>
          Horário da prática
          <TextField
            aria-label="Horário da prática"
            id={`${prefix}-time`}
            placeholder="Opcional · hh:mm"
            value={value.time}
            maxLength={5}
            onChange={(event) => onChange({ ...value, time: event.target.value })}
          />
        </label>
      </div>
      <label htmlFor={`${prefix}-goal`}>Resultado de aprendizagem</label>
      <TextAreaField
        id={`${prefix}-goal`}
        rows={2}
        maxLength={2000}
        value={value.goal}
        onChange={(event) => onChange({ ...value, goal: event.target.value })}
      />
      <p className="field-help">
        Cada prática terá seu próprio dia. O tempo realizado será registrado quando você estudar.
      </p>
      {adv && (
        <Disclosure label="Metas, intervalos, pausas e atraso">
          <div className="project-target-fields">
            <label>
              A cada quantos dias (opcional)
              <TextField
                aria-label="Intervalo em dias"
                id={`${prefix}-interval`}
                inputMode="numeric"
                placeholder="Ex.: 3 (ignora os dias da semana)"
                value={adv.intervalDays}
                maxLength={2}
                onChange={(event) => setAdv({ intervalDays: event.target.value })}
              />
            </label>
            <label>
              Meta semanal em minutos
              <TextField
                aria-label="Meta semanal em minutos"
                id={`${prefix}-weekly`}
                inputMode="numeric"
                placeholder="Opcional"
                value={adv.weeklyMinutes}
                maxLength={4}
                onChange={(event) => setAdv({ weeklyMinutes: event.target.value })}
              />
            </label>
            <label>
              Máximo de sessões por semana
              <TextField
                aria-label="Máximo de sessões por semana"
                id={`${prefix}-sessions`}
                inputMode="numeric"
                placeholder="Opcional"
                value={adv.sessionsPerWeek}
                maxLength={1}
                onChange={(event) => setAdv({ sessionsPerWeek: event.target.value })}
              />
            </label>
          </div>
          <label htmlFor={`${prefix}-overdue`}>Quando uma prática atrasar</label>
          <SelectField
            id={`${prefix}-overdue`}
            aria-label="Quando uma prática atrasar"
            value={adv.overduePolicy}
            onValueChange={(overduePolicy) => setAdv({ overduePolicy })}
            options={overdueLabels.map(([v, label]) => ({ value: v, label }))}
          />
          <label htmlFor={`${prefix}-pauses`}>Pausas e férias (uma por linha: início fim [férias])</label>
          <TextAreaField
            id={`${prefix}-pauses`}
            rows={2}
            placeholder="2030-07-01 2030-07-15 férias"
            value={adv.pauses}
            onChange={(event) => setAdv({ pauses: event.target.value })}
          />
          <label htmlFor={`${prefix}-skips`}>Datas sem prática (aaaa-mm-dd, separadas por espaço)</label>
          <TextField
            id={`${prefix}-skips`}
            value={adv.skipDates}
            onChange={(event) => setAdv({ skipDates: event.target.value })}
          />
        </Disclosure>
      )}
    </>
  );
}
