// Item 3 — Replanejamento com prévia obrigatória e Desfazer protegido por versão.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DayPlanBatch, ReplanPreview, ReplanSkipReason, Task } from '@imperador/contracts';
import { nextWorkingDay, policyToday } from '@imperador/domain';
import { Button, CheckboxField, DateField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { messageOf, request } from '../api';
import { PageTitle } from '../ui';
import { useApp } from '../state';
import { civilLabel, minutesLabel, useOverview, usePolicy } from './shared';

const skipLabels: Record<ReplanSkipReason, string> = {
  NOT_FOUND: 'Não encontrada neste contexto',
  CLOSED: 'Já encerrada',
  WAITING: 'Aguardando terceiros',
  BLOCKED: 'Bloqueada por dependência',
  STUDY_LINKED: 'Ligada a bloco de estudo (replaneje pelo estudo)',
  BEYOND_EXTERNAL_DEADLINE: 'Passaria do prazo externo',
  UNCHANGED: 'Já está nesse dia',
};
const when = (date: string | null, time: string | null) =>
  date ? `${civilLabel(date)}${time ? ` às ${time}` : ''}` : 'Sem data';

export function Replan() {
  const { state, scope, session, save, blocked } = useApp();
  const { data: day } = useOverview(scope);
  const policy = usePolicy().data?.policy ?? null;
  const [selected, setSelected] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [preview, setPreview] = useState<ReplanPreview | null>(null);
  const [applied, setApplied] = useState<DayPlanBatch | null>(null);
  const [error, setError] = useState('');
  const [skippedCount, setSkippedCount] = useState(0);
  const [history, setHistory] = useState<DayPlanBatch[]>([]);
  const revision = state?.revision;
  useEffect(() => {
    if (!state) return;
    let alive = true;
    void request<{ items: DayPlanBatch[] }>(`/api/v1/day-plan/replans?scope=${scope}`)
      .then((value) => {
        if (alive) setHistory(value.items);
      })
      .catch(() => {
        if (alive) setHistory([]);
      });
    return () => {
      alive = false;
    };
  }, [scope, revision, applied?.status]);
  if (!state || !session) return null;
  const today = day?.day ?? policyToday(policy);
  // Sem corte: tudo que ficou para trás (dia planejado passado ou prazo vencido de qualquer natureza).
  const pending = state.tasks
    .filter(
      (task) =>
        task.scope === scope &&
        !task.archivedAt &&
        ['inbox', 'open', 'in_progress', 'waiting'].includes(task.status) &&
        ((task.plannedDate !== null && task.plannedDate < today) ||
          (task.dueDate !== null && task.dueDate < today)),
    )
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || a.id.localeCompare(b.id))
    .map((task) => ({ taskId: task.id, title: task.title }));
  const tasks = new Map<string, Task>(state.tasks.map((task) => [task.id, task]));
  async function loadPreview() {
    setError('');
    setPreview(null);
    try {
      setPreview(
        await request<ReplanPreview>(`/api/v1/day-plan/preview?scope=${scope}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
          body: JSON.stringify({ day: target, taskIds: selected.slice(0, 50) }),
        }),
      );
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  async function apply() {
    if (!preview) return;
    setError('');
    const result = await save({
      type: 'dayPlan.replan',
      scope,
      day: preview.day,
      fingerprint: preview.fingerprint,
      partial: true, // CEN-07: o que mudou depois da prévia é recusado sozinho; os independentes seguem
      moves: preview.moves.map((move) => ({
        taskId: move.taskId,
        expectedVersion: move.expectedVersion,
        plannedDate: move.after.plannedDate,
        plannedTime: move.after.plannedTime,
      })),
    });
    if (!result) return;
    try {
      const batch = await request<DayPlanBatch>(`/api/v1/day-plan/replans/${result.receipt.entityId}?scope=${scope}`);
      setApplied(batch);
      setSkippedCount(preview.skipped.length + Math.max(0, preview.moves.length - batch.items.length));
      setPreview(null);
      setSelected([]);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  async function undo() {
    if (!applied) return;
    const result = await save({ type: 'dayPlan.undo', scope, id: applied.id, expectedVersion: applied.version });
    if (result) setApplied({ ...applied, status: 'undone' });
  }
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Central"
        title="Replanejar"
        description="Escolha o que ficou para trás e um novo dia. Nada muda antes de você conferir a prévia."
        actions={
          <Button asChild variant="text">
            <Link to="/">Voltar à Central</Link>
          </Button>
        }
      />
      {applied && (
        <Surface tone="muted" label="Replanejamento aplicado">
          <SectionHeader
            title={applied.status === 'undone' ? 'Replanejamento desfeito' : `Replanejado para ${civilLabel(applied.day)}`}
            description={`${applied.items.length} ${applied.items.length === 1 ? 'tarefa' : 'tarefas'}. ${skippedCount ? ` ${skippedCount} recusada(s) sem alteração (puladas ou alteradas depois da prévia).` : ''} Desfazer é recusado se alguma delas mudou depois.`}
            actions={
              applied.status === 'applied' ? (
                <Button variant="secondary" disabled={blocked({ type: 'dayPlan.undo', scope, id: applied.id })} onClick={() => void undo()}>
                  Desfazer
                </Button>
              ) : undefined
            }
          />
        </Surface>
      )}
      <Surface label="Tarefas para replanejar">
        <SectionHeader
          title="O que ficou para trás"
          description="Tarefas com dia planejado passado ou prazo vencido (qualquer natureza)."
          actions={
            pending.length > 1 ? (
              <Button
                variant="text"
                size="compact"
                onClick={() => {
                  setPreview(null);
                  setSelected(selected.length ? [] : pending.slice(0, 50).map((item) => item.taskId));
                }}
              >
                {selected.length ? 'Limpar seleção' : 'Selecionar todas'}
              </Button>
            ) : undefined
          }
        />
        {pending.length ? (
          <div className="replan-list">
            {pending.map((item) => {
              const task = tasks.get(item.taskId);
              return (
                <CheckboxField
                  key={item.taskId}
                  label={`${item.title} — ${when(task?.plannedDate ?? null, task?.plannedTime ?? null)}${task?.dueDate && task.dueDate < today ? ` · prazo ${civilLabel(task.dueDate)} vencido` : ''}`}
                  checked={selected.includes(item.taskId)}
                  onCheckedChange={(checked) => {
                    setPreview(null);
                    setSelected(checked === true ? [...selected, item.taskId] : selected.filter((id) => id !== item.taskId));
                  }}
                />
              );
            })}
          </div>
        ) : (
          <EmptyState title="Nada a replanejar" description="Nenhuma tarefa ficou para trás neste contexto." />
        )}
        <form
          className="record-form"
          onSubmit={(event) => {
            event.preventDefault();
            void loadPreview();
          }}
        >
          <label htmlFor="replan-day">Novo dia</label>
          <DateField
            id="replan-day"
            value={target}
            today={today}
            min={today}
            nextWorkingDay={nextWorkingDay(policy, today)}
            required
            onValueChange={(value) => {
              setPreview(null);
              setTarget(value);
            }}
          />
          <div className="form-actions">
            <Button type="submit" variant="secondary" disabled={!selected.length || !target.trim()}>
              Ver prévia
            </Button>
          </div>
        </form>
        {error && <p role="alert">{error}</p>}
      </Surface>
      {preview && (
        <Surface label="Prévia do replanejamento">
          <SectionHeader
            title={`Prévia para ${civilLabel(preview.day)}`}
            description={`Folga após reserva: ${minutesLabel(preview.capacityBefore.remainingMinutes)} → ${minutesLabel(preview.capacityAfter.remainingMinutes)}.`}
            actions={
              <Button variant="primary" disabled={blocked({ type: 'dayPlan.replan', scope }) || !preview.moves.length} onClick={() => void apply()}>
                {preview.skipped.length ? `Aplicar ${preview.moves.length} válidas` : 'Aplicar'}
              </Button>
            }
          />
          <DataGrid
            caption="Mudanças previstas"
            rows={preview.moves}
            rowKey={(row) => row.taskId}
            columns={[
              { key: 'title', label: 'Tarefa', size: 'flex', render: (row) => row.title },
              { key: 'before', label: 'Antes', mono: true, render: (row) => when(row.before.plannedDate, row.before.plannedTime) },
              { key: 'after', label: 'Depois', mono: true, render: (row) => when(row.after.plannedDate, row.after.plannedTime) },
              { key: 'time', label: 'Horário', render: (row) => (row.after.plannedTime ? 'Mantido' : row.before.plannedTime ? 'Retirado (não cabia)' : 'Sem horário') },
            ]}
          />
          {preview.skipped.length > 0 && (
            <>
              <p className="field-help">
                Serão puladas (as demais são aplicadas normalmente; nada muda nestas):
              </p>
              <ul className="day-list">
                {preview.skipped.map((item) => (
                  <li key={item.taskId}>
                    {item.title ?? 'Tarefa'}
                    <span className="field-help">{skipLabels[item.reason]}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Surface>
      )}
      {history.length > 0 && (
        <Surface label="Histórico de replanejamentos">
          <SectionHeader
            title="Replanejamentos anteriores"
            description="Cada lote guarda antes/depois e pode ser desfeito enquanto nenhuma tarefa tiver mudado depois."
          />
          <ul className="day-list">
            {history.map((batch) => (
              <li key={batch.id}>
                <span className="field-help">
                  {new Date(batch.createdAt).toLocaleDateString('pt-BR')} · {civilLabel(batch.day)} ·{' '}
                  {batch.items.length} {batch.items.length === 1 ? 'tarefa' : 'tarefas'}
                </span>
                {batch.status === 'applied' ? (
                  <span className="focus-badge">Aplicado</span>
                ) : (
                  <span className="field-help">Desfeito</span>
                )}
              </li>
            ))}
          </ul>
        </Surface>
      )}
    </>
  );
}
