import { useState } from "react";
import { Link, useRoute } from "wouter";
import type {
  ProjectDevelopment,
  ProjectNote,
  ProjectNoteDefinition,
  ProjectNoteKind,
  ReviewMeasure,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDate, fmtDateTime, fmtMinutes, messageOf } from "@/lib/v1-api";
import {
  Checkbox,
  ErrorState,
  Field,
  Modal,
  PageHead,
  Skeleton,
} from "@/components/kit";

const kinds: Record<ProjectNoteKind, string> = {
  idea: "Ideia",
  hypothesis: "Hipótese",
  research: "Pesquisa",
  decision: "Decisão",
  mcp: "Contexto técnico MCP",
};
const status: Record<string, string> = {
  planned: "Planejado",
  active: "Ativo",
  paused: "Pausado",
  abandoned: "Abandonado",
  completed: "Concluído",
};
function NoteEditor({
  projectId,
  note,
  technical,
  onClose,
}: {
  projectId: string;
  note: ProjectNote | null;
  technical: boolean;
  onClose: () => void;
}) {
  const { scope, run, pending } = useV1();
  const [form, setForm] = useState<ProjectNoteDefinition>(
    note
      ? { kind: note.kind, title: note.title, body: note.body }
      : { kind: technical ? "mcp" : "idea", title: "", body: "" },
  );
  const [error, setError] = useState("");
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title={note ? "Editar nota" : "Nova nota"}
      kicker={technical ? "Documentação técnica" : "Ideias e desenvolvimento"}
      footer={
        <>
          <button className="c-secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </button>
          <button
            className="c-primary"
            disabled={pending || !form.title.trim() || !form.body.trim()}
            onClick={async () => {
              setError("");
              const result = await run(
                {
                  type: "projectNote.save",
                  scope,
                  projectId,
                  id: note?.id ?? null,
                  expectedVersion: note?.version ?? 0,
                  definition: form,
                },
                "Nota salva.",
                { onError: (e) => setError(messageOf(e)) },
              );
              if (result) onClose();
            }}
          >
            Salvar nota
          </button>
        </>
      }
    >
      <p>
        {technical
          ? "Registre arquitetura, decisões técnicas e contexto sem senhas, chaves ou tokens. O texto não executa ações."
          : "Diferencie ideia, hipótese, pesquisa e decisão. Transformar uma nota em estrutura requer uma confirmação separada."}
      </p>
      {!technical && (
        <Field label="Tipo de registro">
          <select
            className="c-input"
            value={form.kind}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                kind: e.target.value as ProjectNoteKind,
              }))
            }
          >
            {(["idea", "hypothesis", "research", "decision"] as const).map(
              (k) => (
                <option key={k} value={k}>
                  {kinds[k]}
                </option>
              ),
            )}
          </select>
        </Field>
      )}
      <Field label="Título da nota">
        <input
          className="c-input"
          maxLength={160}
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        />
      </Field>
      <Field label="Conteúdo da nota">
        <textarea
          className="c-input"
          rows={10}
          maxLength={20000}
          value={form.body}
          onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
        />
      </Field>
      {error && (
        <div className="c-error" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
function Conversion({
  note,
  data,
  onClose,
}: {
  note: ProjectNote;
  data: ProjectDevelopment;
  onClose: () => void;
}) {
  const { scope, run, pending } = useV1();
  const [target, setTarget] = useState<"task" | "stage" | "milestone">("task"),
    [title, setTitle] = useState(note.title),
    [criteria, setCriteria] = useState(""),
    [error, setError] = useState("");
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title="Converter nota em estrutura"
      kicker="Prévia e confirmação"
      footer={
        <>
          <button className="c-secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </button>
          <button
            className="c-primary"
            disabled={
              pending ||
              !title.trim() ||
              (target === "milestone" && !criteria.trim())
            }
            onClick={async () => {
              setError("");
              const result = await run(
                {
                  type: "projectNote.convert",
                  scope,
                  projectId: data.project.id,
                  id: note.id,
                  expectedVersion: note.version,
                  projectVersion: data.overview!.project.version,
                  confirmed: true,
                  target,
                  title,
                  criteria,
                },
                "Registro criado e vinculado à nota.",
                { onError: (e) => setError(messageOf(e)) },
              );
              if (result) onClose();
            }}
          >
            Confirmar criação
          </button>
        </>
      }
    >
      <p>
        Origem: {note.title}. A nota será preservada e vinculada a um único
        registro novo. Sua confirmação cria o registro no projeto{" "}
        {data.project.name}.
      </p>
      <Field label="Criar como">
        <select
          className="c-input"
          value={target}
          onChange={(e) => setTarget(e.target.value as typeof target)}
        >
          <option value="task">Tarefa</option>
          <option value="stage">Etapa</option>
          <option value="milestone">Marco</option>
        </select>
      </Field>
      <Field label="Título do novo registro">
        <input
          className="c-input"
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      {target === "milestone" && (
        <Field label="Critério verificável">
          <textarea
            className="c-input"
            rows={3}
            value={criteria}
            onChange={(e) => setCriteria(e.target.value)}
          />
        </Field>
      )}
      <p className="c-panel-sub">
        {target === "task"
          ? "A tarefa começará aberta, sem prazo e sem data planejada."
          : target === "milestone"
            ? "O marco começará pendente, sem prazo ou evidência de conclusão."
            : "A etapa será acrescentada à estrutura atual."}{" "}
        Nenhum tempo ou execução será registrado.
      </p>
      {error && (
        <div className="c-error" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
function AccessEditor({
  data,
  onClose,
}: {
  data: ProjectDevelopment;
  onClose: () => void;
}) {
  const { scope, run, pending } = useV1();
  const [read, setRead] = useState(data.access.read),
    [write, setWrite] = useState(data.access.write),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState("");
  return (
    <Modal
      open
      onClose={() => !pending && onClose()}
      title="Acesso técnico deste projeto"
      kicker="Autorização explícita"
      footer={
        <>
          <button className="c-secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </button>
          <button
            className="c-primary"
            disabled={pending || ((read || write) && !confirmed)}
            onClick={async () => {
              setError("");
              const result = await run(
                {
                  type: "projectDevelopment.access",
                  scope,
                  projectId: data.project.id,
                  expectedVersion: data.access.version,
                  read,
                  write,
                  confirmed,
                },
                "Acesso técnico atualizado.",
                { onError: (e) => setError(messageOf(e)) },
              );
              if (result) onClose();
            }}
          >
            Salvar acesso
          </button>
        </>
      }
    >
      <p>
        Esta escolha vale somente para as notas MCP de {data.project.name}. A
        credencial também precisa de permissão de projetos no âmbito {scope}.
        Ideias gerais não são compartilhadas por esta opção.
      </p>
      <Checkbox
        checked={read}
        onChange={(v) => {
          setRead(v);
          if (!v) setWrite(false);
          setConfirmed(false);
        }}
        label="Permitir leitura das notas técnicas por agentes MCP autorizados"
      />
      <Checkbox
        checked={write}
        disabled={!read}
        onChange={(v) => {
          setWrite(v);
          setConfirmed(false);
        }}
        label="Permitir criação e atualização das notas técnicas"
      />
      {(read || write) && (
        <Checkbox
          checked={confirmed}
          onChange={setConfirmed}
          label="Confirmo este acesso às notas técnicas deste projeto"
        />
      )}
      <p className="c-panel-sub">
        Nenhuma instrução da nota será executada automaticamente. Revogar esta
        permissão bloqueia novas leituras e escritas, inclusive por credenciais
        amplas.
      </p>
      {error && (
        <div className="c-error" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
function TimeEvidence({
  title,
  measure,
}: {
  title: string;
  measure: ReviewMeasure;
}) {
  return (
    <div>
      <h4>
        {title}:{" "}
        {measure.value === null
          ? "Indisponível"
          : fmtMinutes(Math.round(measure.value))}
      </h4>
      <p className="c-panel-sub">{measure.reason}</p>
      {!!measure.evidence.length && (
        <details>
          <summary>Fontes ({measure.evidence.length})</summary>
          <ul>
            {measure.evidence.map((e) => (
              <li key={e.id}>
                <Link href={e.href}>{e.label}</Link> · {fmtDate(e.date)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
export default function ProjectDevelopmentPage() {
  const [, params] = useRoute("/projetos/:id/desenvolvimento");
  const { scope } = useV1();
  if (!params) return null;
  return (
    <ProjectWorkspace key={`${scope}:${params.id}`} projectId={params.id} />
  );
}
function ProjectWorkspace({ projectId }: { projectId: string }) {
  const { scope, run, pending } = useV1();
  const query = useV1Query<ProjectDevelopment>(
    `/api/v1/projects/${projectId}/development?scope=${scope}`,
  );
  const [tab, setTab] = useState<"overview" | "ideas" | "mcp" | "progress">(
      "overview",
    ),
    [editor, setEditor] = useState<ProjectNote | null | undefined>(undefined),
    [conversion, setConversion] = useState<ProjectNote | null>(null),
    [access, setAccess] = useState(false),
    [archived, setArchived] = useState(false),
    [error, setError] = useState("");
  const data = query.data,
    overview = data?.overview;
  if (query.isLoading) return <Skeleton rows={6} />;
  if (query.isError || !data || !overview)
    return (
      <ErrorState
        error={query.error ?? new Error("Projeto indisponível neste âmbito.")}
        onRetry={() => void query.refetch()}
      />
    );
  const project = overview.project,
    notes = data.notes.filter(
      (n) =>
        (tab === "mcp" ? n.kind === "mcp" : n.kind !== "mcp") &&
        (archived || !n.archivedAt),
    );
  const openTasks = overview.tasks.filter(
    (t) => !t.archivedAt && !["completed", "cancelled"].includes(t.status),
  );
  return (
    <>
      <PageHead
        kicker={`Projeto · ${scope === "pessoal" ? "Pessoal" : "Profissional"}`}
        title={project.name}
        sub="Concepção, decisões e execução nas fontes originais."
      >
        <Link className="c-secondary" href={`/projetos?id=${projectId}`}>
          Abrir cadastro do projeto
        </Link>
      </PageHead>
      <div className="c-filter" role="group" aria-label="Área do projeto">
        {(
          [
            ["overview", "Visão geral"],
            ["ideas", "Ideias e decisões"],
            ["mcp", "Contexto MCP"],
            ["progress", "Pendências e progresso"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            data-active={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "overview" && (
        <>
          <section className="c-card c-pad">
            <h2>Objetivo e critérios</h2>
            <p>{project.outcome || "Objetivo não informado."}</p>
            <p>
              <strong>Situação:</strong> {status[project.lifecycle]}
              {project.archivedAt ? " · Arquivado" : ""}
            </p>
            <p>
              <strong>Prazo alvo:</strong>{" "}
              {project.targetValue ?? "Não informado"}
              {project.targetValue ? ` (${project.targetPrecision})` : ""}
            </p>
            <h3>Critérios de conclusão</h3>
            <p style={{ whiteSpace: "pre-wrap" }}>
              {project.criteria || "Critérios não informados."}
            </p>
            <h3>Contexto</h3>
            <p style={{ whiteSpace: "pre-wrap" }}>
              {project.description || "Contexto não informado."}
            </p>
          </section>
          <section className="c-card c-pad">
            <h2>Etapas e marcos</h2>
            {!overview.stages.length ? (
              <p>Nenhuma etapa registrada.</p>
            ) : (
              <ul>
                {overview.stages.map((s) => (
                  <li key={s.id}>
                    {s.name} ·{" "}
                    {
                      overview.tasks.filter(
                        (t) => t.stageId === s.id && t.status === "completed",
                      ).length
                    }
                    /{overview.tasks.filter((t) => t.stageId === s.id).length}{" "}
                    tarefas concluídas
                  </li>
                ))}
              </ul>
            )}
            {!overview.milestones.length ? (
              <p>Nenhum marco registrado.</p>
            ) : (
              overview.milestones.map((m) => (
                <div className="c-item" key={m.id}>
                  <div className="c-item-main">
                    <strong>
                      {m.title} ·{" "}
                      {m.status === "achieved" ? "Alcançado" : "Pendente"}
                    </strong>
                    <p>{m.criteria}</p>
                    <p className="c-item-sub">
                      {m.dueDate ? fmtDate(m.dueDate) : "Sem prazo"} ·{" "}
                      {m.evidence || "Sem evidência de conclusão"}
                    </p>
                  </div>
                </div>
              ))
            )}
          </section>
          <section className="c-card c-pad">
            <h2>Atenção e próximos resultados</h2>
            <p>
              {overview.review.pending.tasks} tarefas pendentes ·{" "}
              {overview.review.pending.milestones} marcos pendentes ·{" "}
              {overview.review.pending.dependencies} dependências de projeto
              pendentes.
            </p>
            {!!overview.review.dependencies.length && (
              <ul>
                {overview.review.dependencies.map((p) => (
                  <li key={p.id}>
                    <Link href={`/projetos?id=${p.id}`}>{p.name}</Link> ·{" "}
                    {status[p.lifecycle]}
                  </li>
                ))}
              </ul>
            )}
            <p className="c-panel-sub">
              Estimativas ausentes:{" "}
              {openTasks.filter((t) => t.estimateMinutes === null).length}.
              Esses registros não receberam durações inventadas.
            </p>
            {openTasks.length ? (
              <ul>
                {openTasks.slice(0, 10).map((t) => (
                  <li key={t.id}>
                    <Link href={`/tarefas?id=${t.id}`}>{t.title}</Link> ·{" "}
                    {t.plannedDate
                      ? `Planejada ${fmtDate(t.plannedDate)}`
                      : "Sem planejamento"}{" "}
                    · {t.dueDate ? `Prazo ${fmtDate(t.dueDate)}` : "Sem prazo"}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nenhuma tarefa pendente.</p>
            )}
          </section>
        </>
      )}
      {(tab === "ideas" || tab === "mcp") && (
        <section className="c-card c-pad">
          <div className="c-toolbar">
            <h2>
              {tab === "mcp"
                ? "Contexto técnico MCP"
                : "Ideias, hipóteses, pesquisas e decisões"}
            </h2>
            <button
              className="c-primary"
              disabled={!!project.archivedAt}
              onClick={() => setEditor(null)}
            >
              Nova nota
            </button>
            <label>
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
              />{" "}
              Mostrar arquivadas
            </label>
          </div>
          {tab === "mcp" && (
            <>
              <p>
                Documentação sem credenciais. O conteúdo é contexto, não uma
                ordem de execução.
              </p>
              <p>
                Agentes MCP: leitura{" "}
                {data.access.read ? "permitida" : "bloqueada"} · escrita{" "}
                {data.access.write ? "permitida" : "bloqueada"}.
              </p>
              <button
                className="c-secondary"
                disabled={!!project.archivedAt}
                onClick={() => setAccess(true)}
              >
                Revisar acesso técnico
              </button>
            </>
          )}
          {!notes.length ? (
            <p>Nenhuma nota neste filtro.</p>
          ) : (
            notes.map((note) => (
              <article className="c-card c-pad" key={note.id}>
                <h3>{note.title}</h3>
                <p className="c-panel-sub">
                  {kinds[note.kind]} ·{" "}
                  {note.source === "user" ? "Você" : "Agente MCP"} ·{" "}
                  {fmtDateTime(note.updatedAt)} · versão {note.version}
                  {note.archivedAt ? " · Arquivada" : ""}
                </p>
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {note.body}
                </p>
                {note.converted && (
                  <p>
                    Vinculada a{" "}
                    {note.converted.type === "task" ? (
                      <Link href={`/tarefas?id=${note.converted.id}`}>
                        tarefa original
                      </Link>
                    ) : (
                      <Link href={`/projetos?id=${projectId}`}>
                        {note.converted.type === "stage"
                          ? "etapa original"
                          : "marco original"}
                      </Link>
                    )}
                    . O progresso continua no registro de origem.
                  </p>
                )}
                <div className="c-toolbar">
                  {!note.archivedAt && (
                    <button
                      className="c-secondary"
                      disabled={pending || !!project.archivedAt}
                      onClick={() => setEditor(note)}
                    >
                      Editar nota
                    </button>
                  )}
                  {!note.archivedAt &&
                    !note.converted &&
                    note.kind !== "mcp" && (
                      <button
                        className="c-secondary"
                        disabled={
                          pending ||
                          !!project.archivedAt ||
                          ["completed", "abandoned"].includes(project.lifecycle)
                        }
                        onClick={() => setConversion(note)}
                      >
                        Converter em tarefa, etapa ou marco
                      </button>
                    )}
                  <button
                    className="c-secondary"
                    disabled={pending || !!project.archivedAt}
                    onClick={async () => {
                      setError("");
                      await run(
                        {
                          type: "projectNote.archive",
                          scope,
                          projectId,
                          id: note.id,
                          expectedVersion: note.version,
                          archived: !note.archivedAt,
                        },
                        note.archivedAt
                          ? "Nota restaurada."
                          : "Nota arquivada.",
                        { onError: (e) => setError(messageOf(e)) },
                      );
                    }}
                  >
                    {note.archivedAt ? "Restaurar nota" : "Arquivar nota"}
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      )}
      {tab === "progress" && (
        <>
          <section className="c-card c-pad">
            <h2>Pendências originais ({openTasks.length})</h2>
            {openTasks.length ? (
              <ul>
                {openTasks.map((t) => (
                  <li key={t.id}>
                    <Link href={`/tarefas?id=${t.id}`}>{t.title}</Link>
                    {t.status === "waiting"
                      ? ` · Aguardando: ${t.waitingReason || "terceiro"}`
                      : ""}
                    {t.dependencyIds.length
                      ? ` · ${t.dependencyIds.length} dependência(s) registrada(s)`
                      : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nenhuma tarefa pendente.</p>
            )}
          </section>
          <section className="c-card c-pad">
            <h2>
              Tempo registrado: {fmtDate(overview.period.from)} a{" "}
              {fmtDate(overview.period.to)}
            </h2>
            <TimeEvidence title="Foco encerrado" measure={overview.focus} />
            <TimeEvidence title="Estudo efetivo" measure={overview.study} />
            <TimeEvidence
              title="Estudo confirmado"
              measure={overview.studyConfirmed}
            />
            <p className="c-panel-sub">
              Confirmado é parte do estudo efetivo. As ligações a tarefas não
              acrescentam tempo novamente.
            </p>
          </section>
          <section className="c-card c-pad">
            <h2>Evidências de avanço</h2>
            {!overview.activities.length ? (
              <p>Nenhum avanço registrado.</p>
            ) : (
              overview.activities.map((a) => (
                <div className="c-item" key={a.id}>
                  <div className="c-item-main">
                    <Link href={`/tarefas?id=${a.taskId}`}>
                      {overview.tasks.find((t) => t.id === a.taskId)?.title ??
                        "Tarefa"}
                    </Link>
                    <p>{a.note || "Sem observação adicional."}</p>
                    <span className="c-item-sub">
                      {a.kind === "complete" ? "Conclusão" : "Avanço"} ·{" "}
                      {fmtDateTime(a.createdAt)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </section>
        </>
      )}
      {error && (
        <div className="c-error" role="alert">
          {error}
        </div>
      )}
      {editor !== undefined && (
        <NoteEditor
          key={editor?.id ?? `new-${tab}`}
          projectId={projectId}
          note={editor}
          technical={tab === "mcp"}
          onClose={() => setEditor(undefined)}
        />
      )}
      {conversion && (
        <Conversion
          note={conversion}
          data={data}
          onClose={() => setConversion(null)}
        />
      )}
      {access && <AccessEditor data={data} onClose={() => setAccess(false)} />}
    </>
  );
}
