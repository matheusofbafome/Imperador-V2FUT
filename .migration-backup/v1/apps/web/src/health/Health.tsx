// Item 4 — Saúde (âmbito pessoal): registros voluntários e séries com lacunas explícitas.
// Sem diagnóstico, interpretação ou recomendação. Uma verdade: /api/v1/health.
import { useState, type FormEvent } from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import type { Command, HealthCheckin, HealthMood, HealthSeries } from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  DialogModal,
  Disclosure,
  SelectField,
  TextField,
} from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  EngineGrid,
  SectionHeader,
  StatBlock,
  Surface,
} from '@imperador/interface-engine/primitives';
import { ImperadorChart } from '@imperador/interface-engine/ImperadorChart';
import '@imperador/interface-engine/chart.css';
import { EnvironmentBoundary, EnvironmentNav, useEnvironmentRead } from '../environment-ui';
import { PageTitle } from '../ui';
import { messageOf } from '../api';
import { useApp } from '../state';
import { HealthFactors } from './HealthFactors';
import { HealthBatch } from './HealthBatch';
import './health.css';

const nav = [
  { label: 'Séries', path: '/saude/series' },
  { label: 'Registrar', path: '/saude/registrar' },
  { label: 'Registros', path: '/saude/registros', matches: ['/saude/registros/'] },
  { label: 'Fatores', path: '/saude/fatores' },
  { label: 'Lote', path: '/saude/lote' },
];
const moodLabels: Record<HealthMood, string> = {
  very_low: 'Muito baixo',
  low: 'Baixo',
  neutral: 'Neutro',
  good: 'Bom',
  very_good: 'Muito bom',
};
const NONE = '_none';
const civilLabel = (value: string) => value.split('-').reverse().join('/');
const civilInput = (value: string) => {
  const clean = value.trim();
  return /^\d{2}\/\d{2}\/\d{4}$/.test(clean) ? clean.split('/').reverse().join('-') : clean;
};
import { civilToday } from '../settings/preferences';
const sleepText = (m: number | null) =>
  m === null ? '' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const gap = (value: number | null, unit = '') =>
  value === null ? 'Sem registro' : `${String(value).replace('.', ',')}${unit}`;
const disclaimer =
  'Registros voluntários e descritivos. O Imperador não interpreta, não diagnostica e não recomenda; para questões de saúde, procure um profissional habilitado.';

export function HealthRoutes() {
  const { pathname } = useLocation();
  const { scope } = useApp();
  return (
    <>
      <PageTitle eyebrow="Imperador / Saúde · Pessoal" title="Saúde" description={disclaimer} />
      {scope !== 'pessoal' ? (
        <Surface label="Saúde no âmbito profissional">
          <EmptyState
            title="A Saúde pertence ao âmbito pessoal"
            description="Troque para Pessoal para ver e registrar."
          />
        </Surface>
      ) : (
        <>
          <EnvironmentNav label="Módulos da Saúde" items={nav} path={pathname} />
          <Routes>
            <Route index element={<Navigate to="series" replace />} />
            <Route path="series" element={<Series />} />
            <Route path="registrar" element={<CheckinForm />} />
            <Route path="registros" element={<Checkins />} />
            <Route path="registros/:id" element={<EditCheckin />} />
            <Route path="fatores" element={<HealthFactors />} />
            <Route path="lote" element={<HealthBatch />} />
            <Route path="*" element={<Navigate to="series" replace />} />
          </Routes>
        </>
      )}
    </>
  );
}

