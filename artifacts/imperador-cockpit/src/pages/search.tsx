import { useEffect, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { ArrowRight, Search as SearchIcon } from 'lucide-react';
import type { SearchResponse } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { Empty, ErrorState, PageHead, Skeleton } from '@/components/kit';

const kindLabel: Record<string, string> = { project: 'Projeto', task: 'Tarefa', followup: 'Acompanhamento', subject: 'Matéria', curriculum: 'Currículo', studyProgram: 'Programa', financeObligation: 'Obrigação', reference: 'Referência' };
const blocked = ['/conhecimento', '/biblioteca', '/rotina', '/saude'];

function mapPath(path: string, kind: string, id: string) {
  if (kind === 'project') return `/projetos?id=${id}`;
  if (kind === 'task') return `/tarefas?id=${encodeURIComponent(id)}`;
  if (kind === 'followup') return '/tarefas?view=followups';
  if (kind === 'financeObligation') return '/financeiro';
  if (kind === 'subject' || kind === 'curriculum' || kind === 'studyProgram') return '/estudos';
  return blocked.some((b) => path.startsWith(b)) ? null : path;
}

export default function Search() {
  const { scope } = useV1();
  const initial = new URLSearchParams(useSearch()).get('q') ?? '';
  const [text, setText] = useState(initial);
  const [term, setTerm] = useState(initial);
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(text.trim()), 280);
    return () => window.clearTimeout(t);
  }, [text]);
  const q = useV1Query<SearchResponse>(term.length >= 2 ? `/api/v1/search?scope=${scope}&q=${encodeURIComponent(term)}` : null);
  const results = (q.data?.results ?? []).filter((r) => !['routine', 'healthFactor', 'healthCheckin'].includes(r.kind));

  return (
    <>
      <PageHead kicker="Sistema · Busca" title="Buscar" sub={`Busca isolada no âmbito ${scope === 'pessoal' ? 'Pessoal' : 'Profissional'}.`} />
      <div className="c-search" style={{ minHeight: 46, marginBottom: 16 }}>
        <SearchIcon size={16} />
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Projetos, tarefas, acompanhamentos, matérias, obrigações..." style={{ fontSize: 15 }} data-testid="input-search" />
      </div>
      {term.length < 2 ? (
        <Empty icon={<SearchIcon size={18} />} title="Digite ao menos dois caracteres">Os resultados respeitam o isolamento entre Pessoal e Profissional.</Empty>
      ) : q.isLoading ? <Skeleton rows={4} h={48} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : results.length === 0 ? (
        <Empty title="Nada encontrado">Nenhum registro corresponde a "{term}".</Empty>
      ) : (
        <div className="c-list">
          {results.map((r) => {
            const to = mapPath(r.path, r.kind, r.id);
            const body = (
              <>
                <span className="c-tag" data-tone="sky">{kindLabel[r.kind] ?? r.kind}</span>
                <div className="c-item-main"><div className="c-item-title">{r.title}</div><div className="c-item-sub">{r.excerpt}</div></div>
                {r.archived && <span className="c-tag">Arquivado</span>}
                {to && <ArrowRight size={14} color="var(--quiet)" />}
              </>
            );
            return to ? (
              <Link key={`${r.kind}-${r.id}`} href={to} className="c-item" data-testid={`link-result-${r.id}`}>{body}</Link>
            ) : (
              <div key={`${r.kind}-${r.id}`} className="c-item">{body}</div>
            );
          })}
          {q.data?.truncated && <div className="c-sync">Resultados truncados. Refine a busca.</div>}
        </div>
      )}
    </>
  );
}
