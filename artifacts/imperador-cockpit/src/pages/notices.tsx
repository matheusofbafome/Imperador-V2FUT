import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Bell, BellOff, Check, ChevronDown, Clock3, Moon, MoreHorizontal } from "lucide-react";
import { Alert, AlertDescription } from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/imperador-design-system/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/imperador-design-system/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/imperador-design-system/components/ui/dropdown-menu";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type { NoticeKind, NoticeList } from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtCount } from "@/lib/v1-api";
import { fmtDate, fmtDateTime } from "@/lib/v1-api";
import {
  Checkbox,
  DarkSelect,
  Empty,
  ErrorState,
  Field,
  PageHead,
  Skeleton,
  TimePicker,
  ToneBadge,
} from "@/components/kit";

const kindLabel: Record<NoticeKind, string> = {
  automation: "Automação",
  treatment_pending: "Tratamento diário",
  task_blocked: "Dependência pendente",
  source_changed: "Alteração após tratamento",
  followup_due: "Acompanhamento",
  event_due: "Compromisso",
  study_due: "Estudo planejado",
  calendar_conflict: "Conflito de horário",
  task_due: "Prazo de tarefa",
  milestone_due: "Marco",
  finance_due: "Vencimento",
  routine_today: "Rotina",
  review_due: "Revisão",
  document_due: "Documento",
};
const visibleKinds = Object.keys(kindLabel) as NoticeKind[];

