import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  Followup,
  FollowupInput,
  FollowupMode,
  FollowupStatus,
  FollowupUnit,
} from '@imperador/contracts';
import { followupIntervals, parseCivilDate, requiredDueDate } from '@imperador/domain';
import { FollowupCheckActions } from './FollowupCheckActions';
import {
  Button,
  DialogModal,
  Disclosure,
  SelectField,
  TextField,
} from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  SectionHeader,
  Surface,
} from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { PageTitle, useDraftGuard } from './ui';
import { civilLabel } from './TaskPlanning';
import { messageOf } from './api';

const unitLabels: Record<FollowupUnit, [string, string]> = {
  hours: ['hora', 'horas'],
  days: ['dia', 'dias'],
  weeks: ['semana', 'semanas'],
  months: ['mês', 'meses'],
};
const modeLabels: Record<FollowupMode, string> = {
  fixed: 'Série fixa (a cada intervalo, sem deslocar)',
  after_contact: 'Depois do último contato',
  date: 'Em uma data específica',
};
const frequencyLabel = (item: Followup) => {
  if (item.recurrenceMode === 'date') return 'Data específica';
  const value = item.intervalValue ?? item.intervalDays;
  const unit = unitLabels[item.intervalUnit ?? 'days'][value === 1 ? 0 : 1];
  return `${item.recurrenceMode === 'fixed' ? 'Fixo: a cada' : 'Após contato:'} ${value} ${unit}`;
};
const labels: Record<FollowupStatus, string> = {
  active: 'Ativo',
  paused: 'Pausado',
  resolved: 'Resolvido',
};
export function Followups() {
  const { state } = useApp();
  const items = state!.followups ?? [];
  return (
    <>
      <PageTitle
        eyebrow="Tarefas / Acompanhamentos"
        title="Acompanhamentos"
        description="Esperar sem perder o assunto: uma checagem por vez, no intervalo que você escolher."
        actions={
          <>
            <Button asChild variant="text">
              <Link to="/tarefas">Tarefas</Link>
            </Button>
            <Button asChild variant="primary">
              <Link to="/tarefas/acompanhamentos/novo">Criar acompanhamento</Link>
            </Button>
          </>
        }
      />
      <Surface>
        <SectionHeader
          title={items.length === 1 ? '1 acompanhamento' : `${items.length} acompanhamentos`}
        />
        {items.length ? (
          <DataGrid
            rows={items}
            rowKey={(item) => item.id}
            caption="Acompanhamentos"
            columns={[
              {
                key: 'title',
                label: 'Assunto',
                render: (item) => (
                  <Link className="record-link" to={`/tarefas/acompanhamentos/${item.id}`}>
                    {item.title}
                  </Link>
                ),
              },
              { key: 'status', label: 'Situação', render: (item) => labels[item.status] },
              {
                key: 'next',
                label: 'Próxima checagem',
                render: (item) =>
                  item.activeTaskId ? (
                    <Link to={`/tarefas/${item.activeTaskId}`}>Checagem aberta</Link>
                  ) : item.status === 'active' ? (
                    <span className="task-count">{civilLabel(item.nextCheckDate)}</span>
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'interval',
                label: 'Frequência',
                render: (item) => <span className="task-count">{frequencyLabel(item)}</span>,
              },
              {
                key: 'decide',
                label: 'Decidir',
                render: (item) => (
                  <>
                    {item.pausedReason && item.status === 'paused' && (
                      <span className="field-help">{item.pausedReason}</span>
                    )}
                    <FollowupCheckActions followup={item} />
                  </>
                ),
              },
            ]}
          />
        ) : (
          <EmptyState
            title="Nenhuma espera em acompanhamento"
            description="Use para retornos, respostas e assuntos que ainda não têm data certa de desfecho. Exemplo: aguardar a resposta de um orçamento e checar a cada 3 dias."
            action={
              <Button asChild variant="secondary">
                <Link to="/tarefas/acompanhamentos/novo">Criar acompanhamento</Link>
              </Button>
            }
          />
        )}
      </Surface>
    </>
  );
}
type Draft = {
  title: string;
  projectId: string | null;
  intervalValue: string;
  intervalUnit: FollowupUnit;
  mode: FollowupMode;
  time: string;
  next: string;
  external: string;
  status: FollowupStatus;
};
function fromRule(rule?: Partial<FollowupInput> & { status?: FollowupStatus }): Draft {
  return {
    title: rule?.title ?? '',
    projectId: rule?.projectId ?? null,
    intervalValue: String(rule?.intervalValue ?? rule?.intervalDays ?? 3),
    intervalUnit: rule?.intervalUnit ?? 'days',
    mode: rule?.recurrenceMode ?? 'after_contact',
    time: rule?.nextCheckTime ?? '',
    next: rule?.nextCheckDate ? civilLabel(rule.nextCheckDate) : '',
    external: rule?.externalDueDate ? civilLabel(rule.externalDueDate) : '',
    status: rule?.status ?? 'active',
  };
}
const civil = (value: string) => {
  const clean = value.trim();
  return /^\d{2}\/\d{2}\/\d{4}$/.test(clean) ? clean.split('/').reverse().join('-') : clean;
};
export function FollowupEditor() {
  const { id } = useParams();
  const { state } = useApp();
  const [initial] = useState(() => state!.followups?.find((item) => item.id === id));
  if (id && !initial)
    return <PageTitle eyebrow="Acompanhamentos" title="Acompanhamento indisponível" />;
  return <FollowupForm key={id ?? 'new'} initial={initial} />;
}
function FollowupForm({ initial }: { initial?: Followup }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  const navigate = useNavigate();
  const command = pending?.request.command;
  const recovery =
    command?.type === 'followup.create' && !initial
      ? command
      : command?.type === 'followup.update' && command.followupId === initial?.id
        ? command
        : null;
  const [base, setBase] = useState(() => fromRule(initial));
  const [draft, setDraft] = useState(() => fromRule(recovery ?? initial));
  const [version, setVersion] = useState(
    recovery && 'expectedVersion' in recovery ? recovery.expectedVersion : (initial?.version ?? 0),
  );
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const current = initial ? state!.followups?.find((item) => item.id === initial.id) : undefined;
  const parentProject = state!.projects.find(
    (project) => project.id === (current?.projectId ?? draft.projectId),
  );
  const locked = Boolean(parentProject?.archivedAt) || parentProject?.lifecycle === 'completed';
  const changed = Boolean(current && current.version !== version);
  const removed = Boolean(initial && !current);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const { release, confirmLeave } = useDraftGuard(dirty);
  const blockedOnFollowup = blocked(
    initial ? { type: 'followup.update', scope, followupId: initial.id } : { type: 'followup.create', scope },
  );
  const history = initial ? state!.tasks.filter((item) => item.followupId === initial.id) : [];
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const input: FollowupInput = {
        title: draft.title,
        projectId: draft.projectId,
        intervalDays: Math.max(1, Math.min(3650, Number(draft.intervalValue) || 1)),
        intervalUnit: draft.intervalUnit,
        intervalValue: Math.max(1, Math.round(Number(draft.intervalValue) || 1)),
        recurrenceMode: draft.mode,
        nextCheckTime: draft.time.trim() || null,
        nextCheckDate: requiredDueDate(civil(draft.next)),
        externalDueDate: parseCivilDate(civil(draft.external) || null),
      };
      const result = await save(
        initial
          ? {
              type: 'followup.update',
              scope,
              followupId: initial.id,
              expectedVersion: version,
              status: draft.status,
              ...input,
            }
          : { type: 'followup.create', scope, ...input },
        '/tarefas/acompanhamentos',
      );
      if (result) {
        release();
        navigate('/tarefas/acompanhamentos');
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  function review() {
    if (!current) return;
    const next = fromRule(current);
    setDraft({
      title: draft.title === base.title ? next.title : draft.title,
      projectId: draft.projectId === base.projectId ? next.projectId : draft.projectId,
      intervalValue: draft.intervalValue === base.intervalValue ? next.intervalValue : draft.intervalValue,
      intervalUnit: draft.intervalUnit === base.intervalUnit ? next.intervalUnit : draft.intervalUnit,
      mode: draft.mode === base.mode ? next.mode : draft.mode,
      time: draft.time === base.time ? next.time : draft.time,
      next: draft.next === base.next ? next.next : draft.next,
      external: draft.external === base.external ? next.external : draft.external,
      status: draft.status === base.status ? next.status : draft.status,
    });
    setBase(next);
    setVersion(current.version);
    setError('');
  }
  async function remove() {
    if (!initial) return;
    setError('');
    try {
      const result = await save(
        { type: 'followup.delete', scope, followupId: initial.id, expectedVersion: version },
        '/tarefas/acompanhamentos',
      );
      if (result) {
        release();
        navigate('/tarefas/acompanhamentos');
      }
    } catch (reason) {
      setError(messageOf(reason));
      setDeleting(false);
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Tarefas / Acompanhamentos"
        title={initial ? 'Acompanhar o assunto.' : 'O que você está aguardando?'}
      />
      <div className="form-layout">
        <Surface>
          <form className="record-form" data-dirty={dirty} onSubmit={submit}>
            {removed && (
              <p role="alert">O acompanhamento foi removido. Seu rascunho foi preservado.</p>
            )}
            {changed && (
              <div className="management-review" role="alert">
                <p>O acompanhamento mudou. Revise sem perder seus campos editados.</p>
                <Button onClick={review}>Revisar versão atual</Button>
              </div>
            )}
            {locked && (
              <p role="alert">Restaure ou reabra o projeto para alterar este acompanhamento.</p>
            )}
            <fieldset disabled={blockedOnFollowup || removed || locked}>
              <legend className="engine-sr-only">Configurar acompanhamento</legend>
              <label htmlFor="followup-title">Assunto</label>
              <TextField
                id="followup-title"
                value={draft.title}
                required
                maxLength={180}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                placeholder="Ex.: Retorno da inscrição"
              />
              <label htmlFor="followup-next">
                {initial ? 'Próxima checagem' : 'Primeira checagem'}
              </label>
              <TextField
                id="followup-next"
                value={draft.next}
                required
                maxLength={10}
                placeholder="dd/mm/aaaa"
                disabled={Boolean(current?.activeTaskId)}
                onChange={(event) => setDraft({ ...draft, next: event.target.value })}
              />
              <label htmlFor="followup-mode">Como repetir</label>
              <SelectField
                id="followup-mode"
                aria-label="Como repetir a verificação"
                value={draft.mode}
                onValueChange={(value) => setDraft({ ...draft, mode: value as FollowupMode })}
                options={(Object.keys(modeLabels) as FollowupMode[]).map((value) => ({
                  value,
                  label: modeLabels[value],
                }))}
              />
              {draft.mode !== 'date' && (
                <>
                  <label htmlFor="followup-interval">Verificar a cada</label>
                  <div className="actions">
                    <TextField
                      id="followup-interval"
                      aria-label="Quantidade do intervalo"
                      value={draft.intervalValue}
                      inputMode="numeric"
                      maxLength={4}
                      onChange={(event) =>
                        setDraft({ ...draft, intervalValue: event.target.value.replace(/\D/g, '') })
                      }
                    />
                    <SelectField
                      id="followup-unit"
                      aria-label="Unidade do intervalo"
                      value={draft.intervalUnit}
                      onValueChange={(value) => setDraft({ ...draft, intervalUnit: value as FollowupUnit })}
                      options={(Object.keys(unitLabels) as FollowupUnit[]).map((value) => ({
                        value,
                        label: unitLabels[value][1],
                      }))}
                    />
                  </div>
                  <div className="actions" role="group" aria-label="Atalhos de intervalo">
                    {followupIntervals.map((value) => (
                      <Button
                        key={value}
                        variant="text"
                        size="compact"
                        onClick={() =>
                          setDraft({ ...draft, intervalValue: String(value), intervalUnit: 'days' })
                        }
                      >
                        {value} dias
                      </Button>
                    ))}
                  </div>
                </>
              )}
              <label htmlFor="followup-time">Horário da checagem · opcional</label>
              <TextField
                id="followup-time"
                value={draft.time}
                maxLength={5}
                placeholder="HH:MM"
                onChange={(event) => setDraft({ ...draft, time: event.target.value })}
              />
              {initial && (
                <>
                  <label htmlFor="followup-status">Situação</label>
                  <SelectField
                    id="followup-status"
                    aria-label="Situação do acompanhamento"
                    value={draft.status}
                    onValueChange={(value) =>
                      setDraft({ ...draft, status: value as FollowupStatus })
                    }
                    options={Object.entries(labels).map(([value, label]) => ({ value, label }))}
                  />
                </>
              )}
              <Disclosure
                label="Mais opções"
                defaultOpen={Boolean(draft.projectId || draft.external)}
              >
                <label htmlFor="followup-project">Projeto · opcional</label>
                <SelectField
                  id="followup-project"
                  aria-label="Projeto do acompanhamento"
                  value={draft.projectId ?? 'none'}
                  onValueChange={(value) =>
                    setDraft({ ...draft, projectId: value === 'none' ? null : value })
                  }
                  options={[
                    { value: 'none', label: 'Sem projeto' },
                    ...state!.projects
                      .filter(
                        (item) =>
                          item.id === draft.projectId ||
                          (!item.archivedAt && item.lifecycle !== 'completed'),
                      )
                      .map((item) => ({ value: item.id, label: item.name })),
                  ]}
                />
                <label htmlFor="followup-external">Limite externo · opcional</label>
                <TextField
                  id="followup-external"
                  value={draft.external}
                  maxLength={10}
                  placeholder="dd/mm/aaaa"
                  onChange={(event) => setDraft({ ...draft, external: event.target.value })}
                />
                <p className="field-help">
                  Uma data informada por terceiros, separada da checagem.
                </p>
              </Disclosure>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <Button type="submit" variant="primary" disabled={changed}>
                  {busy ? 'Salvando…' : 'Salvar acompanhamento'}
                </Button>
                <Button asChild variant="text">
                  <Link to="/tarefas/acompanhamentos">Voltar</Link>
                </Button>
              </div>
              {initial && (
                <Button variant="text" onClick={() => setDeleting(true)} disabled={changed}>
                  Excluir acompanhamento
                </Button>
              )}
            </fieldset>
          </form>
        </Surface>
        <aside className="form-aside">
          <h2>Uma checagem por vez.</h2>
          <p>
            Ao concluir a checagem, o intervalo começa novamente. O assunto só se encerra quando
            você marcar Resolvido.
          </p>
          <p>Checagens automáticas respeitam o descanso configurado na sua política.</p>
          {current?.activeTaskId && (
            <p>
              <Link className="record-link" to={`/tarefas/${current.activeTaskId}`}>
                Abrir checagem pendente
              </Link>
            </p>
          )}
          {current?.lastCheckedDate && (
            <p>Última checagem: {civilLabel(current.lastCheckedDate)}.</p>
          )}
          {current?.externalDueDate && (
            <p>Limite externo: {civilLabel(current.externalDueDate)}.</p>
          )}
          {history.length > 0 && (
            <>
              <h3>Checagens registradas</h3>
              <ul className="task-relations">
                {history.map((item) => (
                  <li key={item.id}>
                    <Link to={`/tarefas/${item.id}`}>
                      {item.dueDate ? civilLabel(item.dueDate) : item.title}
                    </Link>
                    <span className="field-help">
                      {item.status === 'completed' ? 'Concluída' : 'Pendente'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
      <DialogModal
        open={deleting}
        onOpenChange={setDeleting}
        title="Excluir acompanhamento?"
        description="As checagens e o histórico permanecem. Trate a checagem aberta antes de excluir."
      >
        <div className="actions">
          <Button onClick={remove} disabled={blockedOnFollowup} variant="primary">
            Confirmar exclusão
          </Button>
          <Button onClick={() => setDeleting(false)}>Cancelar</Button>
        </div>
      </DialogModal>
    </>
  );
}
