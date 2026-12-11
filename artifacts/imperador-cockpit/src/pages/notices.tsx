import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Bell, BellOff, Check, Clock3, Moon } from "lucide-react";
import type { NoticeKind, NoticeList } from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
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
    const actions = n.actions?.length ? n.actions : n.link ? [{ label: "Abrir origem", href: n.link }] : [];
    return (
    <div className="c-item" data-testid={`row-notice-${n.id}`}>
      <Bell
        size={14}
        color={n.kind === "finance_due" ? "var(--rose)" : "var(--gold)"}
      />
      <div className="c-item-main">
        <div className="c-item-title">
          {n.title}{" "}
          {n.priority === "high" && (
            <span className="c-tag" data-tone="rose">
              Atenção prioritária
            </span>
          )}
        </div>
        <div className="c-item-sub">
          {kindLabel[n.kind]} · {fmtDate(n.occurrenceDate)}
          {n.body ? ` · ${n.body}` : ""}
          {n.snoozedUntil && n.snoozedUntil > now
            ? ` · adiado até ${fmtDateTime(n.snoozedUntil)}`
            : ""}
        </div>
        {(() => {
          const reasons = (n.reasons ?? []).filter((r) => r && !(n.body ?? "").includes(r) && !n.title.includes(r));
          return reasons.length > 0 ? (
            <p className="c-item-sub">{n.status === "resolved" ? "Motivo original: " : ""}{reasons.join(" · ")}</p>
          ) : null;
        })()}
        {n.status === "resolved" && (
          <p className="c-item-sub">
            A condição de origem deixou de estar presente.
          </p>
        )}
      </div>
      <div className="c-item-actions">
        {actions.slice(0, 1).map((action) => (
          <Link key={action.href} href={action.href} className="c-primary c-sm">
            {action.label}
          </Link>
        ))}
        {(n.status === "active" || actions.length > 1) && (
          <details className="c-more c-row-menu" data-testid={`menu-notice-${n.id}`}>
            <summary aria-label={`Mais ações do aviso: ${n.title}`}>Mais</summary>
            <div className="c-row-menu-list">
              {actions.slice(1).map((action) => (
                <Link key={action.href} href={action.href} className="c-secondary c-sm">
                  {action.label}
                </Link>
              ))}
              {n.status === "active" && (
                <>
                  <button
                    className="c-secondary c-sm"
                    disabled={pending || !q.data?.nextMorning}
                    onClick={() => {
                      setError("");
                      void run(
                        { type: "notice.snooze", scope: n.scope, id: n.id, expectedVersion: n.version, until: q.data!.nextMorning },
                        "Aviso adiado até amanhã às 08:00 no fuso configurado.",
                        { onError },
                      );
                    }}
                    data-testid={`button-snooze-${n.id}`}
                  >
                    <Clock3 size={11} /> Amanhã às 08h
                  </button>
                  <button
                    className="c-secondary c-sm"
                    disabled={pending}
                    onClick={() => {
                      setError("");
                      void run(
                        { type: "notice.dismiss", scope: n.scope, id: n.id, expectedVersion: n.version },
                        "Aviso dispensado.",
                        { onError },
                      );
                    }}
                    data-testid={`button-dismiss-${n.id}`}
                  >
                    <Check size={11} /> Dispensar
                  </button>
                </>
              )}
            </div>
          </details>
        )}
      </div>
    </div>
    );
  };

  return (
    <>
      <PageHead
        kicker="Sistema · Avisos"
        title="Avisos"
        sub={
          q.data
            ? `${q.data.activeCount} ativos · ${q.data.snoozedCount} adiados · última verificação ${fmtDateTime(q.data.lastRunAt)}`
            : "Gerados no servidor, mesmo com o navegador fechado."
        }
      />
      <div className="c-filter" aria-label="Situação dos avisos">
        {(
          [
            ["active", "Ativos"],
            ["snoozed", "Adiados"],
            ["dismissed", "Dispensados"],
            ["resolved", "Resolvidos na origem"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            aria-pressed={status === value}
            data-active={status === value}
            onClick={() => setStatus(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="c-sync">
          {error}
        </p>
      )}
      {q.data?.quietNow && (
        <p className="c-sync">
          Janela de silêncio ativa. Novos avisos aguardam o fim do período; o
          histórico permanece disponível.
        </p>
      )}
      {status === "active" &&
        q.data?.settings.settings.deliveryMode === "daily_digest" && (
          <div className="c-card c-pad c-section">
            <h3>Resumo diário na interface</h3>
            <p>
              {q.data.summary?.available
                ? `${q.data.summary.high} de atenção prioritária · ${q.data.summary.normal} de prioridade normal.`
                : `Resumo disponível a partir de ${q.data.settings.settings.digestTime} no fuso configurado, fora da janela de silêncio. Avisos prioritários continuam visíveis antes do resumo.`}
            </p>
            {q.data.summary?.available && (
              <p className="c-panel-sub">
                {q.data.summary.byKind
                  .map((group) => `${kindLabel[group.kind]}: ${group.count}`)
                  .join(" · ")}
              </p>
            )}
          </div>
        )}
      <div className="c-split">
        <section>
          {q.isLoading ? (
            <Skeleton rows={4} />
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : items.length === 0 ? (
            <Empty
              icon={<BellOff size={18} />}
              title="Nenhum aviso nesta seleção"
            >
              Avisos disponíveis neste âmbito aparecerão aqui.
            </Empty>
          ) : (
            <div className="c-list">
              {items.map((n) => (
                <Row key={n.id} n={n} />
              ))}
            </div>
          )}
          {q.data && ((q.data.total ?? 0) > 50 || offset > 0) && (
            <div className="c-pagination">
              <button
                className="c-secondary c-sm"
                disabled={!offset || q.isFetching}
                onClick={() => setOffset(Math.max(0, offset - 50))}
              >
                Anterior
              </button>
              <span className="c-pagination-info">
                {q.data.total
                  ? `${offset + 1}–${offset + items.length} de ${q.data.total}`
                  : "0 avisos"}
              </span>
              <button
                className="c-secondary c-sm"
                disabled={q.data.nextOffset == null || q.isFetching}
                onClick={() => setOffset(q.data!.nextOffset!)}
              >
                Próxima
              </button>
            </div>
          )}
        </section>
        <aside className="c-card c-pad">
          <details className="c-more c-prefs" data-testid="notice-preferences" open={dirty || undefined}>
          <summary>
            <Moon size={14} color="var(--violet)" style={{ marginRight: 6 }} />
            Preferências e janela de silêncio
          </summary>
          <div className="c-row">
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
          {quiet.deliveryMode === "daily_digest" && (
            <Field label="Hora do resumo">
              <TimePicker
                value={quiet.digestTime}
                onChange={(digestTime) => editQuiet({ ...quiet, digestTime })}
              />
            </Field>
          )}
          <div className="c-panel-sub" style={{ margin: "14px 0 8px" }}>
            Tipos silenciados
          </div>
          <div className="c-check-grid">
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
          {dirty && settings && baseVersion !== settings.version && (
            <p role="alert">
              As preferências mudaram em outra sessão. Seu rascunho foi
              preservado.{" "}
              <button
                className="c-secondary"
                onClick={() => setBaseVersion(settings.version)}
              >
                Usar versão atual e conferir antes de salvar
              </button>
            </p>
          )}
          <button
            className="c-primary"
            style={{ marginTop: 16, width: "100%" }}
            disabled={pending || !settings}
            onClick={() => {
              setError("");
              if (settings)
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
            }}
            data-testid="button-save-notice-settings"
          >
            Salvar preferências
          </button>
          <div className="c-sync">
            Fuso {q.data?.timezone ?? "—"} · canal: interface
          </div>
          </details>
          <div className="c-sync" data-testid="notice-prefs-summary">
            Silêncio {quiet.start && quiet.end ? `${quiet.start}–${quiet.end}` : "não definido"} · {quiet.muted.length} tipo(s) silenciado(s)
          </div>
        </aside>
      </div>
    </>
  );
}