export default function Notices() {
  const { scope, run, pending } = useV1();
  const [status, setStatus] = useState<
    "active" | "snoozed" | "dismissed" | "resolved"
  >("active");
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [scope, status]);
  const q = useV1Query<NoticeList>(
    `/api/v1/notices?scope=${scope}&status=${status}&offset=${offset}&limit=50`,
  );
  const [error, setError] = useState("");
  const [prefsOpen, setPrefsOpen] = useState(true);
  const [quiet, setQuiet] = useState({
    start: "",
    end: "",
    muted: [] as NoticeKind[],
    deliveryMode: "individual" as "individual" | "daily_digest",
    digestTime: "08:00",
  });
  const settings = q.data?.settings;
  const [dirty, setDirty] = useState(false);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const draftScope = useRef(scope);
  const editQuiet = (value: typeof quiet) => {
    setDirty(true);
    setPrefsOpen(true);
    setQuiet(value);
  };

  useEffect(() => {
    const changedScope = draftScope.current !== scope;
    if (changedScope) {
      draftScope.current = scope;
      setDirty(false);
      setBaseVersion(null);
    }
    if (settings && (!dirty || changedScope)) {
      setBaseVersion(settings.version);
      setQuiet({
        start: settings.settings.quietStart ?? "",
        end: settings.settings.quietEnd ?? "",
        muted: settings.settings.mutedKinds,
        deliveryMode: settings.settings.deliveryMode ?? "individual",
        digestTime: settings.settings.digestTime ?? "08:00",
      });
    }
  }, [settings?.version, scope, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = q.data?.serverNow ?? new Date().toISOString();
  const items = [...(q.data?.items ?? [])].sort(
    (a, b) =>
      Number(b.priority === "high") - Number(a.priority === "high") ||
      a.occurrenceDate.localeCompare(b.occurrenceDate),
  );
  const onError = (e: unknown) =>
    setError(
      e instanceof Error
        ? e.message
        : "Não foi possível salvar. Seus dados foram preservados.",
    );

  const Row = ({ n }: { n: (typeof items)[number] }) => {
    const actions = n.actions?.length
      ? n.actions
      : n.link
        ? [{ label: "Abrir origem", href: n.link }]
        : [];
    const hasMoreMenu = n.status === "active" || actions.length > 1;

    return (
      <div
        className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3.5 transition-colors hover:border-border/80 sm:flex-row sm:items-start"
        data-testid={`row-notice-${n.id}`}
      >
        <div
          className={cn(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
            n.kind === "finance_due"
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-chart-3/30 bg-chart-3/10 text-chart-3",
          )}
          aria-hidden="true"
        >
          <Bell className="h-4 w-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold leading-snug text-foreground break-words">
              {n.title}
            </span>
            {n.priority === "high" ? (
              <ToneBadge tone="rose">Atenção prioritária</ToneBadge>
            ) : null}
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground break-words">
            {kindLabel[n.kind]} · {fmtDate(n.occurrenceDate)}
            {n.body ? ` · ${n.body}` : ""}
            {n.snoozedUntil && n.snoozedUntil > now
              ? ` · adiado até ${fmtDateTime(n.snoozedUntil)}`
              : ""}
          </p>

          {(() => {
            const reasons = (n.reasons ?? []).filter(
              (r) => r && !(n.body ?? "").includes(r) && !n.title.includes(r),
            );
            return reasons.length > 0 ? (
              <p className="text-xs leading-relaxed text-muted-foreground break-words">
                {n.status === "resolved" ? "Motivo original: " : ""}
                {reasons.join(" · ")}
              </p>
            ) : null;
          })()}

          {n.status === "resolved" ? (
            <p className="text-xs text-muted-foreground">
              A condição de origem deixou de estar presente.
            </p>
          ) : null}
        </div>

        {(actions.length > 0 || hasMoreMenu) ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
            {actions.slice(0, 1).map((action) => (
              <Button key={action.href} asChild size="sm" className="h-8">
                <Link href={action.href}>{action.label}</Link>
              </Button>
            ))}

            {hasMoreMenu ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5"
                    aria-label={`Mais ações do aviso: ${n.title}`}
                    data-testid={`menu-notice-${n.id}`}
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                    <span>Mais</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {actions.slice(1).map((action) => (
                    <DropdownMenuItem key={action.href} asChild>
                      <Link href={action.href}>{action.label}</Link>
                    </DropdownMenuItem>
                  ))}
                  {n.status === "active" ? (
                    <>
                      <DropdownMenuItem
                        disabled={pending || !q.data?.nextMorning}
                        onSelect={() => {
                          setError("");
                          void run(
                            {
                              type: "notice.snooze",
                              scope: n.scope,
                              id: n.id,
                              expectedVersion: n.version,
                              until: q.data!.nextMorning,
                            },
                            "Aviso adiado até amanhã às 08:00 no fuso configurado.",
                            { onError },
                          );
                        }}
                        data-testid={`button-snooze-${n.id}`}
                      >
                        <Clock3 className="h-3.5 w-3.5" />
                        Amanhã às 08h
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={pending}
                        onSelect={() => {
                          setError("");
                          void run(
                            {
                              type: "notice.dismiss",
                              scope: n.scope,
                              id: n.id,
                              expectedVersion: n.version,
                            },
                            "Aviso dispensado.",
                            { onError },
                          );
                        }}
                        data-testid={`button-dismiss-${n.id}`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Dispensar
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <PageHead
        kicker="Sistema · Avisos"
        title="Avisos"
        sub={
          q.data
            ? `${q.data.activeCount} ativos · ${q.data.snoozedCount} adiados · última verificação ${fmtDateTime(q.data.lastRunAt)}`
            : "Gerados no servidor, mesmo com o navegador fechado."
        }
      />

      <div
        className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
        role="group"
        aria-label="Situação dos avisos"
      >
        {(
          [
            ["active", "Ativos"],
            ["snoozed", "Adiados"],
            ["dismissed", "Dispensados"],
            ["resolved", "Resolvidos na origem"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant={status === value ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={status === value}
            data-active={status === value}
            onClick={() => setStatus(value)}
            className={cn(
              "h-8 px-3 text-xs font-medium",
              status === value
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Button>
        ))}
      </div>

      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      ) : null}

      {q.data?.quietNow ? (
        <Alert className="border-primary/30 bg-primary/5">
          <Moon className="h-4 w-4 text-primary" />
          <AlertDescription className="text-xs text-foreground">
            Janela de silêncio ativa. Novos avisos aguardam o fim do período; o
            histórico permanece disponível.
          </AlertDescription>
        </Alert>
      ) : null}

      {status === "active" &&
      q.data?.settings.settings.deliveryMode === "daily_digest" ? (
        <Card className="border-border bg-card">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              Resumo diário na interface
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 pt-0 text-xs text-muted-foreground">
            <p className="text-foreground">
              {q.data.summary?.available
                ? `${q.data.summary.high} de atenção prioritária · ${q.data.summary.normal} de prioridade normal.`
                : `Resumo disponível a partir de ${q.data.settings.settings.digestTime} no fuso configurado, fora da janela de silêncio. Avisos prioritários continuam visíveis antes do resumo.`}
            </p>
            {q.data.summary?.available ? (
              <p className="font-mono text-label text-muted-foreground">
                {q.data.summary.byKind
                  .map((group) => `${kindLabel[group.kind]}: ${group.count}`)
                  .join(" · ")}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="min-w-0 space-y-3">
          {q.isLoading ? (
            <Skeleton rows={4} />
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : items.length === 0 ? (
            <Empty
              icon={<BellOff className="h-4 w-4" />}
              title="Nenhum aviso nesta seleção"
            >
              Avisos disponíveis neste âmbito aparecerão aqui.
            </Empty>
          ) : (
            <div className="grid gap-2.5">
              {items.map((n) => (
                <Row key={n.id} n={n} />
              ))}
            </div>
          )}

          {q.data && ((q.data.total ?? 0) > 50 || offset > 0) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!offset || q.isFetching}
                onClick={() => setOffset(Math.max(0, offset - 50))}
              >
                Anterior
              </Button>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {q.data.total
                  ? `${offset + 1}–${offset + items.length} de ${q.data.total}`
                  : "0 avisos"}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={q.data.nextOffset == null || q.isFetching}
                onClick={() => setOffset(q.data!.nextOffset!)}
              >
                Próxima
              </Button>
            </div>
          ) : null}
        </section>

        <Card className="min-w-0 border-border bg-card">
          <CardContent className="p-4 sm:p-5">
            <Collapsible
              open={prefsOpen || dirty}
              onOpenChange={setPrefsOpen}
              data-testid="notice-preferences"
            >
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Moon className="h-4 w-4 shrink-0 text-primary" />
                    <span>Preferências e janela de silêncio</span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                      (prefsOpen || dirty) && "rotate-180",
                    )}
                  />
                </button>
              </CollapsibleTrigger>

              <CollapsibleContent className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Início">
                    <TimePicker
                      value={quiet.start}
                      onChange={(v) => editQuiet({ ...quiet, start: v })}
                      testId="input-quiet-start"
                    />
                  </Field>
                  <Field label="Fim">
                    <TimePicker
                      value={quiet.end}
                      onChange={(v) => editQuiet({ ...quiet, end: v })}
                      testId="input-quiet-end"
                    />
                  </Field>
                </div>

                <Field label="Apresentação">
                  <DarkSelect
                    value={quiet.deliveryMode}
                    options={[
                      { value: "individual", label: "Avisos individuais" },
                      {
                        value: "daily_digest",
                        label: "Resumo diário; prioridade alta imediata",
                      },
                    ]}
                    onChange={(value) =>
                      editQuiet({
                        ...quiet,
                        deliveryMode: value as "individual" | "daily_digest",
                      })
                    }
                  />
                </Field>

                {quiet.deliveryMode === "daily_digest" ? (
                  <Field label="Hora do resumo">
                    <TimePicker
                      value={quiet.digestTime}
                      onChange={(digestTime) =>
                        editQuiet({ ...quiet, digestTime })
                      }
                    />
                  </Field>
                ) : null}

                <div className="space-y-2.5">
                  <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                    Tipos silenciados
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {visibleKinds.map((k) => (
                      <Checkbox
                        key={k}
                        checked={quiet.muted.includes(k)}
                        onChange={(checked) =>
                          editQuiet({
                            ...quiet,
                            muted: checked
                              ? [...quiet.muted, k]
                              : quiet.muted.filter((x) => x !== k),
                          })
                        }
                        label={kindLabel[k]}
                        testId={`checkbox-mute-${k}`}
                      />
                    ))}
                  </div>
                </div>

                {dirty && settings && baseVersion !== settings.version ? (
                  <Alert variant="destructive" role="alert">
                    <AlertDescription className="space-y-2 text-xs">
                      <p>
                        As preferências mudaram em outra sessão. Seu rascunho
                        foi preservado.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={() => setBaseVersion(settings.version)}
                      >
                        Usar versão atual e conferir antes de salvar
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : null}

                <Button
                  type="button"
                  className="w-full"
                  disabled={pending || !settings}
                  onClick={() => {
                    setError("");
                    if (settings) {
                      void run(
                        {
                          type: "noticeSettings.save",
                          scope,
                          expectedVersion: baseVersion ?? settings.version,
                          quietStart: quiet.start || null,
                          quietEnd: quiet.end || null,
                          mutedKinds: quiet.muted,
                          deliveryMode: quiet.deliveryMode,
                          digestTime: quiet.digestTime,
                        },
                        "Preferências de aviso salvas.",
                        { onError },
                      ).then((result) => {
                        if (result) setDirty(false);
                      });
                    }
                  }}
                  data-testid="button-save-notice-settings"
                >
                  Salvar preferências
                </Button>

                <p className="font-mono text-label text-muted-foreground">
                  Fuso {q.data?.timezone ?? "—"} · canal: interface
                </p>
              </CollapsibleContent>
            </Collapsible>

            <div
              className="mt-3 border-t border-border pt-3 font-mono text-label text-muted-foreground"
              data-testid="notice-prefs-summary"
            >
              Silêncio{" "}
              {quiet.start && quiet.end
                ? `${quiet.start}–${quiet.end}`
                : "não definido"}{" "}
              · {fmtCount(quiet.muted.length, "tipo silenciado", "tipos silenciados")}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
