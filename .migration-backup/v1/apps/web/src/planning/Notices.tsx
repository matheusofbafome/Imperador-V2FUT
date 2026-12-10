// G1 — caixa de avisos (gerados no servidor com o navegador fechado) e contador discreto do topo.
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import type { Notice, NoticeKind, NoticeList } from '@imperador/contracts';
import { noticeKindLabels, noticeKinds, parseNoticeSettings } from '@imperador/domain';
import { Button, SwitchField, TabGroup, TextField } from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { messageOf, request } from '../api';
import { PageTitle } from '../ui';
import { useApp } from '../state';
import { civilLabel } from './shared';
import './planning.css';

type Filter = 'active' | 'snoozed' | 'dismissed';
const POLL_MS = 60_000;

/** Relê a caixa a cada minuto (o servidor gera avisos sozinho) e quando o espaço muda. */
function useNotices(status: Filter) {
  const { state, scope } = useApp();
  const [data, setData] = useState<NoticeList | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), POLL_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    void request<NoticeList>(`/api/v1/notices?scope=${scope}&status=${status}`, { signal: abort.signal })
      .then((value) => {
        setData(value);
        setError('');
      })
      .catch((cause) => {
        if (!abort.signal.aborted) setError(messageOf(cause));
      });
    return () => abort.abort();
  }, [scope, status, state?.revision, tick]);
  return { data, error };
}

