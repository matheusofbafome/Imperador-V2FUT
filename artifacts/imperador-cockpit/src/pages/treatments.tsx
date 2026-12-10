import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { ArrowRight, Check, CheckCircle2, ClipboardList, Clock3, FolderKanban, Gauge, ListTodo, Save, SkipForward, Timer } from "lucide-react";
import type {
  TaskTreatment,
  TreatmentNotes,
  TreatmentQueue,
  TreatmentQueueItem,
  TreatmentStatus,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import {
  Checkbox,
  Empty,
  ErrorState,
  Field,
  PageHead,
  Skeleton,
  Stat,
  statusLabel,
} from "@/components/kit";
import { fmtDate, fmtDateTime } from "@/lib/v1-api";

const blank: TreatmentNotes = {
  observation: "",
  blockers: "",
  decision: "",
  evidence: "",
  nextStep: "",
  result: "",
};
const notesOf = (t: TaskTreatment | null): TreatmentNotes =>
  t
    ? (Object.fromEntries(
        Object.keys(blank).map((k) => [k, t[k as keyof TreatmentNotes]]),
      ) as unknown as TreatmentNotes)
    : blank;
const labels: Record<keyof TreatmentNotes, string> = {
  observation: "Observações",
  blockers: "Bloqueios observados",
  decision: "Decisão de acompanhamento",
  evidence: "Evidências",
  nextStep: "Próximo passo",
  result: "Resultado da revisão",
};
export default function Treatments() {
  const { scope, state, run, pending } = useV1();
  const search = useSearch();
  const q = useV1Query<TreatmentQueue>(`/api/v1/treatments?scope=${scope}`);
  const [selected, setSelected] = useState<string | null>(null);
  const [notes, setNotes] = useState<TreatmentNotes>(blank);
  const [base, setBase] = useState<{
    version: number;
    taskVersion: number;
    date: string;
  } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<"remaining" | "all" | "treated">(
    "remaining",
  );
  const history = useV1Query<TaskTreatment[]>(
    selected
      ? `/api/v1/treatments/history?scope=${scope}&taskId=${selected}`
      : null,
  );
  const item = q.data?.items.find((i) => i.task.id === selected);
  const select = (i: TreatmentQueueItem) => {
    setSelected(i.task.id);
    setNotes(
      i.treatment
        ? (Object.fromEntries(
            Object.keys(blank).map((k) => [
              k,
              i.treatment![k as keyof TreatmentNotes],
            ]),
          ) as unknown as TreatmentNotes)
        : blank,
    );
    setBase({
      version: i.treatment?.version ?? 0,
      taskVersion: i.task.version,
      date: q.data!.date,
    });
    setConfirmed(false);
    setError("");
  };
  useEffect(() => {
    setSelected(null);
    setBase(null);
    setPage(0);
  }, [scope]);
  useEffect(() => {
    if (!q.data || selected) return;
    const id = new URLSearchParams(search).get("id") ?? q.data.resumeTaskId;
    const initial = q.data.items.find((i) => i.task.id === id);
    if (initial) select(initial);
  }, [q.data, search, selected]);
  const stale = Boolean(
    item &&
    base &&
    (item.task.version !== base.taskVersion ||
      (item.treatment?.version ?? 0) !== base.version ||
      q.data?.date !== base.date),
  );
  const save = async (status: TreatmentStatus) => {
    if (!item || !base) return;
    setError("");
    const result = await run(
      {
        type: "treatment.save",
        scope,
        taskId: item.task.id,
        date: base.date,
        expectedVersion: base.version,
        taskVersion: base.taskVersion,
        status,
        notes,
        confirmed: status === "treated" && confirmed,
      },
      status === "treated"
        ? "Tratamento concluído; o estado da tarefa foi preservado."
        : status === "skipped"
          ? "Pulo registrado. A tarefa continua pendente de revisão."
          : "Rascunho salvo para retomar.",
      {
        onError: (e) => {
          setError(
            e instanceof Error
              ? e.message
              : "Falha ao salvar. Rascunho preservado.",
          );
          void q.refetch();
        },
      },
    );
    if (result) {
      const fresh = (await q.refetch()).data;
      const saved = fresh?.items.find((i) => i.task.id === item.task.id);
      if (saved)
        setBase({
          version: saved.treatment?.version ?? 0,
          taskVersion: saved.task.version,
          date: fresh!.date,
        });
      setConfirmed(false);
      if (status !== "draft") {
        const next = fresh?.items.find(
          (i) =>
            i.task.id !== item.task.id &&
            (!i.treatment ||
              i.treatment.status === "draft" ||
              i.changedSinceReview),
        );
        if (next) {
          setSelected(next.task.id);
          setNotes(notesOf(next.treatment));
          setBase({
            version: next.treatment?.version ?? 0,
            taskVersion: next.task.version,
            date: fresh!.date,
          });
        }
      }
    }
  };
  const list = (q.data?.items ?? []).filter(
    (i) =>
      filter === "all" ||
      (filter === "treated"
        ? i.treatment?.status === "treated" && !i.changedSinceReview
        : i.treatment?.status !== "treated" || i.changedSinceReview),
  );
  const task = item?.task;
  const checklist = state?.checklist.filter((c) => c.taskId === selected) ?? [];
  const activities =
    state?.activities.filter((a) => a.taskId === selected) ?? [];
  const projectName = (i: TreatmentQueueItem) =>
    state?.projects.find((p) => p.id === i.task.projectId)?.name ??
    (i.task.studySubjectId ? "Estudos" : "Tarefa avulsa");
  const reviewLabel = (i: TreatmentQueueItem) =>
    i.changedSinceReview ? "Mudou após a revisão" :
    i.treatment?.status === "treated" ? "Tratada" :
    i.treatment?.status === "skipped" ? "Pulada" :
    i.treatment?.status === "draft" ? "Rascunho" : "Pendente";
  return (
    <>
      <PageHead
        kicker="Ambiente · Tarefas"
        title="Tratamento diário"
        sub="Revise cada tarefa, registre decisões e retome de onde parou."
      >
        <Link className="c-secondary" href="/tarefas"><ListTodo size={14} /> Todas as tarefas</Link>
      </PageHead>
      {q.isLoading ? <Skeleton rows={5} /> : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <section className="c-overview" aria-label="Cobertura do tratamento">
            <Stat tone="sky" icon={<ListTodo size={13} />} label="Tarefas ativas" value={q.data!.total} detail="Inclui futuras e sem prazo" testid="stat-treatment-total" />
            <Stat tone="mint" icon={<CheckCircle2 size={13} />} label="Tratadas hoje" value={q.data!.treated} detail={fmtDate(q.data!.date)} testid="stat-treatment-done" />
            <Stat tone="gold" icon={<Clock3 size={13} />} label="Ainda por revisar" value={q.data!.remaining} detail={`${q.data!.skipped} puladas por enquanto`} testid="stat-treatment-remaining" />
            <Stat tone="violet" icon={<Gauge size={13} />} label="Cobertura do dia" value={`${q.data!.coverage}%`} detail="Mudanças pedem nova revisão" testid="stat-treatment-coverage" />
          </section>
          <div className="c-treatment-layout">
            <section className="c-card c-pad c-treatment-queue" aria-label="Fila de tratamento">
              <div className="c-panel-title">
                <div className="c-panel-heading"><ClipboardList size={14} /><h2>Fila de revisão</h2></div>
                <span className="c-panel-sub">{list.length} tarefas</span>
              </div>
              <div className="c-filter" role="group" aria-label="Filtrar fila">
                {([['remaining', 'Pendentes'], ['all', 'Todas'], ['treated', 'Tratadas']] as const).map(([value, label]) => (
                  <button type="button" key={value} data-active={filter === value} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(0); }}>{label}</button>
                ))}
              </div>
              <div className="c-list c-treatment-queue-items">
                {!list.length ? (
                  <Empty icon={<CheckCircle2 size={18} />} title="Nenhuma tarefa nesta seleção">A cobertura considera as tarefas ativas deste âmbito.</Empty>
                ) : list.slice(page * 20, page * 20 + 20).map((i) => (
                  <button type="button" className="c-item c-treatment-item" aria-pressed={selected === i.task.id} key={i.task.id} onClick={() => select(i)}>
                    <span className="c-tone-dot" data-tone={i.treatment?.status === 'treated' && !i.changedSinceReview ? 'mint' : 'gold'} />
                    <span className="c-item-main">
                      <span className="c-item-title">{i.task.title}</span>
                      <span className="c-item-sub">{projectName(i)} · {statusLabel[i.task.status]}</span>
                      <span className="c-item-sub">{i.reasons.join(' · ') || 'Revisão de rotina'}</span>
                      <span className="c-tag" data-tone={i.treatment?.status === 'treated' && !i.changedSinceReview ? 'mint' : 'gold'}>{reviewLabel(i)}</span>
                    </span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                ))}
              </div>
              {list.length > 20 && (
                <div className="c-treatment-pagination">
                  <button className="c-secondary c-sm" disabled={!page} onClick={() => setPage(page - 1)}>Anterior</button>
                  <span className="c-panel-sub">{page + 1} / {Math.ceil(list.length / 20)}</span>
                  <button className="c-secondary c-sm" disabled={(page + 1) * 20 >= list.length} onClick={() => setPage(page + 1)}>Próxima</button>
                </div>
              )}
            </section>
            {task && item ? (
              <section className="c-treatment-record" aria-label="Prontuário da tarefa">
                <article className="c-card c-next">
                  <div className="c-next-top"><span className="c-live-dot" /><span>EM REVISÃO</span><span className="c-right">{reviewLabel(item)}</span></div>
                  <h2>{task.title}</h2>
                  <div className="c-next-meta"><span>{projectName(item)}</span><span className="c-meta-dot">•</span><span className="c-tag" data-tone="sky">{statusLabel[task.status]}</span>{task.studySubjectId && <span className="c-tag" data-tone="violet">Estudos</span>}</div>
                  <div className="c-treatment-dates">
                    <span>Prazo <strong>{task.dueDate ? fmtDate(task.dueDate) : 'não definido'}</strong></span>
                    <span>Planejamento <strong>{task.plannedDate ? fmtDate(task.plannedDate) : 'não definido'}</strong></span>
                  </div>
                  <div className="c-next-bottom">
                    <Link className="c-secondary" href={`/tarefas?id=${task.id}`}><ListTodo size={13} /> Abrir tarefa</Link>
                    <Link className="c-secondary" href={`/foco?${task.studySubjectId ? 'modo=estudo&' : ''}tarefa=${task.id}`}><Timer size={13} /> Iniciar foco</Link>
                    {task.projectId && <Link className="c-secondary" href={`/projetos?id=${task.projectId}`}><FolderKanban size={13} /> Abrir projeto</Link>}
                  </div>
                </article>
                <div className="c-card c-pad c-treatment-form">
                  <div className="c-panel-title">
                    <div className="c-panel-heading"><ClipboardList size={14} /><h3>Registro de acompanhamento</h3></div>
                    <span className="c-panel-sub">{fmtDate(q.data!.date)}</span>
                  </div>
                  <p className="c-treatment-help">Tratar registra a revisão. Prazo, tempo de foco e conclusão continuam na tarefa original.</p>
                  {task.waitingReason && <p className="c-treatment-help">Aguardando: {task.waitingReason}</p>}
                  {stale && (
                    <div role="alert" className="c-error">
                      <span>A origem mudou; seu rascunho está preservado.</span>
                      <div className="c-action-bar">
                        <button className="c-secondary" onClick={() => { setBase({ version: item.treatment?.version ?? 0, taskVersion: task.version, date: q.data!.date }); setConfirmed(false); setError(''); }}>Conferi a versão atual; manter minhas anotações</button>
                        <button className="c-secondary" onClick={() => select(item)}>Descartar rascunho e recarregar</button>
                      </div>
                    </div>
                  )}
                  {error && <p role="alert" className="c-error">{error}</p>}
                  <div className="c-treatment-fields">
                    {Object.entries(labels).map(([key, label]) => (
                      <Field label={label} key={key}>
                        <textarea className="c-input" rows={3} value={notes[key as keyof TreatmentNotes]} maxLength={4000} onChange={(e) => setNotes({ ...notes, [key]: e.target.value })} />
                      </Field>
                    ))}
                  </div>
                  <div className="c-treatment-save">
                    <Checkbox checked={confirmed} onChange={setConfirmed} label="Revisei a situação atual desta tarefa." />
                    <div className="c-action-bar">
                      <button className="c-secondary" disabled={pending || stale} onClick={() => void save('draft')}><Save size={13} /> Salvar para retomar</button>
                      <button className="c-secondary" disabled={pending || stale} onClick={() => void save('skipped')}><SkipForward size={13} /> Pular por enquanto</button>
                      <button className="c-primary" disabled={pending || stale || !confirmed} onClick={() => void save('treated')}><Check size={14} /> Finalizar tratamento</button>
                    </div>
                  </div>
                </div>
                <div className="c-card c-pad c-treatment-context">
                  <div className="c-panel-title"><div className="c-panel-heading"><h3>Contexto e histórico</h3></div></div>
                  <details>
                    <summary>Dependências e checklist <span className="c-panel-sub">{task.dependencyIds.length + checklist.length}</span></summary>
                    <div className="c-list">
                      {!task.dependencyIds.length && !checklist.length && <p className="c-treatment-help">Nenhuma dependência ou item de checklist.</p>}
                      {task.dependencyIds.map((id) => <p className="c-treatment-help" key={id}>{state?.tasks.find((t) => t.id === id)?.title ?? 'Dependência não disponível'} · {item.blockedBy.includes(id) ? 'pendente' : 'concluída'}</p>)}
                      {checklist.map((c) => <p className="c-treatment-help" key={c.id}>{c.done ? '✓' : '○'} {c.text}{c.required ? ' (obrigatório)' : ''}</p>)}
                    </div>
                  </details>
                  <details>
                    <summary>Histórico e evidências da tarefa <span className="c-panel-sub">{activities.length}</span></summary>
                    <div className="c-list">
                      {!activities.length && <p className="c-treatment-help">Nenhuma evolução registrada nesta tarefa.</p>}
                      {activities.slice(-30).reverse().map((a) => <div className="c-item" key={a.id}><div className="c-item-main"><div className="c-item-sub">{fmtDateTime(a.createdAt)} · {a.kind === 'complete' ? 'Conclusão' : 'Avanço'}</div><p className="c-treatment-help">{a.note}</p></div></div>)}
                    </div>
                  </details>
                  <details>
                    <summary>Tratamentos anteriores</summary>
                    {history.isLoading ? <Skeleton rows={2} /> : history.isError ? <ErrorState error={history.error} onRetry={() => history.refetch()} /> : (
                      <div className="c-list">
                        {!history.data?.length && <p className="c-treatment-help">Nenhum tratamento anterior.</p>}
                        {history.data?.map((h) => <div className="c-item" key={h.id}><div className="c-item-main"><div className="c-item-title">{fmtDate(h.date)} · {h.status === 'treated' ? 'Tratada' : h.status === 'skipped' ? 'Pulada' : 'Rascunho'}</div><p className="c-treatment-help">{h.result || h.observation || 'Sem observações adicionais.'}</p>{(h.decision || h.nextStep) && <p className="c-treatment-help">{h.decision} {h.nextStep}</p>}</div></div>)}
                      </div>
                    )}
                  </details>
                </div>
              </section>
            ) : (
              <Empty icon={<ClipboardList size={18} />} title="Escolha uma tarefa para revisar">O prontuário reúne a situação atual, suas anotações e o histórico de acompanhamento.</Empty>
            )}
          </div>
        </>
      )}
    </>
  );
}
