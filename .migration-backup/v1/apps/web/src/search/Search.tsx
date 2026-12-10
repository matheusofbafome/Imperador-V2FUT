// G2 — Buscar: consulta única por âmbito (projetos, tarefas, acompanhamentos, Biblioteca, Estudos, Rotina e,
// só no Pessoal, Financeiro e Saúde). O termo fica na URL (?q=) para o "voltar" preservar o recorte.
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { SearchResponse, SearchResultKind } from '@imperador/contracts';
import { Button, TextField } from '@imperador/interface-engine/controls';
import { Surface } from '@imperador/interface-engine/primitives';
import { messageOf, request } from '../api';
import { useApp } from '../state';
import { PageTitle } from '../ui';
import { DataState } from '../states/DataState';
import '../states/states.css';

export const searchKindLabels: Record<SearchResultKind, string> = {
  project: 'Projeto',
  task: 'Tarefa',
  followup: 'Acompanhamento',
  reference: 'Biblioteca',
  subject: 'Matéria',
  curriculum: 'Currículo',
  studyProgram: 'Programa de prática',
  routine: 'Rotina',
  financeObligation: 'Título financeiro',
  healthFactor: 'Fator de saúde',
  healthCheckin: 'Registro de saúde',
};

export function Search() {
  const { scope } = useApp();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [draft, setDraft] = useState(q);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setDraft(q), [q]);
  useEffect(() => {
    setData(null);
    setError('');
    if (q.trim().length < 2) return;
    const abort = new AbortController();
    void request<SearchResponse>(`/api/v1/search?scope=${scope}&q=${encodeURIComponent(q.trim())}`, { signal: abort.signal })
      .then(setData)
      .catch((cause) => {
        if (!abort.signal.aborted) setError(messageOf(cause));
      });
    return () => abort.abort();
  }, [q, scope, attempt]);
  function submit(event: FormEvent) {
    event.preventDefault();
    setParams(draft.trim() ? { q: draft.trim() } : {});
  }
  const from = `${location.pathname}${location.search}`;
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Buscar"
        title="Buscar"
        description={`Somente no âmbito ${scope === 'pessoal' ? 'Pessoal' : 'Profissional'}.${scope === 'profissional' ? ' Saúde e Financeiro não existem aqui.' : ''}`}
      />
      <Surface>
        <form className="g2-row" role="search" onSubmit={submit}>
          <label>
            Termo
            <TextField type="search" value={draft} maxLength={120} autoFocus onChange={(event) => setDraft(event.target.value)} />
          </label>
          <Button type="submit" variant="primary">
            Buscar
          </Button>
        </form>
      </Surface>
      <Surface>
        {q.trim().length < 2 ? (
          <p className="field-help">Digite pelo menos 2 caracteres. A busca é literal, no título e nos textos principais.</p>
        ) : error ? (
          <DataState kind="error" subject="os resultados" error={error} onRetry={() => setAttempt((n) => n + 1)} />
        ) : !data ? (
          <DataState kind="loading" subject="os resultados" title="Buscando…" />
        ) : data.results.length === 0 ? (
          <DataState kind="filtered-empty" subject="registros" title={`Nada encontrado para “${data.query}”`} description="Confira a grafia ou tente outro termo. Nenhum outro âmbito foi consultado." />
        ) : (
          <>
            <p className="g2-meta" role="status">
              {data.results.length} resultado{data.results.length === 1 ? '' : 's'}
              {data.truncated ? ' (lista limitada; refine o termo)' : ''}
            </p>
            <ul className="g2-list">
              {data.results.map((item) => (
                <li key={`${item.kind}:${item.id}`}>
                  <Link to={item.path} state={{ from, fromLabel: 'Voltar à busca' }}>
                    {item.title}
                  </Link>
                  <span className="g2-meta">
                    {searchKindLabels[item.kind]}
                    {item.archived ? ' · arquivado/encerrado' : ''}
                  </span>
                  {item.excerpt && <span>{item.excerpt}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Surface>
    </>
  );
}
