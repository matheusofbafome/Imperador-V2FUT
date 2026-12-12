import { useEffect, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { ArrowRight, Search as SearchIcon } from 'lucide-react';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import type { SearchResponse } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { Empty, ErrorState, PageHead, Skeleton, ToneBadge } from '@/components/kit';

const kindLabel: Record<string, string> = {
  project: 'Projeto',
  task: 'Tarefa',
  followup: 'Acompanhamento',
  subject: 'Matéria',
  curriculum: 'Currículo',
  studyProgram: 'Programa',
  financeObligation: 'Obrigação',
  reference: 'Referência',
};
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
  const q = useV1Query<SearchResponse>(
    term.length >= 2 ? `/api/v1/search?scope=${scope}&q=${encodeURIComponent(term)}` : null,
  );
  const results = (q.data?.results ?? []).filter(
    (r) => !['routine', 'healthFactor', 'healthCheckin'].includes(r.kind),
  );

  return (
    <div className="space-y-5">
      <PageHead
        kicker="Sistema · Busca"
        title="Buscar"
        sub={`Busca isolada no âmbito ${scope === 'pessoal' ? 'Pessoal' : 'Profissional'}.`}
      />

      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Projetos, tarefas, acompanhamentos, matérias, obrigações..."
          className="h-11 pl-10 text-sm"
          aria-label="Buscar registros"
          data-testid="input-search"
        />
      </div>

      {term.length < 2 ? (
        <Empty icon={<SearchIcon className="h-4 w-4" />} title="Digite ao menos dois caracteres">
          Os resultados respeitam o isolamento entre Pessoal e Profissional.
        </Empty>
      ) : q.isLoading ? (
        <Skeleton rows={4} h={56} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : results.length === 0 ? (
        <Empty title="Nada encontrado">Nenhum registro corresponde a "{term}".</Empty>
      ) : (
        <div className="grid gap-2.5">
          {results.map((r) => {
            const to = mapPath(r.path, r.kind, r.id);
            const rowClasses =
              'flex flex-col gap-2.5 rounded-xl border border-border bg-card px-4 py-3.5 transition-colors hover:border-border/80 hover:bg-accent/40 sm:flex-row sm:items-center';
            const body = (
              <>
                <ToneBadge tone="sky" className="w-fit shrink-0">
                  {kindLabel[r.kind] ?? r.kind}
                </ToneBadge>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-sm font-semibold leading-snug text-foreground break-words">
                    {r.title}
                  </div>
                  {r.excerpt ? (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground break-words">
                      {r.excerpt}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                  {r.archived ? <ToneBadge tone="neutral">Arquivado</ToneBadge> : null}
                  {to ? <ArrowRight className="h-4 w-4 text-muted-foreground" /> : null}
                </div>
              </>
            );
            return to ? (
              <Link
                key={`${r.kind}-${r.id}`}
                href={to}
                className={rowClasses}
                data-testid={`link-result-${r.id}`}
              >
                {body}
              </Link>
            ) : (
              <div key={`${r.kind}-${r.id}`} className={rowClasses}>
                {body}
              </div>
            );
          })}
          {q.data?.truncated ? (
            <p className="pt-1 font-mono text-xs text-muted-foreground">
              Resultados truncados. Refine a busca.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
