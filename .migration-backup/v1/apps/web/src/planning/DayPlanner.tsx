// CEN-06 / CAL-06 — planejamento diário guiado: pendências, compromissos, capacidade, proposta, aceite
// (total ou parcial) e Desfazer protegido. Não é obrigatório: nada muda antes de confirmar.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { DayPlanBatch, PlanProposal, ProposalReason } from '@imperador/contracts';
import { addCivilDays, policyToday } from '@imperador/domain';
import { Button, CheckboxField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, EngineGrid, SectionHeader, StatBlock, Surface } from '@imperador/interface-engine/primitives';
import { messageOf, request } from '../api';
import { PageTitle } from '../ui';
import { useApp } from '../state';
import { civilLabel, minutesLabel, useCalendar, useOverview, usePolicy } from './shared';

const reasonLabels: Record<ProposalReason, string> = {
  NO_ESTIMATE: 'Sem estimativa: informe a duração para o planejador poder encaixar.',
  NO_WINDOW: 'Não há janela livre suficiente no período.',
  BEYOND_DEADLINE: 'Só caberia depois do prazo.',
  REST_DAY: 'O dia é de descanso.',
  BLOCKED: 'Bloqueada por dependência ou aguardando.',
  PARTIAL: 'Só uma parte cabe no período.',
};