const stamp = (iso: string, timezone: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

export function NoticeCounter() {
  const { data } = useNotices('active');
  const count = data?.activeCount ?? 0;
  return (
    <Button asChild variant="text" size="compact">
      <Link to="/avisos" className="notice-counter" aria-label={count ? `Avisos: ${count} ativos` : 'Avisos: nenhum ativo'}>
        <Bell size={16} strokeWidth={1.5} aria-hidden />
        {count > 0 && <span className="notice-badge">{count > 99 ? '99+' : count}</span>}
      </Link>
    </Button>
  );
}

export function NoticesPage() {
  const [filter, setFilter] = useState<Filter>('active');
  const { data, error } = useNotices(filter);
  const { save, blocked } = useApp();
  const lock = (notice: Notice) => blocked({ type: 'notice.snooze', scope: notice.scope, id: notice.id });
  async function act(notice: Notice, hours: number | null) {
    if (hours === null)
      await save({ type: 'notice.dismiss', scope: notice.scope, id: notice.id, expectedVersion: notice.version }, undefined, { quiet: true });
    else
      await save(
        {
          type: 'notice.snooze',
          scope: notice.scope,
          id: notice.id,
          expectedVersion: notice.version,
          until: new Date(Date.now() + hours * 3_600_000).toISOString(),
        },
        undefined,
        { quiet: true },
      );
  }
  const empty = {
    active: ['Nenhum aviso ativo', 'Quando um prazo, marco, título ou rotina pedir atenção, o aviso aparece aqui, mesmo que o navegador esteja fechado.'],
    snoozed: ['Nenhum aviso adiado', 'Avisos adiados voltam sozinhos na data e hora escolhidas.'],
    dismissed: ['Nenhum aviso dispensado', 'Avisos dispensados ficam registrados aqui e não voltam a ser gerados.'],
  }[filter];
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Avisos"
        title="Avisos"
        description="Gerados pelo servidor enquanto ele está aberto, no fuso da sua rotina, respeitando descanso e silêncio. Nada é enviado por e-mail ou celular."
      />
      <TabGroup<Filter>
        label="Situação dos avisos"
        value={filter}
        options={[
          { value: 'active', label: data && filter === 'active' ? `Ativos (${data.activeCount})` : 'Ativos' },
          { value: 'snoozed', label: 'Adiados' },
          { value: 'dismissed', label: 'Dispensados' },
        ]}
        onValueChange={setFilter}
      >
        <Surface label="Caixa de avisos">
          {error && <p role="alert">{error}</p>}
          {!data && !error ? (
            <Skeleton />
          ) : data ? (
            <>
              <p className="field-help">
                {data.lastRunAt
                  ? `Última verificação do servidor: ${stamp(data.lastRunAt, data.timezone)} (${data.timezone}).`
                  : 'O servidor ainda não fez a primeira verificação de avisos neste banco.'}
              </p>
              {data.items.length === 0 ? (
                <EmptyState title={empty[0]} description={empty[1]} />
              ) : (
                <ul className="notice-list">
                  {data.items.map((notice) => (
                    <li key={notice.id} className="notice-item" data-kind={notice.kind}>
                      <div className="notice-text">
                        <span className="calendar-kind">{noticeKindLabels[notice.kind]}</span>
                        <strong>{notice.title}</strong>
                        <span>{notice.body}</span>
                        <span className="field-help">
                          {civilLabel(notice.occurrenceDate)}
                          {notice.snoozedUntil && notice.status === 'active'
                            ? ` · adiado até ${stamp(notice.snoozedUntil, data.timezone)}`
                            : ''}
                        </span>
                      </div>
                      <div className="actions">
                        <Button asChild size="compact">
                          <Link to={notice.link}>Abrir</Link>
                        </Button>
                        {notice.status === 'active' && (
                          <>
                            <Button size="compact" disabled={lock(notice)} onClick={() => void act(notice, 1)}>
                              Adiar 1 h
                            </Button>
                            <Button size="compact" disabled={lock(notice)} onClick={() => void act(notice, 24)}>
                              Adiar 1 dia
                            </Button>
                            <Button size="compact" variant="text" disabled={lock(notice)} onClick={() => void act(notice, null)}>
                              Dispensar
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </Surface>
      </TabGroup>
      {data && <NoticePreferences list={data} />}
    </>
  );
}

function NoticePreferences({ list }: { list: NoticeList }) {
  const { save, blocked, scope } = useApp();
  const stored = list.settings;
  const [quietStart, setQuietStart] = useState(stored.settings.quietStart ?? '');
  const [quietEnd, setQuietEnd] = useState(stored.settings.quietEnd ?? '');
  const [muted, setMuted] = useState<NoticeKind[]>(stored.settings.mutedKinds);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setQuietStart(stored.settings.quietStart ?? '');
    setQuietEnd(stored.settings.quietEnd ?? '');
    setMuted(stored.settings.mutedKinds);
  }, [stored.version, stored.settings.quietStart, stored.settings.quietEnd, stored.settings.mutedKinds]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSaved(false);
    try {
      const settings = parseNoticeSettings({
        quietStart: quietStart.trim() || null,
        quietEnd: quietEnd.trim() || null,
        mutedKinds: muted,
      });
      const result = await save({ type: 'noticeSettings.save', scope, expectedVersion: stored.version, ...settings }, undefined, { quiet: true });
      if (result) setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error && !('status' in cause) ? cause.message : messageOf(cause));
    }
  }
  return (
    <Surface label="Preferências de avisos">
      <form className="record-form" onSubmit={(event) => void submit(event)}>
        <SectionHeader
          title="Preferências deste âmbito"
          description="Durante a janela de silêncio nenhum aviso é gerado; ele surge na primeira verificação depois dela. Tipos silenciados não geram nem exibem avisos."
        />
        <div className="task-plan-row">
          <label>
            Silêncio — início
            <TextField value={quietStart} placeholder="hh:mm" maxLength={5} onChange={(event) => setQuietStart(event.target.value)} />
          </label>
          <label>
            Silêncio — fim
            <TextField value={quietEnd} placeholder="hh:mm" maxLength={5} onChange={(event) => setQuietEnd(event.target.value)} />
          </label>
        </div>
        <div className="notice-kinds">
          {noticeKinds.map((kind) => (
            <SwitchField
              key={kind}
              label={`Silenciar: ${noticeKindLabels[kind]}`}
              checked={muted.includes(kind)}
              onCheckedChange={(checked) => setMuted(checked ? [...muted, kind] : muted.filter((item) => item !== kind))}
            />
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status" className="field-help">Preferências de avisos salvas.</p>}
        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={blocked({ type: 'noticeSettings.save', scope })}>
            Salvar preferências de avisos
          </Button>
        </div>
      </form>
    </Surface>
  );
}
