import { useState } from "react";
import { Plus, Zap } from "lucide-react";
import type {
  AutomationDefinition,
  AutomationPreview,
  AutomationRule,
  AutomationRun,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDateTime } from "@/lib/v1-api";
import { DarkSelect, Empty, ErrorState, Field, Modal, Skeleton } from "./kit";

const blank: AutomationDefinition = {
  name: "",
  description: "",
  trigger: "task_overdue",
  action: "notice",
  delayDays: 0,
  minimumPriority: "any",
  dailyLimit: 5,
};
const triggers = [
  { value: "task_overdue", label: "Tarefa com prazo vencido" },
  { value: "task_waiting", label: "Tarefa aguardando retorno" },
  { value: "finance_due", label: "Obrigação com saldo pendente" },
  { value: "study_review", label: "Revisão de estudo devida" },
];
const actions = [
  { value: "notice", label: "Gerar aviso" },
  { value: "suggest_checkin", label: "Sugerir acompanhamento" },
  { value: "suggest_replan", label: "Sugerir replanejamento" },
  { value: "suggest_study", label: "Sugerir revisão de estudo" },
];
export function AutomationsPanel() {
  const { scope, run, post, pending } = useV1();
  const q = useV1Query<{
    rules: AutomationRule[];
    history: AutomationRun[];
    failures: {
      id: string;
      ruleId: string;
      code: string;
      occurredAt: string;
    }[];
  }>(`/api/v1/automations?scope=${scope}`);
  const [editing, setEditing] = useState<AutomationRule | null | undefined>();
  const [form, setForm] = useState(blank);
  const [preview, setPreview] = useState<AutomationPreview | null>(null);
  const [activation, setActivation] = useState<AutomationRule | null>(null);
  const [error, setError] = useState("");
  const onError = (e: unknown) =>
    setError(
      e instanceof Error
        ? e.message
        : "Não foi possível concluir. Seus dados foram preservados.",
    );
  const edit = (rule: AutomationRule | null) => {
    setError("");
    setEditing(rule);
    setForm(
      rule
        ? {
            name: rule.name,
            description: rule.description,
            trigger: rule.trigger,
            action: rule.action,
            delayDays: rule.delayDays,
            minimumPriority: rule.minimumPriority,
            dailyLimit: rule.dailyLimit,
          }
        : blank,
    );
  };
  const save = async () => {
    setError("");
    const result = await run(
      {
        type: "automation.save",
        scope,
        id: editing?.id ?? null,
        expectedVersion: editing?.version ?? 0,
        definition: form,
      },
      "Regra salva em pausa. Revise e ative quando desejar.",
      { onError },
    );
    if (result) setEditing(undefined);
  };
  const simulate = async (rule: AutomationRule) => {
    setError("");
    const p = await post<AutomationPreview>(
      `/api/v1/automations/${rule.id}/preview?scope=${rule.scope}`,
      {},
      undefined,
      { onError },
    );
    if (p) setPreview(p);
  };
  return (
    <section className="c-card c-pad c-section">
      <div className="c-panel-title">
        <div className="c-panel-heading">
          <Zap size={14} color="var(--gold)" />
          <h3>Automações internas</h3>
        </div>
        <button className="c-secondary c-sm" onClick={() => edit(null)}>
          <Plus size={12} /> Nova regra
        </button>
      </div>
      <p className="c-note">
        Regras geram avisos e sugestões. Ativação vale para novas ocorrências;
        situações anteriores só geram avisos após simulação e confirmação.
      </p>
      {error && editing === undefined && !preview && !activation && (
        <div role="alert" className="c-error" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      {q.isLoading ? (
        <Skeleton rows={2} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.rules.length ? (
        <Empty icon={<Zap size={18} />} title="Nenhuma regra configurada">
          Comece com uma regra em pausa e confira a simulação.
        </Empty>
      ) : (
        <div className="c-list">
          {q.data.rules.map((rule) => (
            <div className="c-item" key={rule.id}>
              <div className="c-item-main">
                <div className="c-item-title">
                  {rule.name}{" "}
                  <span
                    className="c-tag"
                    data-tone={rule.enabled ? "mint" : "gold"}
                  >
                    {rule.enabled ? "Ativa" : "Pausada"}
                  </span>
                </div>
                <div className="c-item-sub">
                  {triggers.find((t) => t.value === rule.trigger)?.label} →{" "}
                  {actions.find((a) => a.value === rule.action)?.label} · até{" "}
                  {rule.dailyLimit} por dia
                </div>
              </div>
              <div className="c-item-actions">
                <button
                  className="c-secondary c-sm"
                  disabled={pending}
                  onClick={() => edit(rule)}
                >
                  Editar
                </button>
                <button
                  className="c-secondary c-sm"
                  disabled={pending}
                  onClick={() => void simulate(rule)}
                >
                  Simular
                </button>
                <button
                  className="c-secondary c-sm"
                  disabled={pending}
                  onClick={() =>
                    rule.enabled
                      ? void run(
                          {
                            type: "automation.setEnabled",
                            scope: rule.scope,
                            id: rule.id,
                            expectedVersion: rule.version,
                            enabled: false,
                            confirmed: false,
                          },
                          "Regra pausada.",
                          { onError },
                        )
                      : (setError(""), setActivation(rule))
                  }
                >
                  {rule.enabled ? "Pausar" : "Ativar"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <details className="c-disclosure">
        <summary>
          <span>Histórico de execuções</span>
          <span className="c-panel-sub">{q.data?.history.length ?? 0}</span>
        </summary>
        <div className="c-disclosure-body">
          {q.data?.history.length ? (
            q.data.history.map((r) => (
              <p className="c-sync" key={r.id}>
                {fmtDateTime(r.occurredAt)} ·{" "}
                {q.data?.rules.find((x) => x.id === r.ruleId)?.name ?? "Regra"}{" "}
                ·{" "}
                {r.mode === "scheduled"
                  ? "Agendada"
                  : "Confirmada pelo proprietário"}{" "}
                · aviso salvo
              </p>
            ))
          ) : (
            <p className="c-note">Nenhuma execução registrada.</p>
          )}
        </div>
      </details>
      <details className="c-disclosure">
        <summary>
          <span>Falhas recentes</span>
          <span className="c-panel-sub">{q.data?.failures?.length ?? 0}</span>
        </summary>
        <div className="c-disclosure-body">
          {q.data?.failures?.length ? (
            q.data.failures.map((f) => (
              <p className="c-sync" key={f.id}>
                {fmtDateTime(f.occurredAt)} ·{" "}
                {q.data?.rules.find((r) => r.id === f.ruleId)?.name ?? "Regra"}{" "}
                · {f.code}
              </p>
            ))
          ) : (
            <p className="c-note">Nenhuma falha registrada.</p>
          )}
        </div>
      </details>
      <Modal
        open={editing !== undefined}
        title={editing ? "Editar regra" : "Nova regra"}
        onClose={() => !pending && setEditing(undefined)}
        footer={
          <button
            className="c-primary"
            disabled={pending || !form.name.trim()}
            onClick={() => void save()}
          >
            Salvar em pausa
          </button>
        }
      >
        {error && (
          <p role="alert" className="c-sync">
            {error}
          </p>
        )}
        <Field label="Nome">
          <input
            className="c-input"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            maxLength={120}
          />
        </Field>
        <Field label="Descrição">
          <textarea
            className="c-input"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>
        <Field label="Gatilho">
          <DarkSelect
            value={form.trigger}
            options={triggers.filter(
              (t) => scope === "pessoal" || t.value !== "study_review",
            )}
            onChange={(v) =>
              setForm({
                ...form,
                trigger: v as AutomationDefinition["trigger"],
                action: "notice",
                minimumPriority: "any",
              })
            }
          />
        </Field>
        <Field label="Ação permitida">
          <DarkSelect
            value={form.action}
            options={actions.filter(
              (a) =>
                a.value === "notice" ||
                (form.trigger.startsWith("task_") &&
                  ["suggest_checkin", "suggest_replan"].includes(a.value)) ||
                (form.trigger === "study_review" &&
                  a.value === "suggest_study"),
            )}
            onChange={(v) =>
              setForm({ ...form, action: v as AutomationDefinition["action"] })
            }
          />
        </Field>
        <div className="c-row">
          <Field label="Dias de espera">
            <input
              type="number"
              className="c-input"
              min={0}
              max={30}
              value={form.delayDays}
              onChange={(e) =>
                setForm({ ...form, delayDays: Number(e.target.value) })
              }
            />
          </Field>
          <Field label="Máximo de avisos por dia">
            <input
              type="number"
              className="c-input"
              min={1}
              max={20}
              value={form.dailyLimit}
              onChange={(e) =>
                setForm({ ...form, dailyLimit: Number(e.target.value) })
              }
            />
          </Field>
        </div>
        {form.trigger.startsWith("task_") && (
          <Field label="Prioridade de tarefas">
            <DarkSelect
              value={form.minimumPriority}
              options={[
                { value: "any", label: "Qualquer" },
                { value: "high", label: "Somente alta ou urgente" },
              ]}
              onChange={(v) =>
                setForm({ ...form, minimumPriority: v as "any" | "high" })
              }
            />
          </Field>
        )}
      </Modal>
      <Modal
        open={Boolean(activation)}
        title="Autorizar geração de avisos"
        onClose={() => !pending && setActivation(null)}
        footer={
          <button
            className="c-primary"
            disabled={pending}
            onClick={async () => {
              if (!activation) return;
              const r = await run(
                {
                  type: "automation.setEnabled",
                  scope: activation.scope,
                  id: activation.id,
                  expectedVersion: activation.version,
                  enabled: true,
                  confirmed: true,
                },
                "Regra ativada para novas ocorrências.",
                { onError },
              );
              if (r) setActivation(null);
            }}
          >
            Confirmar ativação
          </button>
        }
      >
        <p>
          {activation?.name}: até {activation?.dailyLimit} avisos por dia, na
          interface, respeitando a janela de silêncio. A regra não conclui
          tarefas, altera prazos ou realiza pagamentos. Você pode pausá-la a
          qualquer momento.
        </p>
        {error && <p role="alert">{error}</p>}
      </Modal>
      <Modal
        open={Boolean(preview)}
        title="Simulação da regra"
        onClose={() => !pending && setPreview(null)}
        footer={
          <button
            className="c-primary"
            disabled={pending || !preview?.candidates.length}
            onClick={async () => {
              if (!preview) return;
              const r = await run(
                {
                  type: "automation.run",
                  scope: preview.rule.scope,
                  id: preview.rule.id,
                  expectedVersion: preview.rule.version,
                  fingerprint: preview.fingerprint,
                  confirmed: true,
                },
                "Avisos gerados conforme a simulação.",
                { onError },
              );
              if (r) setPreview(null);
            }}
          >
            Confirmar estes avisos
          </button>
        }
      >
        {error && <p role="alert">{error}</p>}
        <p>
          {preview?.total ?? 0} situações encontradas;{" "}
          {preview?.candidates.length ?? 0} cabem no limite restante de hoje.
          Confirmar inclui situações anteriores à ativação.
        </p>
        {preview?.candidates.map((c) => (
          <div className="c-item" key={c.sourceKey}>
            <div>
              <strong>{c.title}</strong>
              <p className="c-item-sub">{c.reason}</p>
            </div>
          </div>
        ))}
      </Modal>
    </section>
  );
}