export function DayPlanner() {
  const { state, scope, session, save, blocked } = useApp();
  const { data: day } = useOverview(scope);
  const policy = usePolicy().data?.policy ?? null;
  const [horizon, setHorizon] = useState<1 | 7>(1);
  const [proposal, setProposal] = useState<PlanProposal | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [applied, setApplied] = useState<{ batch: DayPlanBatch; refused: string[] } | null>(null);
  const [error, setError] = useState('');
  const today = day?.day ?? policyToday(policy);
  const { data: calendar } = useCalendar(scope, today, today);
  if (!state || !session) return null;
  const mine = state.tasks.filter((task) => task.scope === scope && !task.archivedAt);
  const open = mine.filter((task) => ['inbox', 'open', 'in_progress', 'waiting'].includes(task.status));
  const behind = open.filter((task) => (task.plannedDate !== null && task.plannedDate < today) || (task.dueDate !== null && task.dueDate < today));
  const todays = calendar?.items.filter((item) => item.date === today && (item.kind === 'event' || item.kind === 'study_block' || item.kind === 'routine')) ?? [];
  const planToday = mine.filter((task) => task.plannedDate === today);
  const finished = planToday.filter((task) => task.status === 'completed');
  const remaining = planToday.filter((task) => task.status !== 'completed' && task.status !== 'cancelled');
  const titles = new Map(mine.map((task) => [task.id, task.title]));
  async function propose() {
    setError('');
    setApplied(null);
    try {
      const to = addCivilDays(today, horizon === 1 ? 0 : 6);
      const next = await request<PlanProposal>(`/api/v1/day-plan/proposal?scope=${scope}&from=${today}&to=${to}`);
      setProposal(next);
      setChosen(next.items.map((item) => item.taskId));
    } catch (cause) {
      setProposal(null);
      setError(messageOf(cause));
    }
  }
  async function accept() {
    if (!proposal) return;
    const picked = proposal.items.filter((item) => chosen.includes(item.taskId));
    setError('');
    const result = await save({
      type: 'dayPlan.schedule',
      scope,
      from: proposal.from,
      to: proposal.to,
      taskIds: null,
      fingerprint: proposal.fingerprint,
      partial: true,
      moves: picked.map((item) => ({ taskId: item.taskId, expectedVersion: item.expectedVersion, plannedDate: item.date, plannedTime: item.time })),
    });
    if (!result) return;
    try {
      const batch = await request<DayPlanBatch>(`/api/v1/day-plan/replans/${result.receipt.entityId}?scope=${scope}`);
      setApplied({ batch, refused: picked.filter((item) => !batch.items.some((done) => done.taskId === item.taskId)).map((item) => item.taskId) });
      setProposal(null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  async function undo() {
    if (!applied) return;
    const result = await save({ type: 'dayPlan.undo', scope, id: applied.batch.id, expectedVersion: applied.batch.version });
    if (result) setApplied({ ...applied, batch: { ...applied.batch, status: 'undone' } });
  }
  const capacity = day?.capacity;
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Central"
        title="Planejar o dia"
        description="Revise o que há, veja a capacidade e confirme só o que quiser. Nada muda antes da sua confirmação; este ritual é opcional."
        actions={
          <Button asChild variant="text">
            <Link to="/">Voltar à Central</Link>
          </Button>
        }
      />
      <Surface label="1. Pendências e compromissos">
        <SectionHeader title={`Hoje, ${civilLabel(today)}`} description="O que ficou para trás e o que já está marcado." />
        <EngineGrid>
          <StatBlock label="Ficaram para trás" value={String(behind.length)} detail={behind.length ? 'Replaneje com prévia' : 'Nada atrasado'} />
          <StatBlock label="Compromissos hoje" value={String(todays.length)} detail={todays.map((item) => item.title ?? 'Item').slice(0, 3).join(' · ') || 'Nenhum'} />
          <StatBlock label="Pendências abertas" value={String(day?.pendingTotal ?? open.length)} detail="Todas, sem corte" />
        </EngineGrid>
        {behind.length > 0 && (
          <Button asChild variant="secondary">
            <Link to="/replanejar">Replanejar o que ficou para trás</Link>
          </Button>
        )}
      </Surface>
      <Surface label="2. Capacidade">
        {capacity ? (
          <EngineGrid>
            <StatBlock label="Livre daqui para frente" value={minutesLabel(capacity.freeMinutes)} detail="Janela restante menos horários marcados" />
            <StatBlock label="Reservado" value={minutesLabel(capacity.reservedMinutes)} detail="Horários marcados e estimativas sem horário" />
            <StatBlock
              label={capacity.overloadMinutes > 0 ? 'Sobrecarga' : 'Ainda não alocado'}
              value={capacity.overloadMinutes > 0 ? minutesLabel(capacity.overloadMinutes) : `${capacity.estimateCertain ? '' : 'pelo menos '}${minutesLabel(capacity.unallocatedMinutes)}`}
              detail={capacity.estimateCertain ? 'Depois de reservas e pausas' : 'Há itens sem duração: é estimativa, não certeza'}
            />
          </EngineGrid>
        ) : (
          <p className="field-help">Carregando a capacidade…</p>
        )}
      </Surface>
      <Surface label="3. Proposta do planejador">
        <SectionHeader
          title="Distribuir atividades"
          description="Proposta determinística e explicável: respeita descanso, janela, compromissos fixos e prazos. Tarefas sem estimativa não são inventadas."
        />
        <div className="actions" role="group" aria-label="Período da proposta">
          <Button variant={horizon === 1 ? 'primary' : 'secondary'} size="compact" onClick={() => { setHorizon(1); setProposal(null); }}>
            Só hoje
          </Button>
          <Button variant={horizon === 7 ? 'primary' : 'secondary'} size="compact" onClick={() => { setHorizon(7); setProposal(null); }}>
            Próximos 7 dias
          </Button>
          <Button variant="secondary" disabled={blocked({ type: 'dayPlan.schedule', scope })} onClick={() => void propose()}>
            Gerar proposta
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
        {applied && (
          <Surface tone="muted" label="Proposta aceita">
            <SectionHeader
              title={applied.batch.status === 'undone' ? 'Plano desfeito' : `${applied.batch.items.length} ${applied.batch.items.length === 1 ? 'tarefa agendada' : 'tarefas agendadas'}`}
              description={
                applied.refused.length
                  ? `Recusadas porque mudaram depois da proposta: ${applied.refused.map((id) => titles.get(id) ?? 'Tarefa').join(', ')}. Gere uma nova proposta para elas.`
                  : 'Desfazer é recusado se alguma tarefa mudou depois.'
              }
              actions={
                applied.batch.status === 'applied' ? (
                  <Button variant="secondary" disabled={blocked({ type: 'dayPlan.undo', scope, id: applied.batch.id })} onClick={() => void undo()}>
                    Desfazer
                  </Button>
                ) : undefined
              }
            />
          </Surface>
        )}
        {proposal && (
          <>
            {proposal.items.length ? (
              <>
                <DataGrid
                  caption="Itens propostos"
                  rows={proposal.items}
                  rowKey={(row) => `${row.taskId}-${row.date}-${row.time}`}
                  columns={[
                    {
                      key: 'pick',
                      label: 'Aceitar',
                      render: (row) => (
                        <CheckboxField
                          label={`Aceitar ${row.title}`}
                          checked={chosen.includes(row.taskId)}
                          onCheckedChange={(checked) => setChosen(checked === true ? [...chosen, row.taskId] : chosen.filter((id) => id !== row.taskId))}
                        />
                      ),
                    },
                    { key: 'title', label: 'Tarefa', size: 'flex', render: (row) => row.title },
                    { key: 'when', label: 'Quando', mono: true, render: (row) => `${civilLabel(row.date)} às ${row.time} · ${minutesLabel(row.minutes)}` },
                    { key: 'why', label: 'Por quê', size: 'flex', render: (row) => row.why },
                  ]}
                />
                <div className="form-actions">
                  <Button variant="primary" disabled={blocked({ type: 'dayPlan.schedule', scope }) || !chosen.length} onClick={() => void accept()}>
                    {chosen.length === proposal.items.length ? 'Aceitar tudo' : `Aceitar ${chosen.length} selecionada(s)`}
                  </Button>
                </div>
              </>
            ) : (
              <EmptyState title="Nada para propor" description="Nenhuma tarefa elegível coube no período." />
            )}
            {proposal.unplaced.length > 0 && (
              <>
                <p className="field-help">Não couberam (nada foi alterado nelas):</p>
                <ul className="day-list">
                  {proposal.unplaced.map((item) => (
                    <li key={item.taskId}>
                      {item.title}
                      <span className="field-help">{reasonLabels[item.reason]}{item.missingMinutes ? ` Faltam ${minutesLabel(item.missingMinutes)}.` : ''}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </Surface>
      <Surface label="4. Encerrar o dia">
        <SectionHeader title="Realizado e restante" description="Prazos reais são preservados: reagendar muda só o dia planejado." />
        <EngineGrid>
          <StatBlock label="Realizadas hoje" value={String(finished.length)} detail={finished.map((task) => task.title).slice(0, 3).join(' · ') || 'Nenhuma ainda'} />
          <StatBlock label="Restantes de hoje" value={String(remaining.length)} detail={remaining.map((task) => task.title).slice(0, 3).join(' · ') || 'Nada restante'} />
        </EngineGrid>
        {remaining.length > 0 && (
          <Button asChild variant="secondary">
            <Link to="/replanejar">Reagendar seletivamente</Link>
          </Button>
        )}
      </Surface>
    </>
  );
}
