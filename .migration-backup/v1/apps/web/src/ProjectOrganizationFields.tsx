import type { Ref } from 'react';
import type { ProjectCreateDetails } from '@imperador/contracts';
import {
  DateField,
  Disclosure,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { civilToday } from './settings/preferences';

export const initialProjectDetails = (): ProjectCreateDetails => ({
  criteria: '',
  description: '',
  lifecycle: 'planned',
  targetPrecision: 'none',
  targetValue: null,
});

const MONTHS = [
  { value: '01', label: 'Janeiro' },
  { value: '02', label: 'Fevereiro' },
  { value: '03', label: 'Março' },
  { value: '04', label: 'Abril' },
  { value: '05', label: 'Maio' },
  { value: '06', label: 'Junho' },
  { value: '07', label: 'Julho' },
  { value: '08', label: 'Agosto' },
  { value: '09', label: 'Setembro' },
  { value: '10', label: 'Outubro' },
  { value: '11', label: 'Novembro' },
  { value: '12', label: 'Dezembro' },
] as const;
const yearOptions = () => {
  const year = new Date().getFullYear();
  return Array.from({ length: 12 }, (_, index) => String(year - 1 + index)).map((value) => ({
    value,
    label: value,
  }));
};

/** One set of fields for initial creation and subsequent organization. */
export function ProjectOrganizationFields({
  value,
  onChange,
  criteriaRef,
  criteriaTourId,
  invalidTarget = false,
}: {
  value: ProjectCreateDetails;
  onChange(value: ProjectCreateDetails): void;
  criteriaRef?: Ref<HTMLTextAreaElement>;
  criteriaTourId?: string;
  invalidTarget?: boolean;
}) {
  return (
    <>
      <label htmlFor="project-criteria">Critério de conclusão</label>
      <TextAreaField
        id="project-criteria"
        rows={3}
        maxLength={2000}
        value={value.criteria}
        onChange={(event) => onChange({ ...value, criteria: event.target.value })}
        placeholder="Como reconhecer que este resultado foi alcançado?"
        ref={criteriaRef}
        data-tour-id={criteriaTourId}
      />
      <label htmlFor="project-lifecycle">Situação do projeto</label>
      <SelectField
        id="project-lifecycle"
        aria-label="Situação do projeto"
        value={value.lifecycle}
        onValueChange={(lifecycle) =>
          onChange({ ...value, lifecycle: lifecycle as ProjectCreateDetails['lifecycle'] })
        }
        options={[
          { value: 'planned', label: 'Planejado' },
          { value: 'active', label: 'Ativo' },
          { value: 'paused', label: 'Pausado' },
          { value: 'abandoned', label: 'Abandonado' },
        ]}
      />
      <div className="project-target-fields">
        <label>
          Precisão da meta
          <SelectField
            aria-label="Precisão da meta"
            value={value.targetPrecision}
            onValueChange={(precision) =>
              onChange({
                ...value,
                targetPrecision: precision as ProjectCreateDetails['targetPrecision'],
                targetValue: null,
              })
            }
            options={[
              { value: 'none', label: 'Sem meta temporal' },
              { value: 'day', label: 'Dia' },
              { value: 'month', label: 'Mês' },
              { value: 'year', label: 'Ano' },
            ]}
          />
        </label>
        {value.targetPrecision === 'day' && (
          <label>
            Meta
            <DateField
              id="project-target"
              aria-label="Meta (dia)"
              today={civilToday()}
              required
              value={value.targetValue ?? ''}
              onValueChange={(targetValue) =>
                onChange({ ...value, targetValue: targetValue || null })
              }
            />
          </label>
        )}
        {value.targetPrecision === 'month' && (
          <div className="project-target-fields">
            <label>
              Mês
              <SelectField
                aria-label="Mês da meta"
                value={(value.targetValue ?? '').split('-')[1] ?? ''}
                onValueChange={(month) =>
                  onChange({
                    ...value,
                    targetValue: `${(value.targetValue ?? '').split('-')[0] || String(new Date().getFullYear())}-${month}`,
                  })
                }
                options={MONTHS}
              />
            </label>
            <label>
              Ano
              <SelectField
                aria-label="Ano da meta"
                value={(value.targetValue ?? '').split('-')[0] || ''}
                onValueChange={(year) =>
                  onChange({
                    ...value,
                    targetValue: `${year}-${(value.targetValue ?? '').split('-')[1] || '01'}`,
                  })
                }
                options={yearOptions()}
              />
            </label>
          </div>
        )}
        {value.targetPrecision === 'year' && (
          <label>
            Meta
            <SelectField
              aria-label="Ano da meta"
              value={value.targetValue ?? ''}
              onValueChange={(year) => onChange({ ...value, targetValue: year })}
              options={yearOptions()}
            />
          </label>
        )}
      </div>
      <p className="field-help" id="project-target-help">
        Mês e ano são horizontes do projeto; não criam um prazo exato para suas tarefas.
      </p>
      <Disclosure label="Contexto e regras">
        <label htmlFor="project-description">Contexto do projeto</label>
        <TextAreaField
          id="project-description"
          rows={4}
          maxLength={2000}
          value={value.description}
          onChange={(event) => onChange({ ...value, description: event.target.value })}
        />
      </Disclosure>
    </>
  );
}
