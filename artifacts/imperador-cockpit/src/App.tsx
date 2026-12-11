import Treatments from '@/pages/treatments';
import General from '@/pages/general';
import ProjectDevelopment from '@/pages/project-development';
import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { Redirect, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { Toaster } from '@workspace/imperador-design-system/components/ui/sonner';
import { TooltipProvider } from '@workspace/imperador-design-system/components/ui/tooltip';
import { ErrorBoundary } from '@/components/error-boundary';
import { Shell } from '@/components/shell';
import { V1Provider } from '@/lib/v1-context';
import NotFound from '@/pages/not-found';
import Home from '@/pages/home';
import Projects from '@/pages/projects';
import Tasks from '@/pages/tasks';
import Calendar from '@/pages/calendar';
import Studies from '@/pages/studies';
import Finance from '@/pages/finance';
import Focus from '@/pages/focus';
import Atena from '@/pages/atena';
import Notices from '@/pages/notices';
import ActivityPageView from '@/pages/activity';
import Search from '@/pages/search';
import Settings from '@/pages/settings';

function Router() {
  return (
    <Shell>
      <RoutedErrorBoundary>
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
