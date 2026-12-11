import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Database, Download, RotateCcw, Upload } from "lucide-react";
import {
  EXPORT_MODULES,
  type ExportFile,
  type ExportModule,
  type PortabilityPreview,
  type TrashPage,
  type TrashRestorePreview,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDateTime, messageOf, postJson, request } from "@/lib/v1-api";
import { Checkbox, ErrorState, Field } from "@/components/kit";

const labels: Record<ExportModule, string> = {
  projects: "Projetos e acompanhamentos",
  tasks: "Tarefas",
  studies: "Estudos",
  finance: "Finanças",
  calendar: "Calendário e programação",
  focus: "Foco",
  library: "Biblioteca",
  goals: "Metas",
  automations: "Automações",
  settings: "Preferências",
  history: "Histórico complementar",
};
const names: Record<string, string> = {
  projects: "Projetos",
  tasks: "Tarefas",
  task_activity: "Progresso de tarefas",
  task_checklist: "Checklist",
  study_sessions: "Sessões de estudo",
  study_subjects: "Matérias",
  study_curricula: "Currículos",
  study_activities: "Atividades de estudo",
  study_blocks: "Blocos de estudo",
  study_reports: "Resultados de estudo",
  study_reviews: "Revisões",
  command_receipts: "Recibos de operações",
  domain_events: "Eventos",
  mutation_audit: "Histórico de alterações",
  workspace_revisions: "Revisão do espaço",
  knowledge_references: "Referências",
  calendar_events: "Eventos do calendário",
  finance_accounts: "Contas",
  finance_movements: "Movimentos",
  finance_obligations: "Obrigações",
};
const name = (table: string) => names[table] ?? table.replaceAll("_", " ");

