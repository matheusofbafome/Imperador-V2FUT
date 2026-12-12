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