type TableRow = { date: string; i: number; gap?: { to: string; count: number } };
/** Linhas da tabela, do mais recente ao mais antigo; com `grouped`, dias seguidos sem registro viram uma linha. */
function tableRows(s: HealthSeries, grouped: boolean): TableRow[] {
  const rows = s.dates.map((date, i) => ({ date, i })).reverse();
  if (!grouped) return rows;
  const recorded = (i: number) =>
    [s.sleepHours, s.energy, s.mood, s.trainingMinutes, s.routinePlanned].some((values) => values[i] !== null);
  const out: TableRow[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (recorded(row.i)) out.push(row);
    else if (last?.gap) last.gap = { to: row.date, count: last.gap.count + 1 };
    else out.push({ ...row, gap: { to: row.date, count: 1 } });
  }
  return out;
}
function Series() {
  const read = useEnvironmentRead<HealthSeries>('/api/v1/health/series?scope=pessoal');
  const s = read.data;
  const labels = s?.dates.map((d) => civilLabel(d).slice(0, 5)) ?? [];
  const known = (values: (number | null)[]) => values.filter((v) => v !== null).length;
  const empty = (...values: (number | null)[][]) => values.every((v) => known(v) === 0);
  const none = <p className="field-help health-empty">Sem registro no período.</p>;
  // G3 (auditoria 55–56): tabela recolhível; por padrão só dias com registro e lacunas agrupadas.
  const [onlyRecorded, setOnlyRecorded] = useState(true);
  return (
    <EnvironmentBoundary data={s} error={read.error} refresh={read.refresh}>
      {s && (
        <div className="health-stack">
          <Surface label="Resumo das séries">
            <SectionHeader
              eyebrow={`Últimos ${s.dates.length} dias · cobertura ${s.dates.length ? Math.round((s.recordedDays / s.dates.length) * 100) : 0}%`}
              title={`${s.recordedDays} de ${s.dates.length} dias com registro`}
              description="Cada ponto é o último valor informado no dia. Dia sem registro aparece como interrupção na linha — nunca como zero."
              actions={
                <Button asChild variant="primary" size="compact">
                  <Link to="/saude/registrar">Registrar hoje</Link>
                </Button>
              }
            />
            {s.recordedDays === 0 ? (
              <EmptyState
                title="Ainda não há registros neste período"
                description="Registrar é voluntário e todos os campos são opcionais. Falta de registro não é zero: as séries aparecem quando houver dias informados."
                action={
                  <Button asChild variant="primary" size="compact">
                    <Link to="/saude/registrar">Registrar hoje</Link>
                  </Button>
                }
              />
            ) : (
            <EngineGrid variant="stats">
              <StatBlock label="Sono" value={`${known(s.sleepHours)} dias`} detail="com registro" />
              <StatBlock label="Energia" value={`${known(s.energy)} dias`} detail="com registro" />
              <StatBlock label="Humor" value={`${known(s.mood)} dias`} detail="com registro" />
              <StatBlock
                label="Treino"
                value={`${known(s.trainingMinutes)} dias`}
                detail="com registro"
              />
            </EngineGrid>
            )}
          </Surface>
          {s.recordedDays > 0 && (
          <div className="health-charts">
            <Surface label="Sono">
              <SectionHeader title="Sono" description="Horas informadas." />
              {empty(s.sleepHours) ? (
                none
              ) : (
                <ImperadorChart
                  labels={labels}
                  unit="h"
                  description="Horas de sono por dia; dias sem registro ficam em branco."
                  series={[{ id: 'sleep', label: 'Sono', values: s.sleepHours, tone: 'accent' }]}
                />
              )}
            </Surface>
            <Surface label="Energia e humor">
              <SectionHeader
                title="Energia e humor"
                description="Escala de 1 a 5, como informada."
              />
              {empty(s.energy, s.mood) ? (
                none
              ) : (
                <ImperadorChart
                  labels={labels}
                  description="Energia e humor de 1 a 5 por dia; dias sem registro ficam em branco."
                  series={[
                    { id: 'energy', label: 'Energia', values: s.energy, tone: 'accent' },
                    { id: 'mood', label: 'Humor', values: s.mood, tone: 'muted' },
                  ]}
                />
              )}
            </Surface>
            <Surface label="Treino">
              <SectionHeader
                title="Treino"
                description="Minutos informados; zero só quando informado."
              />
              {empty(s.trainingMinutes) ? (
                none
              ) : (
                <ImperadorChart
                  labels={labels}
                  unit="min"
                  description="Minutos de treino por dia; dias sem registro ficam em branco."
                  series={[
                    { id: 'training', label: 'Treino', values: s.trainingMinutes, tone: 'accent' },
                  ]}
                />
              )}
            </Surface>
            <Surface label="Rotina">
              <SectionHeader
                title="Hábitos da Rotina"
                description="Feitas e previstas por dia original. Sem sequência nem pontuação."
              />
              {empty(s.routinePlanned) ? (
                none
              ) : (
                <ImperadorChart
                  labels={labels}
                  description="Ocorrências da Rotina feitas e previstas por dia; dias sem nada previsto ficam em branco."
                  series={[
                    { id: 'done', label: 'Feitas', values: s.routineDone, tone: 'accent' },
                    { id: 'planned', label: 'Previstas', values: s.routinePlanned, tone: 'muted' },
                  ]}
                />
              )}
            </Surface>
          </div>
          )}
          {s.recordedDays > 0 && (
          <Surface label="Tabela equivalente">
            <Disclosure label="Ver tabela equivalente (mesmos valores dos gráficos)">
            <CheckboxField
              label="Apenas dias com registro (intervalos sem registro agrupados)"
              checked={onlyRecorded}
              onCheckedChange={(checked) => setOnlyRecorded(checked === true)}
            />
            <DataGrid
              caption="Valores por dia"
              rows={tableRows(s, onlyRecorded)}
              rowKey={(row) => row.date}
              columns={[
                {
                  key: 'date',
                  label: 'Dia',
                  mono: true,
                  render: (row) =>
                    row.gap
                      ? `${civilLabel(row.gap.to)} – ${civilLabel(row.date)} · sem registro (${row.gap.count} dias)`
                      : civilLabel(row.date),
                },
                {
                  key: 'sleep',
                  label: 'Sono',
                  align: 'end',
                  mono: true,
                  render: (row) => gap(s.sleepHours[row.i], ' h'),
                },
                {
                  key: 'energy',
                  label: 'Energia',
                  align: 'end',
                  mono: true,
                  render: (row) => gap(s.energy[row.i]),
                },
                {
                  key: 'mood',
                  label: 'Humor',
                  align: 'end',
                  mono: true,
                  render: (row) => gap(s.mood[row.i]),
                },
                {
                  key: 'training',
                  label: 'Treino',
                  align: 'end',
                  mono: true,
                  render: (row) => gap(s.trainingMinutes[row.i], ' min'),
                },
                {
                  key: 'routine',
                  label: 'Rotina',
                  align: 'end',
                  mono: true,
                  render: (row) =>
                    row.gap || s.routinePlanned[row.i] === null
                      ? '—'
                      : `${s.routineDone[row.i]}/${s.routinePlanned[row.i]}`,
                },
              ]}
            />
            </Disclosure>
          </Surface>
          )}
        </div>
      )}
    </EnvironmentBoundary>
  );
}

