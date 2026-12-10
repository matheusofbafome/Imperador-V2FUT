// G2 — Configurações: índice, Geral (perfil, fuso, privacidade, canais) e Dados (exportação verificável).
// Gravação pelo comando settings.update (recibo idempotente, origem auditada). Agentes/Segurança só são linkados.
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AtenaSettings, ExportFile, HealthExportField } from '@imperador/contracts';
import { HEALTH_EXPORT_FIELDS, inspectExport, isValidTimeZone } from '@imperador/domain';
import { Button, CheckboxField, SwitchField, TextField } from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { messageOf, request } from '../api';
import { useApp } from '../state';
import { PageTitle, useDraftGuard } from '../ui';
import { DataState } from '../states/DataState';
import { loadOwnerSettings, useOwnerSettings, useOwnerSettingsSync } from './preferences';
import '../states/states.css';

const sections = [
  { to: '/configuracoes/geral', title: 'Geral', description: 'Nome de exibição, fuso horário, privacidade e canais de aviso.' },
  { to: '/configuracoes/descanso-e-capacidade', title: 'Descanso e capacidade', description: 'Dias de descanso, janelas do dia e reserva de trabalho.' },
  { to: '/configuracoes/agentes', title: 'Agentes', description: 'Acesso do Dot e ajustes da Atena (o que ela pode usar e o teto mensal).' },
  { to: '/configuracoes/seguranca', title: 'Segurança', description: 'Sessão, senha e segundo fator no modo hospedado.' },
  { to: '/configuracoes/dados', title: 'Dados e exportação', description: 'Baixar seus dados por âmbito com manifesto verificável; exportação seletiva da Saúde.' },
];

export function SettingsIndex() {
  return (
    <>
      <PageTitle eyebrow="Imperador / Configurações" title="Configurações" description="Uma seção por vez. Nada muda antes de você salvar a seção." />
      <Surface>
        <ul className="g2-list">
          {sections.map((section) => (
            <li key={section.to}>
              <Link to={section.to}>{section.title}</Link>
              <span className="g2-meta">{section.description}</span>
            </li>
          ))}
        </ul>
      </Surface>
    </>
  );
}

const back = (
  <Button asChild variant="text">
    <Link to="/configuracoes">Voltar às Configurações</Link>
  </Button>
);

export function GeneralSettings() {
  const { scope, session, state, save, busy } = useApp();
  useOwnerSettingsSync(scope, Boolean(session), state?.revision);
  const settings = useOwnerSettings();
  const [draft, setDraft] = useState<{ displayName: string; timeZone: string; hideFinanceValues: boolean } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [atena, setAtena] = useState<AtenaSettings | null | 'error'>(null);
  const guard = useDraftGuard(dirty);
  useEffect(() => {
    if (settings && !dirty) setDraft({ displayName: settings.displayName, timeZone: settings.timeZone, hideFinanceValues: settings.hideFinanceValues });
  }, [settings, dirty]);
  useEffect(() => {
    void request<AtenaSettings>('/api/atena/settings').then(setAtena, () => setAtena('error'));
  }, []);
  if (!settings || !draft)
    return (
      <>
        <PageTitle eyebrow="Imperador / Configurações" title="Geral" actions={back} />
        <Surface>
          <DataState kind="loading" subject="as configurações" />
        </Surface>
      </>
    );
  const change = (next: Partial<typeof draft>) => {
    setDraft({ ...draft, ...next });
    setDirty(true);
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || !settings) return;
    setError('');
    if (!isValidTimeZone(draft.timeZone.trim())) {
      setError('Fuso horário: use um nome IANA válido, como Europe/Madrid ou America/Sao_Paulo.');
      return;
    }
    try {
      const result = await save({
        type: 'settings.update',
        scope,
        expectedVersion: settings.version,
        displayName: draft.displayName.trim(),
        timeZone: draft.timeZone.trim(),
        hideFinanceValues: draft.hideFinanceValues,
      });
      if (result) {
        guard.release();
        setDirty(false);
        await loadOwnerSettings(scope);
      }
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  const example = (() => {
    try {
      return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeStyle: 'short', timeZone: draft.timeZone.trim() }).format(new Date());
    } catch {
      return 'fuso inválido';
    }
  })();
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Configurações"
        title="Geral"
        description={settings.version === 0 ? 'Ainda não salvo: os valores abaixo são os padrões em uso.' : 'Valores salvos. Alterações valem a partir do salvamento.'}
        actions={back}
      />
      <Surface>
        <form className="record-form" data-dirty={dirty || undefined} onSubmit={(event) => void submit(event)}>
          <SectionHeader title="Perfil" />
          <label>
            Nome de exibição
            <TextField value={draft.displayName} maxLength={80} placeholder={settings.ownerName} onChange={(event) => change({ displayName: event.target.value })} />
          </label>
          <p className="field-help">Vazio usa o nome do proprietário ({settings.ownerName || 'não informado'}).</p>
          <SectionHeader title="Tempo" description="Usado para apresentar datas e horários. Datas de dia inteiro não mudam com o fuso." />
          <label>
            Fuso horário (IANA)
            <TextField value={draft.timeZone} maxLength={64} required onChange={(event) => change({ timeZone: event.target.value })} />
          </label>
          <p className="field-help">Agora neste fuso: {example}. O fuso do planejamento (capacidade e descanso) é ajustado em Descanso e capacidade.</p>
          <SectionHeader title="Privacidade" />
          <SwitchField
            label="Ocultar valores financeiros em telas compartilhadas"
            checked={draft.hideFinanceValues}
            onCheckedChange={(checked) => change({ hideFinanceValues: checked })}
          />
          <p className="field-help">Afeta só a apresentação; nenhum valor ou cálculo é alterado.</p>
          <p className="field-help" role="note">
            O que a Atena pode usar é definido em <Link to="/configuracoes/agentes">Agentes</Link>
            {atena === null
              ? ' (consultando…).'
              : atena === 'error'
                ? ' (não foi possível consultar agora).'
                : atena.enabled
                  ? ': respostas geradas ativadas, sempre só com o âmbito atual e sem Saúde/Financeiro no Profissional.'
                  : ': respostas geradas desligadas (só orientação local).'}
          </p>
          <SectionHeader title="Canais de aviso" />
          <ul className="g2-list">
            <li>
              <strong>Na interface</strong>
              <span className="g2-meta">Ativo · avisos aparecem dentro do Imperador.</span>
            </li>
            <li>
              <strong>E-mail</strong>
              <span className="g2-meta">Futuro · desligado; nenhum envio é feito.</span>
            </li>
            <li>
              <strong>Notificação push</strong>
              <span className="g2-meta">Futuro · desligado; nenhuma permissão do navegador é pedida.</span>
            </li>
          </ul>
          {error && <p role="alert">{error}</p>}
          <div className="form-actions">
            <Button type="submit" variant="primary" disabled={busy || !dirty}>
              Salvar seção Geral
            </Button>
          </div>
        </form>
      </Surface>
      {guard.confirmLeave}
    </>
  );
}

