import { lazy, Suspense, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { Redirect, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { Skeleton } from '@workspace/imperador-design-system/components/ui/skeleton';
import { Toaster } from '@workspace/imperador-design-system/components/ui/sonner';
import { TooltipProvider } from '@workspace/imperador-design-system/components/ui/tooltip';
import { ErrorBoundary } from '@/components/error-boundary';
import { Shell } from '@/components/shell';
import { V1Provider } from '@/lib/v1-context';
import { lazyRoute } from '@/lib/route-loaders';
import NotFound from '@/pages/not-found';
const Treatments = lazyRoute('/tratamento');
const General = lazyRoute('/geral');
const ProjectDevelopment = lazy(() => import('@/pages/project-development'));
const Home = lazyRoute('/');
const Projects = lazyRoute('/projetos');
const Tasks = lazyRoute('/tarefas');
const Calendar = lazyRoute('/calendario');
const Studies = lazyRoute('/estudos');
const Finance = lazyRoute('/financeiro');
const Focus = lazyRoute('/foco');
const Atena = lazyRoute('/atena');
const Notices = lazyRoute('/avisos');
const ActivityPageView = lazyRoute('/atividade');
const Search = lazyRoute('/buscar');
const Settings = lazyRoute('/configuracoes');

function PageFallback() {
  const [location] = useLocation();
  const path = location.split('?')[0];

  if (path === '/') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando Início"
        className="space-y-6 p-1"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 flex-1 gap-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-8 w-64 max-w-full" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-9 w-40" />
            <Skeleton className="h-9 w-28" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="grid gap-3 rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-3 w-36 max-w-full" />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-6">
            <Skeleton className="h-44 w-full rounded-xl" />
            <div className="grid gap-3 rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-5 w-40" />
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-12 w-full" />
              ))}
            </div>
          </div>
          <div className="grid gap-4">
            <Skeleton className="h-48 w-full rounded-xl" />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (path === '/tarefas') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando Tarefas"
        className="space-y-5 p-1"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 flex-1 gap-2">
            <Skeleton className="h-3 w-36" />
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-9 w-28" />
          </div>
        </div>

        <div className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-muted/40 p-1">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-8 w-36" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 min-w-[180px] flex-1" />
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-32" />
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg border border-border bg-muted/40 p-1">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-7 w-20" />
          ))}
        </div>

        <div className="grid gap-2">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <Skeleton className="h-4 w-4 shrink-0 rounded-sm" />
              <div className="grid min-w-0 flex-1 gap-2">
                <Skeleton className="h-4 w-2/3 max-w-72" />
                <Skeleton className="h-3 w-1/2 max-w-56" />
              </div>
              <Skeleton className="hidden h-6 w-20 sm:block" />
              <Skeleton className="hidden h-6 w-24 sm:block" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (path === '/financeiro') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando Financeiro"
        className="space-y-5 p-1"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 flex-1 gap-2">
            <Skeleton className="h-3 w-44" />
            <Skeleton className="h-8 w-52" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-24" />
            <Skeleton className="h-9 w-28" />
            <Skeleton className="h-9 w-32" />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
          <div className="grid w-36 gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-9 w-full" />
          </div>
          <div className="grid w-52 gap-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-9 w-full" />
          </div>
          <Skeleton className="mb-1.5 h-4 min-w-[220px] flex-1" />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="grid gap-3 rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-7 w-32 max-w-full" />
              <Skeleton className="h-3 w-36 max-w-full" />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/40 p-1">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-8 w-28" />
        </div>

        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
          <div className="grid min-w-0 gap-3">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-8 w-48" />
            </div>
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
                <div className="grid min-w-0 flex-1 gap-2">
                  <Skeleton className="h-4 w-2/3 max-w-72" />
                  <Skeleton className="h-3 w-1/2 max-w-56" />
                </div>
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-5 w-20" />
              </div>
            ))}
          </div>
          <div className="grid gap-4">
            <Skeleton className="h-48 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (path === '/calendario') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando Calendário"
        className="space-y-5 p-1"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 flex-1 gap-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-8 w-52" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <Skeleton className="h-9 w-40" />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex gap-1 rounded-lg border border-border bg-muted/40 p-1">
            <Skeleton className="h-7 w-14" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-7 w-14" />
            <Skeleton className="h-7 w-16" />
          </div>
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-8 w-32" />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
        </div>
        <div className="overflow-x-auto rounded-xl border border-border bg-card p-3">
          <div className="min-w-[740px]">
            <div className="mb-2 grid grid-cols-7 gap-2">
              {Array.from({ length: 7 }, (_, index) => (
                <Skeleton key={index} className="h-5" />
              ))}
            </div>
            <div className="grid grid-cols-7 gap-2">
              {Array.from({ length: 35 }, (_, index) => (
                <Skeleton key={index} className="h-24 rounded-lg" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (path === '/estudos') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando Estudos"
        className="space-y-5 p-1"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 flex-1 gap-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-9 w-40" />
            <Skeleton className="h-9 w-44" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="grid gap-3 rounded-xl border border-border bg-card p-5">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-7 w-24" />
              <Skeleton className="h-3 w-full" />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/40 p-1">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-8 w-32" />
          ))}
        </div>
        <div className="grid gap-3 rounded-xl border border-border bg-card p-5">
          <Skeleton className="h-5 w-44" />
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (path === '/foco') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando Foco e Lazer"
        className="space-y-5 p-1"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 flex-1 gap-2">
            <Skeleton className="h-3 w-44" />
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          <Skeleton className="h-9 w-32" />
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/40 p-1">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-9 w-28" />
          ))}
        </div>
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="grid min-h-[380px] place-items-center rounded-xl border border-border bg-card p-6">
            <div className="grid justify-items-center gap-5">
              <Skeleton className="h-[260px] w-[260px] rounded-full" />
              <div className="flex gap-2">
                <Skeleton className="h-10 w-28" />
                <Skeleton className="h-10 w-28" />
              </div>
            </div>
          </div>
          <div className="grid gap-4">
            <Skeleton className="h-40 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (path === '/configuracoes') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando Configurações"
        className="space-y-6 p-1"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 flex-1 gap-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
          <Skeleton className="h-9 w-48" />
        </div>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          {Array.from({ length: 2 }, (_, index) => (
            <div key={index} className="grid gap-4 rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-6 w-24" />
              </div>
              {Array.from({ length: 4 }, (_, row) => (
                <div key={row} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Skeleton className="h-9" />
                  <Skeleton className="h-9" />
                </div>
              ))}
              <Skeleton className="h-9 w-32 justify-self-end" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" aria-label="Carregando" className="grid gap-4 p-1">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-4 w-1/2" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-56 w-full" />
    </div>
  );
}

function Router() {
  return (
    <Shell>
      <RoutedErrorBoundary>
        <Suspense fallback={<PageFallback />}>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/geral" component={General} />
          <Route path="/projetos" component={Projects} />
          <Route path="/projetos/:id/desenvolvimento" component={ProjectDevelopment} />
          <Route path="/tarefas" component={Tasks} />
          <Route path="/tratamento" component={Treatments} />
          <Route path="/calendario" component={Calendar} />
          <Route path="/estudos" component={Studies} />
          <Route path="/financeiro" component={Finance} />
          <Route path="/foco" component={Focus} />
          <Route path="/atena" component={Atena} />
          <Route path="/avisos" component={Notices} />
          <Route path="/atividade" component={ActivityPageView} />
          <Route path="/buscar" component={Search} />
          <Route path="/configuracoes" component={Settings} />
          <Route path="/cockpit">{() => <Redirect to="/" />}</Route>
          <Route path="/cockpit/*">{(params) => <Redirect to={`/${params['*'] ?? ''}`} />}</Route>
          <Route component={NotFound} />
        </Switch>
        </Suspense>
      </RoutedErrorBoundary>
    </Shell>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: true, retry: 1 } },
  }));
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      storageKey="imperador.theme"
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={250}>
          <Toaster position="bottom-right" duration={3600} richColors />
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <V1Provider>
              <Router />
            </V1Provider>
          </WouterRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