function CheckinForm({ checkin }: { checkin?: HealthCheckin }) {
  const navigate = useNavigate();
  const { save, busy, blocked } = useApp();
  const [error, setError] = useState('');
  const [date, setDate] = useState(civilLabel(checkin?.date ?? civilToday()));
  const [sleep, setSleep] = useState(sleepText(checkin?.sleepMinutes ?? null));
  const [energy, setEnergy] = useState(checkin?.energy ? String(checkin.energy) : NONE);
  const [mood, setMood] = useState<string>(checkin?.mood ?? NONE);
  const [training, setTraining] = useState(
    checkin?.trainingMinutes != null ? String(checkin.trainingMinutes) : '',
  );
  const [note, setNote] = useState(checkin?.note ?? '');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    let sleepMinutes: number | null = null;
    if (sleep.trim()) {
      const match = /^(\d{1,2})(?::([0-5]\d))?$/.exec(sleep.trim());
      if (!match) return setError('Sono: use horas e minutos, ex.: 7:07 ou 7:30.');
      sleepMinutes = Number(match[1]) * 60 + Number(match[2] ?? 0);
      if (sleepMinutes > 1440)
        return setError('Sono: no máximo 24 horas (1440 minutos).');
    }
    if (training.trim() && !/^\d+$/.test(training.trim()))
      return setError('Treino: minutos em número inteiro.');
    const input = {
      date: civilInput(date),
      mood: mood === NONE ? null : (mood as HealthMood),
      energy: energy === NONE ? null : Number(energy),
      sleepMinutes,
      trainingMinutes: training.trim() ? Number(training) : null,
      note,
    };
    try {
      await save(
        (checkin
          ? {
              type: 'healthCheckin.update',
              scope: 'pessoal',
              checkinId: checkin.id,
              expectedVersion: checkin.version,
              ...input,
            }
          : { type: 'healthCheckin.create', scope: 'pessoal', ...input }) as Command,
      );
      navigate('/saude/registros');
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  return (
    <Surface label={checkin ? 'Editar registro' : 'Registrar'}>
      <SectionHeader
        title={checkin ? 'Editar registro' : 'Registrar'}
        description="Tudo é opcional; preencha só o que quiser acompanhar. Campo vazio fica como “sem registro”."
      />
      <form className="record-form" onSubmit={(event) => void submit(event)}>
        <div className="task-plan-row health-row">
          <label>
            Data
            <TextField
              value={date}
              placeholder="dd/mm/aaaa"
              maxLength={10}
              required
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label>
            Sono (h:mm)
            <TextField
              value={sleep}
              placeholder="7:30"
              maxLength={5}
              onChange={(event) => setSleep(event.target.value)}
            />
          </label>
          <label>
            Energia (1 a 5)
            <SelectField
              aria-label="Energia"
              value={energy}
              options={[
                { value: NONE, label: 'Não informar' },
                ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) })),
              ]}
              onValueChange={setEnergy}
            />
          </label>
          <label>
            Humor
            <SelectField
              aria-label="Humor"
              value={mood}
              options={[
                { value: NONE, label: 'Não informar' },
                ...(Object.keys(moodLabels) as HealthMood[]).map((m) => ({
                  value: m,
                  label: moodLabels[m],
                })),
              ]}
              onValueChange={setMood}
            />
          </label>
        </div>
        <Disclosure
          label="Mais opções"
          defaultOpen={Boolean(checkin?.trainingMinutes != null || checkin?.note)}
        >
          <label>
            Treino (min)
            <TextField
              value={training}
              inputMode="numeric"
              maxLength={4}
              onChange={(event) => setTraining(event.target.value)}
            />
          </label>
          <label>
            Nota (até 1000 caracteres)
            <TextField
              value={note}
              maxLength={1000}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
        </Disclosure>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <Button
            type="submit"
            variant="primary"
            disabled={blocked(
              checkin
                ? { type: 'healthCheckin.update', scope: 'pessoal', checkinId: checkin.id }
                : { type: 'healthCheckin.create', scope: 'pessoal' },
            )}
          >
            {checkin ? 'Salvar registro' : 'Registrar'}
          </Button>
        </div>
      </form>
    </Surface>
  );
}
function EditCheckin() {
  const { id } = useParams();
  const read = useEnvironmentRead<HealthCheckin>(`/api/v1/health/checkins/${id}?scope=pessoal`);
  return (
    <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
      {read.data && <CheckinForm key={read.data.version} checkin={read.data} />}
    </EnvironmentBoundary>
  );
}
function Checkins() {
  const read = useEnvironmentRead<HealthCheckin[]>('/api/v1/health/checkins?scope=pessoal');
  const { save, busy, blocked } = useApp();
  const [removing, setRemoving] = useState<HealthCheckin | null>(null);
  const [error, setError] = useState('');
  return (
    <Surface label="Registros">
      <SectionHeader
        title="Registros dos últimos 14 dias"
        description="Vários registros no mesmo dia são permitidos; a série usa o último valor de cada campo."
      />
      <EnvironmentBoundary data={read.data} error={read.error} refresh={read.refresh}>
        {read.data && read.data.length === 0 ? (
          <EmptyState
            title="Nenhum registro"
            description="Registre quando quiser; não há meta nem cobrança."
          />
        ) : (
          <DataGrid
            caption="Registros"
            rows={read.data ?? []}
            rowKey={(row) => row.id}
            columns={[
              {
                key: 'date',
                label: 'Dia',
                mono: true,
                render: (row) => (
                  <Link to={`/saude/registros/${row.id}`}>{civilLabel(row.date)}</Link>
                ),
              },
              {
                key: 'sleep',
                label: 'Sono',
                align: 'end',
                mono: true,
                render: (row) => (row.sleepMinutes === null ? '—' : sleepText(row.sleepMinutes)),
              },
              {
                key: 'energy',
                label: 'Energia',
                align: 'end',
                mono: true,
                render: (row) => (row.energy === null ? '—' : String(row.energy)),
              },
              {
                key: 'mood',
                label: 'Humor',
                render: (row) => (row.mood ? moodLabels[row.mood] : '—'),
              },
              {
                key: 'training',
                label: 'Treino',
                align: 'end',
                mono: true,
                render: (row) =>
                  row.trainingMinutes === null ? '—' : `${row.trainingMinutes} min`,
              },
              {
                key: 'actions',
                label: 'Ações',
                render: (row) => (
                  <Button size="compact" variant="text" onClick={() => setRemoving(row)}>
                    Remover
                  </Button>
                ),
              },
            ]}
          />
        )}
      </EnvironmentBoundary>
      <DialogModal
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remover registro"
        description="Ele sai da série; o dia volta a aparecer como sem registro."
      >
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <Button
            variant="primary"
            disabled={blocked({
              type: 'healthCheckin.delete',
              scope: 'pessoal',
              checkinId: removing?.id ?? '',
            })}
            onClick={async () => {
              if (!removing) return;
              try {
                await save({
                  type: 'healthCheckin.delete',
                  scope: 'pessoal',
                  checkinId: removing.id,
                  expectedVersion: removing.version,
                });
                setRemoving(null);
                setError('');
              } catch (cause) {
                setError(messageOf(cause));
              }
            }}
          >
            Remover
          </Button>
        </div>
      </DialogModal>
    </Surface>
  );
}
