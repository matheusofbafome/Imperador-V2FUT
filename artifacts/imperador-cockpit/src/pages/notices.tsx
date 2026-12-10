import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Bell, BellOff, Check, Clock3, Moon } from 'lucide-react';
import type { NoticeKind, NoticeList } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { addDays, fmtDate, fmtDateTime } from '@/lib/v1-api';
import { Checkbox, Empty, ErrorState, Field, PageHead, Skeleton, TimePicker } from '@/components/kit';

const kindLabel: Record<NoticeKind, string> = {
  task_due: 'Prazo de tarefa',
  milestone_due: 'Marco',
  finance_due: 'Vencimento',
  routine_today: 'Rotina',
  review_due: 'Revisão',
  document_due: 'Documento',
};
const visibleKinds: NoticeKind[] = ['task_due', 'milestone_due', 'finance_due', 'review_due'];

export default function Notices() {
  const { scope, run, pending } = useV1();
  const q = useV1Query<NoticeList>(`/api/v1/notices?scope=${scope}`);
  const [quiet, setQuiet] = useState({ start: '', end: '', muted: [] as NoticeKind[] });
  const settings = q.data?.settings;

  useEffect(() => {
    if (settings) setQuiet({ start: settings.settings.quietStart ?? '', end: settings.settings.quietEnd ?? '', muted: settings.settings.mutedKinds });
  }, [settings?.version, scope]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = new Date().toISOString();
  const items = (q.data?.items ?? []).filter((n) => n.status === 'active' && n.kind !== 'routine_today' && n.kind !== 'document_due');
  const active = items.filter((n) => !n.snoozedUntil || n.snoozedUntil <= now);
  const snoozed = items.filter((n) => n.snoozedUntil && n.snoozedUntil > now);
  const tomorrow = () => { const d = addDays(new Date(), 1); d.setHours(8, 0, 0, 0); return d.toISOString(); };

  const Row = ({ n }: { n: (typeof items)[number] }) => (
    <div className="c-item" data-testid={`row-notice-${n.id}`}>
      <Bell size={14} color={n.kind === 'finance_due' ? 'var(--rose)' : 'var(--gold)'} />
      <div className="c-item-main">
        <div className="c-item-title">{n.title}</div>
        <div className="c-item-sub">{kindLabel[n.kind]} · {fmtDate(n.occurrenceDate)}{n.body ? ` · ${n.body}` : ''}{n.snoozedUntil && n.snoozedUntil > now ? ` · adiado até ${fmtDateTime(n.snoozedUntil)}` : ''}</div>
      </div>
      <div className="c-item-actions">
        {n.link && <Link href={n.link} className="c-secondary c-sm">Abrir</Link>}
        <button className="c-secondary c-sm" disabled={pending} onClick={() => void run({ type: 'notice.snooze', scope, id: n.id, expectedVersion: n.version, until: tomorrow() }, 'Aviso adiado até amanhã.')} data-testid={`button-snooze-${n.id}`}><Clock3 size={11} /> Amanhã</button>
        <button className="c-primary c-sm" disabled={pending} onClick={() => void run({ type: 'notice.dismiss', scope, id: n.id, expectedVersion: n.version }, 'Aviso dispensado.')} data-testid={`button-dismiss-${n.id}`}><Check size={11} /> Dispensar</button>
      </div>
    </div>
  );

  return (
    <>
      <PageHead kicker="Sistema · Avisos" title="Avisos" sub={q.data ? `${q.data.activeCount} ativos · ${q.data.snoozedCount} adiados · última verificação ${fmtDateTime(q.data.lastRunAt)}` : 'Gerados no servidor, mesmo com o navegador fechado.'} />
      <div className="c-split">
        <section>
          {q.isLoading ? <Skeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : active.length === 0 ? (
            <Empty icon={<Check size={18} />} title="Você está em dia">Nenhum aviso ativo neste âmbito.</Empty>
          ) : <div className="c-list">{active.map((n) => <Row key={n.id} n={n} />)}</div>}
          {snoozed.length > 0 && (
            <div className="c-section">
              <div className="c-panel-title"><div className="c-panel-heading"><BellOff size={14} color="var(--sky)" /><h2>Adiados</h2></div></div>
              <div className="c-list">{snoozed.map((n) => <Row key={n.id} n={n} />)}</div>
            </div>
          )}
        </section>
        <aside className="c-card c-pad">
          <div className="c-panel-heading" style={{ marginBottom: 12 }}><Moon size={14} color="var(--violet)" /><h3>Janela de silêncio</h3></div>
          <div className="c-row">
            <Field label="Início"><TimePicker value={quiet.start} onChange={(v) => setQuiet({ ...quiet, start: v })} testId="input-quiet-start" /></Field>
            <Field label="Fim"><TimePicker value={quiet.end} onChange={(v) => setQuiet({ ...quiet, end: v })} testId="input-quiet-end" /></Field>
          </div>
          <div className="c-panel-sub" style={{ margin: '14px 0 8px' }}>Tipos silenciados</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {visibleKinds.map((k) => (
              <Checkbox
                key={k}
                checked={quiet.muted.includes(k)}
                onChange={(checked) => setQuiet({ ...quiet, muted: checked ? [...quiet.muted, k] : quiet.muted.filter((x) => x !== k) })}
                label={kindLabel[k]}
                testId={`checkbox-mute-${k}`}
              />
            ))}
          </div>
          <button
            className="c-primary"
            style={{ marginTop: 16, width: '100%' }}
            disabled={pending || !settings}
            onClick={() => settings && void run({ type: 'noticeSettings.save', scope, expectedVersion: settings.version, quietStart: quiet.start || null, quietEnd: quiet.end || null, mutedKinds: quiet.muted }, 'Preferências de aviso salvas.')}
            data-testid="button-save-notice-settings"
          >
            Salvar preferências
          </button>
          <div className="c-sync">Fuso {q.data?.timezone ?? '—'} · canal: interface</div>
        </aside>
      </div>
    </>
  );
}
