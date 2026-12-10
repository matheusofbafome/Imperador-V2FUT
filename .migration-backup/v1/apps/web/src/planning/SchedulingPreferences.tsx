// Item 3 + G1 — Preferências de descanso e capacidade (uma política por proprietário; reserva só no Pessoal).
// Seções separadas, prévia da semana antes de salvar, exceções em lista e aviso de alterações não salvas
// na própria interface (a proteção nativa do navegador só cobre recarregar/fechar a aba).
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { SchedulingPolicy } from '@imperador/contracts';
import { parseSchedulingPolicy } from '@imperador/domain';
import { Button, Disclosure, TextField } from '@imperador/interface-engine/controls';
import { SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { messageOf } from '../api';
import { PageTitle, useDraftGuard } from '../ui';
import { useApp } from '../state';
import { civilInput, civilLabel, minutesLabel, usePolicy } from './shared';
import './planning.css';

const weekdays = [
  [1, 'Seg', 'Segunda'],
  [2, 'Ter', 'Terça'],
  [3, 'Qua', 'Quarta'],
  [4, 'Qui', 'Quinta'],
  [5, 'Sex', 'Sexta'],
  [6, 'Sáb', 'Sábado'],
  [0, 'Dom', 'Domingo'],
] as const;
interface Draft {
  timezone: string;
  restDays: number[];
  planningStart: string;
  planningEnd: string;
  workWindowStart: string;
  workWindowEnd: string;
  workMinutes: string;
  breakMinutes: string;
  exceptions: Array<{ date: string; reason: string }>;
}
const toDraft = (policy: SchedulingPolicy): Draft => ({
  ...policy,
  workMinutes: String(policy.workMinutes),
  breakMinutes: policy.breakMinutes == null ? '' : String(policy.breakMinutes),
  exceptions: policy.restDayExceptions.map((item) => ({ date: civilLabel(item.date), reason: item.reason })),
});
const minutes = (value: string, label: string) => {
  if (!/^\d{1,4}$/.test(value.trim())) throw new Error(`${label}: informe minutos inteiros.`);
  return Number(value.trim());
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Duração entre dois horários válidos (mesmo dia); null se ainda inválidos. */
function span(start: string, end: string) {
  if (!TIME.test(start.trim()) || !TIME.test(end.trim())) return null;
  const value = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const diff = value(end.trim()) - value(start.trim());
  return diff > 0 ? diff : null;
}
const savedAt = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

export function SchedulingPreferences() {
  const { save, blocked } = useApp();
  const busy = blocked({ type: 'schedulingPolicy.save', scope: 'pessoal' });
  const { data: stored, error: loadError } = usePolicy();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseVersion, setBaseVersion] = useState(0);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [exception, setException] = useState({ date: '', reason: '' });
  const { confirmLeave } = useDraftGuard(dirty);
  useEffect(() => {
    if (!stored || dirty) return;
    setDraft(toDraft(stored.policy ?? stored.reference));
    setBaseVersion(stored.version);
  }, [stored, dirty]);
  if (loadError) return <p role="alert">{loadError}</p>;
  if (!stored || !draft) return <Skeleton />;
  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setDirty(true);
    setFeedback('');
  };
  function discard() {
    if (!stored) return;
    setDraft(toDraft(stored.policy ?? stored.reference));
    setBaseVersion(stored.version);
    setDirty(false);
    setError('');
  }
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!draft) return;
    setError('');
    try {
      const policy = parseSchedulingPolicy({
        timezone: draft.timezone.trim(),
        restDays: [...draft.restDays].sort(),
        planningStart: draft.planningStart.trim(),
        planningEnd: draft.planningEnd.trim(),
        workWindowStart: draft.workWindowStart.trim(),
        workWindowEnd: draft.workWindowEnd.trim(),
        workMinutes: minutes(draft.workMinutes, 'Reserva de trabalho'),
        breakMinutes: draft.breakMinutes.trim() ? minutes(draft.breakMinutes, 'Pausas') : null,
        restDayExceptions: draft.exceptions
          .filter((item) => item.date.trim() || item.reason.trim())
          .map((item) => ({ date: civilInput(item.date), reason: item.reason.trim() })),
      });
      const result = await save(
        { type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: baseVersion, policy },
        undefined,
        { quiet: true },
      );
      if (result) {
        setDirty(false);
        setFeedback(`Preferências salvas e confirmadas às ${savedAt(result.receipt.createdAt)}.`);
      }
    } catch (cause) {
      setError(cause instanceof Error && !('status' in cause) ? cause.message : messageOf(cause));
    }
  }
  const time = (key: 'planningStart' | 'planningEnd' | 'workWindowStart' | 'workWindowEnd', label: string) => (
    <label className="preference-short">
      {label}
      <TextField
        value={draft[key]}
        onChange={(event) => change({ [key]: event.target.value })}
        placeholder="hh:mm"
        maxLength={5}
        inputMode="numeric"
        required
      />
    </label>
  );
  const planning = span(draft.planningStart, draft.planningEnd);
  const work = span(draft.workWindowStart, draft.workWindowEnd);
  const workMinutes = /^\d{1,4}$/.test(draft.workMinutes.trim()) ? Number(draft.workMinutes.trim()) : null;
  const breakMinutes = /^\d{1,4}$/.test(draft.breakMinutes.trim()) ? Number(draft.breakMinutes.trim()) : null;
  const windowHelp =
    planning === null
      ? 'Confira os horários: use hh:mm e fim depois do início, no mesmo dia.'
      : `Janela pessoal de ${minutesLabel(planning)}.`;
  const workHelp =
    work === null
      ? 'Confira os horários da janela de trabalho.'
      : `Janela de trabalho de ${minutesLabel(work)}${workMinutes != null && workMinutes > work ? ' — a reserva passa da janela.' : '.'}`;
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Configurações"
        title="Descanso e capacidade"
        description="Uma rotina sua, usada pela Central, pelo Calendário e pelos avisos. Nada é aplicado antes de você salvar."
        actions={
          <Button asChild variant="text">
            <Link to="/">Voltar à Central</Link>
          </Button>
        }
      />
      <Surface>
        <form className="record-form" data-dirty={dirty || undefined} onSubmit={(event) => void submit(event)}>
          <p className="policy-status" role="status" data-confirmed={Boolean(stored.policy)}>
            {stored.policy
              ? `Confirmado${stored.updatedAt ? ` · última gravação ${savedAt(stored.updatedAt)}` : ''}`
              : 'Não confirmado — os valores abaixo são a referência; ao salvar eles passam a valer.'}
          </p>
          {feedback && (
            <p className="field-help" role="status">
              {feedback}
            </p>
          )}
          <section className="preference-section" aria-label="Dias de descanso">
            <SectionHeader title="Dias de descanso" description="Em dias de descanso não há próxima ação nem geração automática." />
            <div className="preference-days-segmented" role="group" aria-label="Dias de descanso da semana">
              {weekdays.map(([day, short, label]) => (
                <Button
                  key={day}
                  size="compact"
                  aria-pressed={draft.restDays.includes(day)}
                  aria-label={`${label}: ${draft.restDays.includes(day) ? 'descanso' : 'dia útil'}`}
                  onClick={() =>
                    change({
                      restDays: draft.restDays.includes(day)
                        ? draft.restDays.filter((item) => item !== day)
                        : [...draft.restDays, day],
                    })
                  }
                >
                  {short}
                </Button>
              ))}
            </div>
          </section>
          <section className="preference-section" aria-label="Janela pessoal">
            <SectionHeader title="Janela pessoal" description="Início e fim do dia planejável, formato 24h, sem atravessar a meia-noite." />
            <div className="task-plan-row">
              {time('planningStart', 'Início do dia')}
              {time('planningEnd', 'Fim do dia')}
            </div>
            <p className="field-help">{windowHelp}</p>
          </section>
          <section className="preference-section" aria-label="Trabalho">
            <SectionHeader title="Trabalho" description="Janela e reserva de trabalho; a reserva só vale no âmbito Pessoal." />
            <div className="task-plan-row">
              {time('workWindowStart', 'Janela — início')}
              {time('workWindowEnd', 'Janela — fim')}
            </div>
            <p className="field-help">{workHelp}</p>
          </section>
          <section className="preference-section" aria-label="Reserva">
            <SectionHeader title="Reserva" />
            <label className="preference-short">
              Reserva de trabalho (min)
              <TextField
                value={draft.workMinutes}
                inputMode="numeric"
                maxLength={4}
                onChange={(event) => change({ workMinutes: event.target.value })}
                required
              />
            </label>
            <p className="field-help">{workMinutes == null ? 'Informe minutos inteiros.' : `Equivale a ${minutesLabel(workMinutes)}.`}</p>
          </section>
          <Disclosure
            label={`Opções avançadas — fuso ${draft.timezone || 'não informado'}, pausas ${breakMinutes == null ? 'não informadas' : minutesLabel(breakMinutes)}`}
          >
            <label>
              Fuso horário (IANA, ex.: Europe/Madrid)
              <TextField value={draft.timezone} onChange={(event) => change({ timezone: event.target.value })} maxLength={64} required />
            </label>
            <label className="preference-short">
              Pausas (min)
              <TextField
                value={draft.breakMinutes}
                inputMode="numeric"
                placeholder="Não informado"
                maxLength={4}
                onChange={(event) => change({ breakMinutes: event.target.value })}
              />
            </label>
          </Disclosure>
          <section className="preference-section" aria-label="Prévia da semana">
            <SectionHeader title="Prévia da semana" description="Como a semana fica com os valores acima, antes de salvar. Não soma tarefas nem altera a capacidade calculada pela Central." />
            <ol className="week-preview">
              {weekdays.map(([day, short]) => {
                const rest = draft.restDays.includes(day);
                return (
                  <li key={day} className="week-preview-day" data-rest={rest}>
                    <strong>{short}</strong>
                    {rest ? (
                      <span>Descanso</span>
                    ) : (
                      <>
                        <span>
                          {planning === null ? 'Janela inválida' : `${draft.planningStart}–${draft.planningEnd}`}
                        </span>
                        <span className="field-help">
                          {work === null ? 'Trabalho: inválido' : `Trabalho ${draft.workWindowStart}–${draft.workWindowEnd}`}
                        </span>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
          <section className="preference-section" aria-label="Exceções de descanso">
            <SectionHeader
              title="Exceções de descanso"
              description="Manuais, por data: liberam planejar à mão nesse dia. Gerações automáticas e avisos continuam respeitando a regra de descanso."
            />
            {draft.exceptions.length ? (
              <ul className="exception-list">
                {draft.exceptions.map((item, index) => (
                  <li key={`${item.date}-${index}`}>
                    <span>
                      <strong>{item.date || 'Sem data'}</strong> · {item.reason || 'Sem motivo'}
                    </span>
                    <Button
                      variant="text"
                      size="compact"
                      aria-label={`Remover exceção de ${item.date || 'data não informada'}`}
                      onClick={() => change({ exceptions: draft.exceptions.filter((_, i) => i !== index) })}
                    >
                      Remover
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="field-help">Nenhuma exceção cadastrada.</p>
            )}
            <div className="task-plan-row">
              <label className="preference-short">
                Data
                <TextField
                  value={exception.date}
                  placeholder="dd/mm/aaaa"
                  maxLength={10}
                  onChange={(event) => setException({ ...exception, date: event.target.value })}
                />
              </label>
              <label>
                Motivo
                <TextField value={exception.reason} maxLength={300} onChange={(event) => setException({ ...exception, reason: event.target.value })} />
              </label>
              <Button
                size="compact"
                disabled={draft.exceptions.length >= 60 || !/^\d{2}\/\d{2}\/\d{4}$/.test(exception.date.trim()) || !exception.reason.trim()}
                onClick={() => {
                  change({ exceptions: [...draft.exceptions, { date: exception.date.trim(), reason: exception.reason.trim() }] });
                  setException({ date: '', reason: '' });
                }}
              >
                Adicionar exceção
              </Button>
            </div>
          </section>
          {error && <p role="alert">{error}</p>}
          {dirty ? (
            <div className="unsaved-bar" role="region" aria-label="Alterações não salvas">
              <span>Alterações não salvas. Salve para que passem a valer.</span>
              <div className="actions">
                <Button variant="text" onClick={discard}>
                  Descartar alterações
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  {stored.policy ? 'Salvar preferências' : 'Confirmar e salvar'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="form-actions">
              <Button type="submit" variant="primary" disabled={busy}>
                {stored.policy ? 'Salvar preferências' : 'Confirmar e salvar'}
              </Button>
            </div>
          )}
        </form>
      </Surface>
      {confirmLeave}
    </>
  );
}
