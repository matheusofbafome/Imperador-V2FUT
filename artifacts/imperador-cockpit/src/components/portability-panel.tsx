import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Database, Download, RotateCcw, Trash2, Upload } from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/imperador-design-system/components/ui/card";
import { Checkbox as DesignSystemCheckbox } from "@workspace/imperador-design-system/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/imperador-design-system/components/ui/dialog";
import { Separator } from "@workspace/imperador-design-system/components/ui/separator";
import {
  EXPORT_MODULES,
  type ExportFile,
  type ExportModule,
  type PortabilityPreview,
  type TrashItem,
  type TrashPage,
  type TrashPurgePreview,
  type TrashRestorePreview,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtCount, fmtDateTime, messageOf, postJson, request } from "@/lib/v1-api";
import { Checkbox, ErrorState, Field, ToneBadge } from "@/components/kit";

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
const trashItemKey = (item: Pick<TrashItem, "table" | "id">) => `${item.table}:${item.id}`;
const MAX_PURGE_ITEMS = 500;

export function PortabilityPanel() {
  const { scope, session, toast } = useV1();
  const qc = useQueryClient();
  const [modules, setModules] = useState<ExportModule[]>([]);
  const [exported, setExported] = useState<ExportFile | null>(null);
  const [file, setFile] = useState<ExportFile | null>(null);
  const [filename, setFilename] = useState("");
  const [preview, setPreview] = useState<PortabilityPreview | null>(null);
  const [restore, setRestore] = useState<TrashRestorePreview | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<TrashItem | null>(null);
  const [purgeAllOpen, setPurgeAllOpen] = useState(false);
  const [purgeAllConfirmed, setPurgeAllConfirmed] = useState(false);
  const [selectedTrashItems, setSelectedTrashItems] = useState<TrashItem[]>([]);
  const [purgeSelectedOpen, setPurgeSelectedOpen] = useState(false);
  const [purgeSelectedConfirmed, setPurgeSelectedConfirmed] = useState(false);
  const [purgeSelectedPreview, setPurgeSelectedPreview] = useState<
    (TrashPurgePreview & { selectedItems: Array<{ table: string; id: string }> }) | null
  >(null);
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
    setPurgeTarget(null);
    setPurgeAllOpen(false);
    setPurgeAllConfirmed(false);
    setSelectedTrashItems([]);
    setPurgeSelectedOpen(false);
    setPurgeSelectedConfirmed(false);
    setPurgeSelectedPreview(null);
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
        setSelectedTrashItems((current) =>
          current.filter((item) => trashItemKey(item) !== trashItemKey(restore.item)),
        );
        setRestore(null);
        toast("Registro restaurado e vínculos verificados.");
      }
    });

  const purgeItem = () =>
    work(async (s) => {
      if (!purgeTarget) return;
      await request(`/api/v1/portability/purge?scope=${s}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": session.csrfToken,
          "Idempotency-Key": crypto.randomUUID(),
          "If-Match": `"${purgeTarget.version}"`,
        },
        body: JSON.stringify({
          table: purgeTarget.table,
          id: purgeTarget.id,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["v1"] });
      if (currentScope.current === s) {
        if (restore?.item.id === purgeTarget.id) setRestore(null);
        setSelectedTrashItems((current) =>
          current.filter((item) => trashItemKey(item) !== trashItemKey(purgeTarget)),
        );
        setPurgeTarget(null);
        toast("Registro excluído permanentemente da lixeira.");
      }
    });

  const purgeAllItems = () =>
    work(async (s) => {
      await request(`/api/v1/portability/purge-all?scope=${s}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": session.csrfToken,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ confirm: "ESVAZIAR_LIXEIRA" }),
      });
      await qc.invalidateQueries({ queryKey: ["v1"] });
      if (currentScope.current === s) {
        setRestore(null);
        setPurgeAllOpen(false);
        setPurgeAllConfirmed(false);
        setSelectedTrashItems([]);
        setOffset(0);
        toast("Lixeira esvaziada permanentemente.");
      }
    });

  const purgeSelectedItems = () =>
    work(async (s) => {
      const previousPreview = purgeSelectedPreview;
      const items = previousPreview?.selectedItems;
      if (!items || !items.length || items.length > MAX_PURGE_ITEMS) return;
      const currentPreview = await postJson<TrashPurgePreview>(
        session.csrfToken,
        `/api/v1/portability/purge-all/preview?scope=${s}`,
        { items },
      );
      if (
        currentScope.current !== s ||
        currentPreview.previewToken !== previousPreview.previewToken
      ) {
        if (currentScope.current === s) {
          setPurgeSelectedPreview({ ...currentPreview, selectedItems: items });
          setPurgeSelectedConfirmed(false);
          toast("Os vínculos mudaram. Confira a lista atualizada e confirme novamente.");
        }
        return;
      }
      await request(`/api/v1/portability/purge-all?scope=${s}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": session.csrfToken,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          confirm: "ESVAZIAR_LIXEIRA",
          items,
          previewToken: currentPreview.previewToken,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["v1"] });
      if (currentScope.current === s) {
        setRestore(null);
        setSelectedTrashItems([]);
        setPurgeSelectedOpen(false);
        setPurgeSelectedConfirmed(false);
        setPurgeSelectedPreview(null);
        setOffset(0);
        toast(`${items.length} ${items.length === 1 ? "registro excluído" : "registros excluídos"} permanentemente.`);
      }
    });

  const previewPurgeSelectedItems = () =>
    work(async (s) => {
      const items = selectedTrashItems.map(({ table, id }) => ({ table, id }));
      if (!items.length || items.length > MAX_PURGE_ITEMS) return;
      const result = await postJson<TrashPurgePreview>(
        session.csrfToken,
        `/api/v1/portability/purge-all/preview?scope=${s}`,
        { items },
      );
      if (currentScope.current === s) {
        setPurgeSelectedPreview({ ...result, selectedItems: items });
        setPurgeSelectedConfirmed(false);
        setPurgeSelectedOpen(true);
      }
    });

  const visibleTrashItems = trash.data?.items ?? [];
  const selectedTrashItemKeys = new Set(selectedTrashItems.map(trashItemKey));
  const allVisibleTrashItemsSelected =
    visibleTrashItems.length > 0 &&
    visibleTrashItems.every((item) => selectedTrashItemKeys.has(trashItemKey(item)));
  const additionalVisibleSelectionCount = visibleTrashItems.filter(
    (item) => !selectedTrashItemKeys.has(trashItemKey(item)),
  ).length;
  const canSelectAllVisible =
    selectedTrashItems.length + additionalVisibleSelectionCount <= MAX_PURGE_ITEMS;
  const toggleTrashItem = (item: TrashItem, checked: boolean) => {
    const key = trashItemKey(item);
    setSelectedTrashItems((current) => {
      if (checked) {
        if (current.some((selected) => trashItemKey(selected) === key)) return current;
        if (current.length >= MAX_PURGE_ITEMS) return current;
        return [...current, item];
      }
      return current.filter((selected) => trashItemKey(selected) !== key);
    });
  };

  return (
    <Card className="min-w-0 border-border bg-card" data-testid="panel-portability">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 shrink-0 text-chart-4" />
          <CardTitle className="text-sm font-semibold text-foreground">
            Seus dados · {scope === "pessoal" ? "Pessoal" : "Profissional"}
          </CardTitle>
        </div>
        <ToneBadge tone="neutral">Portabilidade</ToneBadge>
      </CardHeader>

      <CardContent className="space-y-5 pt-0">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Exporte uma cópia ou confira um arquivo antes de importar. IDs, versões e histórico são
          preservados. Credenciais e conteúdo de anexos ficam fora do arquivo.
        </p>

        {error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <div className="grid min-w-0 gap-3 rounded-xl border border-border bg-muted/30 p-4">
            <h4 className="text-sm font-semibold text-foreground">Exportar</h4>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Sem seleção, exporta todo o âmbito. Registros vinculados aos módulos escolhidos são
              incluídos para preservar as relações.
            </p>
            <fieldset disabled={busy} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {EXPORT_MODULES.filter((m) => scope === "pessoal" || m !== "studies").map((m) => (
                <Checkbox
                  key={m}
                  checked={modules.includes(m)}
                  onChange={(v) => {
                    setModules(v ? [...modules, m] : modules.filter((x) => x !== m));
                    setExported(null);
                  }}
                  label={labels[m]}
                />
              ))}
            </fieldset>

            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void prepareExport()}
              data-testid="button-prepare-export"
            >
              <Download className="h-3.5 w-3.5" />
              Preparar {modules.length ? "seleção" : "exportação integral"}
            </Button>

            {exported ? (
              <div className="grid gap-2.5 rounded-lg border border-chart-2/30 bg-chart-2/5 p-3 text-xs text-foreground">
                <p>
                  <strong>{exported.manifest.total}</strong> registros em{" "}
                  {Object.keys(exported.manifest.counts).length} grupos.
                </p>
                {Object.keys(exported.manifest.dependencies ?? {}).length > 0 ? (
                  <p className="text-muted-foreground break-words">
                    Vínculos incluídos:{" "}
                    {Object.entries(exported.manifest.dependencies ?? {})
                      .map(([table, count]) => `${name(table)} (${count})`)
                      .join(", ")}
                    .
                  </p>
                ) : null}
                <Button
                  type="button"
                  onClick={download}
                  data-testid="button-download-export"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar arquivo JSON
                </Button>
              </div>
            ) : null}
          </div>

          <div className="grid min-w-0 gap-3 rounded-xl border border-border bg-muted/30 p-4">
            <h4 className="text-sm font-semibold text-foreground">Importar uma cópia</h4>
            <Field label="Arquivo de exportação do Imperador">
              <input
                key={scope}
                type="file"
                accept=".json,application/json"
                disabled={busy}
                data-testid="input-portability-file"
                className="w-full cursor-pointer rounded-lg border border-dashed border-input bg-background px-3 py-2.5 text-xs text-muted-foreground transition-colors hover:border-primary file:mr-3 file:h-7 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-3 file:text-xs file:font-medium file:text-foreground hover:file:border-primary"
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

            {filename ? (
              <p className="font-mono text-label text-muted-foreground break-all">{filename}</p>
            ) : null}

            <Button
              type="button"
              variant="outline"
              disabled={busy || !file}
              onClick={() => void previewImport()}
              data-testid="button-preview-import"
            >
              <Upload className="h-3.5 w-3.5" />
              Conferir arquivo
            </Button>

            {preview ? (
              <div className="grid gap-3 rounded-lg border border-border bg-card p-3.5 text-xs">
                <p className="text-foreground">
                  <strong>{preview.newRecords} novos</strong> · {preview.identicalRecords} já
                  presentes · {preview.conflicts.length} conflitos · {preview.errors.length} erros.
                </p>
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                  {preview.tables
                    .filter((t) => t.newRecords || t.identicalRecords || t.conflicts)
                    .map((t) => (
                      <li key={t.table}>
                        {name(t.table)}: {t.newRecords} novos, {t.identicalRecords} idênticos
                        {t.conflicts ? `, ${t.conflicts} conflitos` : ""}.
                      </li>
                    ))}
                </ul>
                {preview.warnings.map((w) => (
                  <p key={w} className="text-chart-3">
                    {w}
                  </p>
                ))}
                {[...preview.errors, ...preview.conflicts].map((p, i) => (
                  <p key={i} role="alert" className="text-destructive">
                    {p.table ? `${name(p.table)}: ` : ""}
                    {p.message}
                  </p>
                ))}
                {preview.canImport ? (
                  <div className="grid gap-3 border-t border-border pt-3">
                    <Checkbox
                      checked={confirmed}
                      onChange={setConfirmed}
                      label="Conferi o conteúdo e os vínculos desta prévia."
                      testId="checkbox-confirm-import"
                    />
                    <Button
                      type="button"
                      disabled={busy || !confirmed}
                      onClick={() => void importFile()}
                      data-testid="button-confirm-import"
                    >
                      Confirmar importação
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <Separator />

        <div className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Lixeira</h4>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Restaure registros excluídos ou remova-os permanentemente. A exclusão definitiva é
                irreversível.
              </p>
            </div>
            {trash.data?.total ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-8 shrink-0"
                disabled={busy}
                onClick={() => {
                  setPurgeAllConfirmed(false);
                  setPurgeAllOpen(true);
                }}
                data-testid="button-empty-trash"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Esvaziar lixeira ({trash.data.total})
              </Button>
            ) : null}
          </div>

          {trash.isError ? (
            <ErrorState error={trash.error} onRetry={() => void trash.refetch()} />
          ) : trash.isLoading ? (
            <p className="text-xs text-muted-foreground">Carregando…</p>
          ) : !trash.data?.total ? (
            <p className="text-xs text-muted-foreground">
              Nenhum registro recuperável neste âmbito.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10"
                    disabled={busy || (!allVisibleTrashItemsSelected && !canSelectAllVisible)}
                    onClick={() => {
                      if (allVisibleTrashItemsSelected) {
                        const visibleKeys = new Set(visibleTrashItems.map(trashItemKey));
                        setSelectedTrashItems((current) =>
                          current.filter((item) => !visibleKeys.has(trashItemKey(item))),
                        );
                      } else {
                        setSelectedTrashItems((current) => {
                          const currentKeys = new Set(current.map(trashItemKey));
                          return [
                            ...current,
                            ...visibleTrashItems.filter((item) => !currentKeys.has(trashItemKey(item))),
                          ];
                        });
                      }
                    }}
                    data-testid="button-toggle-visible-trash-selection"
                  >
                    {allVisibleTrashItemsSelected
                      ? "Desmarcar visíveis"
                      : "Selecionar todos visíveis"}
                  </Button>
                  <span className="text-xs text-muted-foreground" aria-live="polite">
                    {fmtCount(selectedTrashItems.length, "registro selecionado", "registros selecionados")} · máximo de {MAX_PURGE_ITEMS} por lote
                  </span>
                </div>
                {selectedTrashItems.length > 0 ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="min-h-10"
                    disabled={busy}
                    onClick={() => void previewPurgeSelectedItems()}
                    data-testid="button-purge-selected-trash"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir selecionados ({selectedTrashItems.length})
                  </Button>
                ) : null}
              </div>
              <div className="grid gap-2">
                {trash.data.items.map((item) => (
                  <div
                    key={`${item.table}:${item.id}`}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div
                        className="flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center"
                        onClick={(event) => {
                          if (event.target === event.currentTarget) {
                            toggleTrashItem(
                              item,
                              !selectedTrashItemKeys.has(trashItemKey(item)),
                            );
                          }
                        }}
                      >
                        <DesignSystemCheckbox
                          checked={selectedTrashItemKeys.has(trashItemKey(item))}
                          disabled={
                            busy ||
                            (!selectedTrashItemKeys.has(trashItemKey(item)) &&
                              selectedTrashItems.length >= MAX_PURGE_ITEMS)
                          }
                          aria-label={`Selecionar ${item.title} para exclusão definitiva`}
                          onCheckedChange={(checked) => toggleTrashItem(item, checked === true)}
                          data-testid={`checkbox-trash-${item.id}`}
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs font-semibold text-foreground break-words">
                          {item.title}
                        </div>
                        <div className="font-mono text-label text-muted-foreground">
                          {name(item.table)} · excluído {fmtDateTime(item.deletedAt)}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0"
                        disabled={busy}
                        onClick={() => void previewRestore(item.table, item.id)}
                        data-testid={`button-restore-${item.id}`}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Conferir restauração
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={busy}
                        onClick={() => setPurgeTarget(item)}
                        data-testid={`button-purge-${item.id}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Excluir permanentemente
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {trash.data.total > 25 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!offset || busy}
                    onClick={() => setOffset(Math.max(0, offset - 25))}
                  >
                    Anterior
                  </Button>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {offset + 1}–{Math.min(offset + 25, trash.data.total)} de {trash.data.total}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={trash.data.nextOffset === null || busy}
                    onClick={() => setOffset(trash.data?.nextOffset ?? offset)}
                  >
                    Próxima
                  </Button>
                </div>
              ) : null}
            </>
          )}

          {restore ? (
            <div className="grid gap-2.5 rounded-xl border border-border bg-muted/40 p-4 text-xs">
              <h4 className="text-sm font-semibold text-foreground break-words">
                Restaurar {restore.item.title}
              </h4>
              <p className="text-muted-foreground">
                Versão atual: {restore.item.version}. Os vínculos serão mantidos.
              </p>
              {restore.dependencies.length > 0 ? (
                <p className="text-muted-foreground break-words">
                  Vínculos:{" "}
                  {restore.dependencies
                    .map((d) => `${d.title} (${name(d.table)})`)
                    .join(", ")}
                  .
                </p>
              ) : null}
              {restore.taskEffect ? (
                <p className="text-muted-foreground">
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
              ) : null}
              {restore.problems.map((p) => (
                <p role="alert" key={p} className="text-destructive">
                  {p}
                </p>
              ))}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  disabled={busy || !restore.canRestore}
                  onClick={() => void restoreItem()}
                  data-testid="button-confirm-restore"
                >
                  Confirmar restauração
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setRestore(null)}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </CardContent>

      <Dialog
        open={Boolean(purgeTarget)}
        onOpenChange={(open) => !open && !busy && setPurgeTarget(null)}
      >
        <DialogContent className="sm:max-w-md" data-testid="dialog-confirm-purge">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              Excluir permanentemente
            </DialogTitle>
            <DialogDescription>
              Esta ação remove o registro definitivamente do banco de dados e não pode ser
              desfeita.
            </DialogDescription>
          </DialogHeader>
          {purgeTarget ? (
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
              <p className="font-semibold text-foreground break-words">{purgeTarget.title}</p>
              <p className="font-mono text-label text-muted-foreground">
                {name(purgeTarget.table)} · excluído {fmtDateTime(purgeTarget.deletedAt)}
              </p>
              <p className="text-muted-foreground">
                Vínculos dependentes já na lixeira serão limpos na mesma transação. Registros
                ativos e financeiros permanecem protegidos.
              </p>
            </div>
          ) : null}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setPurgeTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => void purgeItem()}
              data-testid="button-confirm-purge"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Confirmar exclusão definitiva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={purgeSelectedOpen}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setPurgeSelectedOpen(false);
            setPurgeSelectedPreview(null);
          }
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" data-testid="dialog-confirm-purge-selected">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              Excluir itens selecionados
            </DialogTitle>
            <DialogDescription>
              {purgeSelectedPreview?.selectedItems.length ?? selectedTrashItems.length}{" "}
              {(purgeSelectedPreview?.selectedItems.length ?? selectedTrashItems.length) === 1 ? "registro selecionado" : "registros selecionados"}{" "}
              na lixeira do âmbito {scope === "pessoal" ? "Pessoal" : "Profissional"} serão
              removidos definitivamente. A prévia abaixo lista os registros adicionais que também
              serão removidos; registros ativos e financeiros permanecem protegidos.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
              <p className="font-semibold text-foreground">
                Registros adicionais removidos pelos vínculos
              </p>
              {purgeSelectedPreview?.items.length ? (
                <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-4 text-muted-foreground">
                  {purgeSelectedPreview.items.map((item) => (
                    <li key={`${item.table}:${item.id}`} className="break-words">
                      <span className="font-medium text-foreground">{item.title}</span>
                      {" · "}{name(item.table)}
                    </li>
                  ))}
                </ul>
              ) : purgeSelectedPreview ? (
                <p className="text-muted-foreground">
                  Nenhum registro dependente adicional será excluído; apenas os itens selecionados
                  serão removidos.
                </p>
              ) : null}
            </div>
            <Alert variant="destructive">
              <AlertDescription className="text-xs">
                Esta ação é irreversível. Os itens excluídos não poderão ser restaurados.
              </AlertDescription>
            </Alert>
            <Checkbox
              label="Confirmo que quero apagar definitivamente os itens selecionados."
              checked={purgeSelectedConfirmed}
              onChange={setPurgeSelectedConfirmed}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setPurgeSelectedOpen(false);
                setPurgeSelectedPreview(null);
                setPurgeSelectedConfirmed(false);
              }}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={
                busy ||
                !purgeSelectedConfirmed ||
                !purgeSelectedPreview?.previewToken ||
                selectedTrashItems.length === 0
              }
              onClick={() => void purgeSelectedItems()}
              data-testid="button-confirm-purge-selected"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Confirmar exclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={purgeAllOpen}
        onOpenChange={(open) => !open && !busy && setPurgeAllOpen(false)}
      >
        <DialogContent className="sm:max-w-md" data-testid="dialog-confirm-empty-trash">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              Esvaziar lixeira
            </DialogTitle>
            <DialogDescription>
              {fmtCount(
                trash.data?.total ?? 0,
                "registro na lixeira do âmbito",
                "registros na lixeira do âmbito",
              )}{" "}
              {scope === "pessoal" ? "Pessoal" : "Profissional"} serão removidos definitivamente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <Alert variant="destructive">
              <AlertDescription className="text-xs">
                Esta ação é irreversível. Depois de esvaziar a lixeira, nenhum destes registros
                poderá ser restaurado.
              </AlertDescription>
            </Alert>
            <Checkbox
              label="Confirmo que quero apagar definitivamente todos os itens desta lixeira."
              checked={purgeAllConfirmed}
              onChange={setPurgeAllConfirmed}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setPurgeAllOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy || !purgeAllConfirmed}
              onClick={() => void purgeAllItems()}
              data-testid="button-confirm-empty-trash"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Esvaziar definitivamente
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