export function PortabilityPanel() {
  const { scope, session, toast } = useV1();
  const qc = useQueryClient();
  const [modules, setModules] = useState<ExportModule[]>([]);
  const [exported, setExported] = useState<ExportFile | null>(null);
  const [file, setFile] = useState<ExportFile | null>(null);
  const [filename, setFilename] = useState("");
  const [preview, setPreview] = useState<PortabilityPreview | null>(null);
  const [restore, setRestore] = useState<TrashRestorePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const currentScope = useRef(scope);
  const operation = useRef(crypto.randomUUID());
  const fileGeneration = useRef(0);
  currentScope.current = scope;
  const trash = useV1Query<TrashPage>(
    `/api/v1/portability/trash?scope=${scope}&offset=${offset}&limit=25`,
  );
  useEffect(() => {
    fileGeneration.current++;
    setModules([]);
    setExported(null);
    setFile(null);
    setFilename("");
    setPreview(null);
    setRestore(null);
    setConfirmed(false);
    setError("");
    setOffset(0);
    operation.current = crypto.randomUUID();
  }, [scope]);
  const work = async (fn: (s: typeof scope) => Promise<void>) => {
    const s = scope;
    setBusy(true);
    setError("");
    try {
      await fn(s);
    } catch (e) {
      if (currentScope.current === s) setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const prepareExport = () =>
    work(async (s) => {
      const result = await request<ExportFile>(
        `/api/v1/export?scope=${s}${modules.length ? `&modules=${modules.join(",")}` : ""}`,
      );
      if (currentScope.current === s) setExported(result);
    });
  const download = () => {
    if (!exported) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(exported, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `imperador-${exported.manifest.scope}-${exported.manifest.exportedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const previewImport = () =>
    work(async (s) => {
      const result = await postJson<PortabilityPreview>(
        session.csrfToken,
        `/api/v1/portability/import/preview?scope=${s}`,
        { file },
      );
      if (currentScope.current === s) {
        setPreview(result);
        setConfirmed(false);
        operation.current = crypto.randomUUID();
      }
    });
  const importFile = () =>
    work(async (s) => {
      if (!file || !preview || !confirmed) return;
      await request(`/api/v1/portability/import?scope=${s}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": session.csrfToken,
          "Idempotency-Key": operation.current,
        },
        body: JSON.stringify({ file, previewToken: preview.previewToken }),
      });
      await qc.invalidateQueries({ queryKey: ["v1"] });
      if (currentScope.current === s) {
        setPreview(null);
        setConfirmed(false);
        toast("Importação confirmada e conteúdo verificado.");
      }
    });
  const previewRestore = (table: string, id: string) =>
    work(async (s) => {
      const result = await postJson<TrashRestorePreview>(
        session.csrfToken,
        `/api/v1/portability/restore/preview?scope=${s}`,
        { table, id },
      );
      if (currentScope.current === s) {
        setRestore(result);
        operation.current = crypto.randomUUID();
      }
    });
  const restoreItem = () =>
    work(async (s) => {
      if (!restore) return;
      await request(`/api/v1/portability/restore?scope=${s}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": session.csrfToken,
          "Idempotency-Key": operation.current,
          "If-Match": `"${restore.item.version}"`,
        },
        body: JSON.stringify({
          table: restore.item.table,
          id: restore.item.id,
          previewToken: restore.previewToken,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["v1"] });
      if (currentScope.current === s) {
        setRestore(null);
        toast("Registro restaurado e vínculos verificados.");
      }
    });
  return (
    <section className="c-card c-pad c-section" data-testid="panel-portability">
      <div className="c-panel-title">
        <div className="c-panel-heading">
          <Database size={14} color="var(--sky)" />
          <h3>Seus dados · {scope === "pessoal" ? "Pessoal" : "Profissional"}</h3>
        </div>
        <span className="c-panel-sub">Portabilidade</span>
      </div>
      <p className="c-note">
        Exporte uma cópia ou confira um arquivo antes de importar. IDs, versões
        e histórico são preservados. Credenciais e conteúdo de anexos ficam fora
        do arquivo.
      </p>
      {error && (
        <div role="alert" className="c-error" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      <div className="c-grid2" style={{ alignItems: "start" }}>
        <div style={{ display: "grid", gap: 12 }}>
          <h4 className="c-subhead">Exportar</h4>
          <p className="c-note">
            Sem seleção, exporta todo o âmbito. Registros vinculados aos módulos
            escolhidos são incluídos para preservar as relações.
          </p>
          <fieldset disabled={busy} className="c-check-grid">
            {EXPORT_MODULES.filter(
              (m) => scope === "pessoal" || m !== "studies",
            ).map((m) => (
              <Checkbox
                key={m}
                checked={modules.includes(m)}
                onChange={(v) => {
                  setModules(
                    v ? [...modules, m] : modules.filter((x) => x !== m),
                  );
                  setExported(null);
                }}
                label={labels[m]}
              />
            ))}
          </fieldset>
          <button
            className="c-secondary"
            disabled={busy}
            onClick={() => void prepareExport()}
            data-testid="button-prepare-export"
          >
            <Download size={13} /> Preparar{" "}
            {modules.length ? "seleção" : "exportação integral"}
          </button>
          {exported && (
            <div className="c-sync" style={{ margin: 0 }}>
              <p>
                {exported.manifest.total} registros em{" "}
                {Object.keys(exported.manifest.counts).length} grupos.
              </p>
              {!!Object.keys(exported.manifest.dependencies ?? {}).length && (
                <p>
                  Vínculos incluídos:{" "}
                  {Object.entries(exported.manifest.dependencies ?? {})
                    .map(([table, count]) => `${name(table)} (${count})`)
                    .join(", ")}
                  .
                </p>
              )}
              <button
                className="c-primary"
                onClick={download}
                data-testid="button-download-export"
              >
                <Download size={13} /> Baixar arquivo JSON
              </button>
            </div>
          )}
        </div>
        <div style={{ display: "grid", gap: 12 }}>
          <h4 className="c-subhead">Importar uma cópia</h4>
          <Field label="Arquivo de exportação do Imperador">
            <input
              key={scope}
              className="c-file-input"
              type="file"
              accept=".json,application/json"
              disabled={busy}
              data-testid="input-portability-file"
              onChange={(e) => {
                const generation = ++fileGeneration.current;
                const chosen = e.target.files?.[0];
                setFile(null);
                setFilename(chosen?.name ?? "");
                setPreview(null);
                setConfirmed(false);
                setError("");
                if (!chosen) return;
                const s = scope;
                if (chosen.size > 19 * 1024 * 1024) {
                  setError(
                    "Use um arquivo de até 19 MB; para arquivos maiores, exporte por módulos.",
                  );
                  return;
                }
                void chosen
                  .text()
                  .then((text) => {
                    if (
                      currentScope.current !== s ||
                      generation !== fileGeneration.current
                    )
                      return;
                    try {
                      setFile(JSON.parse(text) as ExportFile);
                    } catch {
                      setError("O arquivo não contém JSON válido.");
                    }
                  })
                  .catch(() => {
                    if (generation === fileGeneration.current)
                      setError("Não foi possível ler o arquivo.");
                  });
              }}
            />
          </Field>
          {filename && <span className="c-panel-sub">{filename}</span>}
          <button
            className="c-secondary"
            disabled={busy || !file}
            onClick={() => void previewImport()}
            data-testid="button-preview-import"
          >
            <Upload size={13} /> Conferir arquivo
          </button>
          {preview && (
            <div className="c-sync" style={{ margin: 0 }}>
              <p>
                <b>{preview.newRecords} novos</b> · {preview.identicalRecords}{" "}
                já presentes · {preview.conflicts.length} conflitos ·{" "}
                {preview.errors.length} erros.
              </p>
              <ul>
                {preview.tables
                  .filter(
                    (t) => t.newRecords || t.identicalRecords || t.conflicts,
                  )
                  .map((t) => (
                    <li key={t.table}>
                      {name(t.table)}: {t.newRecords} novos,{" "}
                      {t.identicalRecords} idênticos
                      {t.conflicts ? `, ${t.conflicts} conflitos` : ""}.
                    </li>
                  ))}
              </ul>
              {preview.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
              {[...preview.errors, ...preview.conflicts].map((p, i) => (
                <p key={i} role="alert">
                  {p.table ? `${name(p.table)}: ` : ""}
                  {p.message}
                </p>
              ))}
              {preview.canImport && (
                <>
                  <Checkbox
                    checked={confirmed}
                    onChange={setConfirmed}
                    label="Conferi o conteúdo e os vínculos desta prévia."
                    testId="checkbox-confirm-import"
                  />
                  <button
                    className="c-primary"
                    disabled={busy || !confirmed}
                    onClick={() => void importFile()}
                    data-testid="button-confirm-import"
                  >
                    Confirmar importação
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
        <h4 className="c-subhead">Lixeira</h4>
        <p className="c-note">
          A restauração recupera o mesmo registro. Dependências excluídas
          precisam ser restauradas primeiro.
        </p>
        {trash.isError ? (
          <ErrorState
            error={trash.error}
            onRetry={() => void trash.refetch()}
          />
        ) : trash.isLoading ? (
          <p className="c-note">Carregando…</p>
        ) : !trash.data?.total ? (
          <p className="c-note">
            Nenhum registro recuperável neste âmbito.
          </p>
        ) : (
          <>
            <div style={{ display: "grid", gap: 8 }}>
              {trash.data.items.map((item) => (
                <div key={`${item.table}:${item.id}`} className="c-kv">
                  <span>
                    {item.title}
                    <small style={{ display: "block" }}>
                      {name(item.table)} · excluído{" "}
                      {fmtDateTime(item.deletedAt)}
                    </small>
                  </span>
                  <button
                    className="c-secondary"
                    disabled={busy}
                    onClick={() => void previewRestore(item.table, item.id)}
                    data-testid={`button-restore-${item.id}`}
                  >
                    <RotateCcw size={13} /> Conferir restauração
                  </button>
                </div>
              ))}
            </div>
            {trash.data.total > 25 && (
            <div className="c-row" style={{ marginTop: 12 }}>
              <button
                className="c-secondary"
                disabled={!offset || busy}
                onClick={() => setOffset(Math.max(0, offset - 25))}
              >
                Anterior
              </button>
              <span>
                {offset + 1}–{Math.min(offset + 25, trash.data.total)} de{" "}
                {trash.data.total}
              </span>
              <button
                className="c-secondary"
                disabled={trash.data.nextOffset === null || busy}
                onClick={() => setOffset(trash.data?.nextOffset ?? offset)}
              >
                Próxima
              </button>
            </div>
            )}
          </>
        )}
        {restore && (
          <div className="c-sync" style={{ marginTop: 14 }}>
            <h4>Restaurar {restore.item.title}</h4>
            <p>
              Versão atual: {restore.item.version}. Os vínculos serão mantidos.
            </p>
            {restore.dependencies.length > 0 && (
              <p>
                Vínculos:{" "}
                {restore.dependencies
                  .map((d) => `${d.title} (${name(d.table)})`)
                  .join(", ")}
                .
              </p>
            )}
            {restore.taskEffect && (
              <p>
                A tarefa vinculada ficará{" "}
                {(
                  {
                    completed: "concluída",
                    in_progress: "em andamento",
                    open: "aberta",
                    inbox: "na entrada",
                    waiting: "aguardando",
                    cancelled: "cancelada",
                  } as Record<string, string>
                )[restore.taskEffect.status] ?? restore.taskEffect.status}
                .
              </p>
            )}
            {restore.problems.map((p) => (
              <p role="alert" key={p}>
                {p}
              </p>
            ))}
            <div className="c-row">
              <button
                className="c-primary"
                disabled={busy || !restore.canRestore}
                onClick={() => void restoreItem()}
                data-testid="button-confirm-restore"
              >
                Confirmar restauração
              </button>
              <button
                className="c-secondary"
                disabled={busy}
                onClick={() => setRestore(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