const healthLabels: Record<HealthExportField, string> = {
  mood: 'Humor',
  energy: 'Energia',
  sleepMinutes: 'Sono',
  trainingMinutes: 'Treino',
  note: 'Anotação',
  factors: 'Fatores do dia',
};
async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
/** Download gerado no navegador a partir da resposta: o servidor não grava arquivo nenhum. */
function download(file: ExportFile, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function verified(file: ExportFile) {
  const { problems, canonical, declared } = inspectExport(file);
  if (declared && (await sha256Hex(canonical)) !== declared) problems.push('SHA-256 divergente.');
  return problems;
}

export function DataExport() {
  const { scope } = useApp();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [fields, setFields] = useState<HealthExportField[]>([]);
  async function run(path: string, name: string) {
    setBusy(true);
    setError('');
    setResult('');
    try {
      const file = await request<ExportFile>(path, undefined, 60_000);
      const problems = await verified(file);
      if (problems.length) throw new Error(`O arquivo recebido não passou na conferência: ${problems.join(' ')}`);
      download(file, name);
      setResult(
        `Exportação conferida: ${file.manifest.total} registros em ${Object.keys(file.manifest.counts).length} tabelas, SHA-256 ${file.manifest.sha256.slice(0, 12)}…`,
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }
  const stamp = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Configurações"
        title="Dados e exportação"
        description="Baixe seus dados em JSON com manifesto (contagens por tabela, SHA-256, versão do esquema e data). Segredos, sessões e credenciais nunca entram."
        actions={back}
      />
      <Surface>
        <SectionHeader title={`Âmbito ${scope === 'pessoal' ? 'Pessoal' : 'Profissional'}`} description="Somente o âmbito atual. Troque o contexto no topo para exportar o outro." />
        <div className="actions">
          <Button variant="primary" disabled={busy} onClick={() => void run(`/api/v1/export?scope=${scope}`, `imperador-${scope}-${stamp}.json`)}>
            Baixar exportação do âmbito
          </Button>
        </div>
      </Surface>
      {scope === 'pessoal' && (
        <Surface>
          <SectionHeader title="Saúde — exportação seletiva" description="Escolha o período e os campos. Dias sem registro continuam ausentes, nunca viram zero." />
          <div className="g2-row">
            <label>
              Início (AAAA-MM-DD)
              <TextField value={from} maxLength={10} onChange={(event) => setFrom(event.target.value.trim())} />
            </label>
            <label>
              Fim (AAAA-MM-DD)
              <TextField value={to} maxLength={10} onChange={(event) => setTo(event.target.value.trim())} />
            </label>
          </div>
          <div className="g2-row">
            {HEALTH_EXPORT_FIELDS.map((field) => (
              <CheckboxField
                key={field}
                label={healthLabels[field]}
                checked={fields.includes(field)}
                onCheckedChange={(checked) => setFields(checked === true ? [...fields, field] : fields.filter((item) => item !== field))}
              />
            ))}
          </div>
          <div className="actions">
            <Button
              variant="secondary"
              disabled={busy || !from || !to || fields.length === 0}
              onClick={() =>
                void run(`/api/v1/export/health?scope=pessoal&from=${from}&to=${to}&fields=${fields.join(',')}`, `imperador-saude-${from}-${to}.json`)
              }
            >
              Baixar seleção da Saúde
            </Button>
          </div>
        </Surface>
      )}
      {busy && <DataState kind="loading" subject="a exportação" title="Preparando e conferindo a exportação…" />}
      {result && <p role="status">{result}</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
