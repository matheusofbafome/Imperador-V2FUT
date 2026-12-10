import { Button } from '@imperador/interface-engine/controls';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import type {
  OnboardingState,
  OnboardingActionRequest,
  OnboardingActionResult,
} from '@imperador/contracts';
import { Surface, SectionHeader } from '@imperador/interface-engine/primitives';
import { AtenaGuide } from '@imperador/interface-engine/AtenaGuide';
import '@imperador/interface-engine/guide.css';
import { useApp } from '../state';
import { messageOf, request, RequestError } from '../api';
import { tourTargets, type TourTargetId } from '../tour-targets';
import { useTourAnchor } from './targets';

const pendingKey = 'imperador.v1.guide.pending';
interface Pending {
  ownerId: string;
  body: OnboardingActionRequest;
}
function readPending(): Pending | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(pendingKey) || 'null') as Pending | null;
    return p?.body?.operationId && p.ownerId ? p : null;
  } catch {
    return null;
  }
}
function persist(p: Pending | null) {
  try {
    if (p) sessionStorage.setItem(pendingKey, JSON.stringify(p));
    else sessionStorage.removeItem(pendingKey);
  } catch {
    /* The same operation remains in memory. */
  }
}
function destination(guide: OnboardingState) {
  return guide.progressOperationId
    ? '/'
    : guide.taskId
      ? `/tarefas/${guide.taskId}`
      : guide.projectId
        ? `/projetos/${guide.projectId}`
        : '/';
}
interface TourContext {
  guide: OnboardingState | null;
  loading: boolean;
  busy: boolean;
  error: string;
  pending: Pending | null;
  visible: boolean;
  review: number | null;
  setReview(step: number | null): void;
  refresh(): Promise<void>;
  act(action: OnboardingActionRequest['action']): Promise<OnboardingState | null>;
  retry(): Promise<void>;
  pause(): void;
  launch(): void;
}
const Context = createContext<TourContext | null>(null);
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { scope, session, state, setGuideRunId } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [guide, setGuide] = useState<OnboardingState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Pending | null>(readPending);
  const [suppressed, setSuppressed] = useState(() =>
    ['pause', 'defer', 'finish'].includes(readPending()?.body.action || ''),
  );
  const [review, setReview] = useState<number | null>(null);
  const generation = useRef(0);
  const identity = useRef({ scope, ownerId: session?.owner.id });
  identity.current = { scope, ownerId: session?.owner.id };
  const busyRef = useRef(false);
  const pauseRequested = useRef(false);
  const guideRef = useRef(guide);
  guideRef.current = guide;
  const visible = !suppressed && (review !== null || guide?.status === 'in_progress');
  const refresh = useCallback(async () => {
    if (!session) return;
    const token = ++generation.current;
    const next = await request<OnboardingState>(`/api/onboarding?scope=${scope}`);
    if (token === generation.current) {
      setGuide(next);
      setLoading(false);
      setError('');
    }
  }, [scope, session?.owner.id]);
  useEffect(() => {
    pauseRequested.current = false;
    setGuide(null);
    setLoading(true);
    setError('');
    setReview(null);
    setSuppressed(['pause', 'defer', 'finish'].includes(readPending()?.body.action || ''));
    if (session)
      void refresh().catch((error) => {
        setError(messageOf(error));
        setLoading(false);
      });
    return () => {
      generation.current++;
    };
  }, [scope, session?.owner.id, refresh]);
  useEffect(() => {
    if (session && state) void refresh().catch(() => undefined);
  }, [state?.revision, session?.owner.id, refresh]);
  useEffect(() => {
    const focus = () => {
      void refresh().catch(() => undefined);
    };
    window.addEventListener('focus', focus);
    return () => window.removeEventListener('focus', focus);
  }, [refresh]);
  useEffect(() => {
    const expected = guide?.projectId;
    const path = location.pathname;
    const inside =
      path === '/' ||
      path === '/projetos/novo' ||
      path === `/projetos/${expected}` ||
      (path === '/tarefas/nova' &&
        new URLSearchParams(location.search).get('projeto') === expected) ||
      path === `/tarefas/${guide?.taskId}`;
    setGuideRunId(
      visible &&
        review === null &&
        guide?.status === 'in_progress' &&
        guide.scope === scope &&
        inside
        ? guide.id
        : null,
    );
    return () => setGuideRunId(null);
  }, [
    guide?.id,
    guide?.status,
    guide?.projectId,
    guide?.taskId,
    visible,
    review,
    location.pathname,
    location.search,
    setGuideRunId,
    scope,
  ]);
  async function send(value: Pending) {
    if (!session || value.ownerId !== session.owner.id) {
      setError('Este pedido do guia pertence a outro banco local. Reabra o banco original.');
      return null;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const current = await request<typeof session>('/api/session');
      if (current.owner.id !== value.ownerId) throw new Error('O proprietário do banco mudou.');
      const result = await request<OnboardingActionResult>('/api/onboarding/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': current.csrfToken },
        body: JSON.stringify(value.body),
      });
      persist(null);
      setPending(null);
      if (identity.current.scope !== value.body.scope || identity.current.ownerId !== value.ownerId)
        return result.state;
      setGuide(result.state);
      if (
        value.body.action === 'pause' ||
        value.body.action === 'defer' ||
        value.body.action === 'finish'
      )
        setSuppressed(true);
      else if (!pauseRequested.current) setSuppressed(false);
      return result.state;
    } catch (error) {
      if (
        error instanceof RequestError &&
        error.status < 500 &&
        ![401, 403, 408].includes(error.status)
      ) {
        persist(null);
        setPending(null);
        await refresh().catch(() => undefined);
        setError(messageOf(error));
      } else
        setError(
          'A mudança do guia ainda não foi confirmada. Sua execução normal continua disponível; confira a mesma operação abaixo.',
        );
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function act(action: OnboardingActionRequest['action']) {
    const current = guideRef.current;
    if (!current || !session || busyRef.current || pending) return null;
    const value: Pending = {
      ownerId: session.owner.id,
      body: {
        operationId: crypto.randomUUID(),
        scope,
        expectedRevision: current.revision,
        action,
        ...(action === 'finish' ? { observedWorkspaceRevision: state?.revision } : {}),
      },
    };
    persist(value);
    setPending(value);
    return send(value);
  }
  function pause() {
    pauseRequested.current = true;
    setSuppressed(true);
    setReview(null);
    setGuideRunId(null);
    if (guide?.status === 'in_progress') void act('pause');
  }
  function launch() {
    pauseRequested.current = false;
    if (!guide) {
      void refresh().catch((error) => setError(messageOf(error)));
      return;
    }
    if (guide.status === 'completed') {
      setReview(1);
      setSuppressed(false);
      navigate('/');
      return;
    }
    if (guide.status === 'not_started') {
      setSuppressed(false);
      navigate('/');
      void act('start');
      return;
    }
    void act('resume').then((next) => {
      if (next) {
        setSuppressed(false);
        const fillingCurrentStep =
          (!next.projectId && location.pathname === '/projetos/novo') ||
          (!next.taskId &&
            location.pathname === '/tarefas/nova' &&
            new URLSearchParams(location.search).get('projeto') === next.projectId);
        if (!fillingCurrentStep && location.pathname !== destination(next))
          navigate(destination(next));
      }
    });
  }
  useEffect(() => {
    if (pauseRequested.current && guide?.status === 'in_progress' && !busy && !pending) {
      void act('pause');
    }
  }, [guide?.status, busy, pending]);
  return (
    <Context.Provider
      value={{
        guide,
        loading,
        busy,
        error,
        pending,
        visible,
        review,
        setReview,
        refresh,
        act,
        pause,
        launch,
        retry: async () => {
          if (pending) await send(pending);
          else await refresh().catch((error) => setError(messageOf(error)));
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useOnboarding() {
  const context = useContext(Context);
  if (!context) throw new Error('OnboardingProvider ausente.');
  return context;
}
export function GuideLauncher() {
  const tour = useOnboarding();
  return (
    <Button
      type="button"
      variant="text"
      size="compact"
      data-testid="atena-guide-launcher"
      onClick={tour.launch}
      disabled={tour.loading || tour.busy || Boolean(tour.pending)}
      aria-label={tour.guide?.status === 'completed' ? 'Reiniciar guia da Atena' : 'Guia da Atena'}
    >
      <Sparkles size={16} strokeWidth={1.5} aria-hidden />
      <span>Guia da Atena</span>
    </Button>
  );
}
export function GuideContent() {
  const tour = useOnboarding();
  const { state, scope, busy: saving } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [focused, setFocused] = useState<TourTargetId | null>(null);
  const [probe, setProbe] = useState(0);
  useEffect(() => {
    setFocused(null);
  }, [location.pathname]);
  useEffect(() => {
    const listener = (event: FocusEvent) => {
      const id = (event.target as HTMLElement)?.getAttribute('data-tour-id');
      if (Object.values(tourTargets).includes(id as TourTargetId)) setFocused(id as TourTargetId);
    };
    document.addEventListener('focusin', listener);
    return () => document.removeEventListener('focusin', listener);
  }, []);
  const guide = tour.guide;
  const projectNameAnchor = useTourAnchor(tourTargets.projectName);
  const projectCriteriaAnchor = useTourAnchor(tourTargets.projectCriteria);
  const projectReviewAnchor = useTourAnchor(tourTargets.projectReview);
  const projectPreparationAnchor = useTourAnchor(tourTargets.projectPreparation);
  const home = location.pathname === '/';
  let step = 1;
  let targetId: TourTargetId = tourTargets.createProject;
  let title = 'Bem-vindo ao Imperador';
  let description =
    'Cada ambiente tem suas próprias funções. Comece pelo botão Criar projeto: vamos transformar um objetivo seu em uma ação concreta.';
  let nextPath: string | null = null;
  let actionLabel = 'Continuar o percurso';
  let finish = false;
  if (guide?.projectId) {
    step = 3;
    targetId = tourTargets.createLinkedTask;
    title = 'Agora, uma primeira ação';
    description =
      'Seu projeto foi salvo. Use Criar tarefa para dar a ele um próximo passo possível.';
    nextPath = `/projetos/${guide.projectId}`;
    if (location.pathname === '/tarefas/nova') {
      targetId = tourTargets.taskTitle;
      title = 'Uma tarefa ligada ao objetivo';
      description =
        'Escreva a ação, defina o prazo e mantenha o projeto do guia selecionado. Só avançaremos depois da confirmação do salvamento.';
      nextPath = null;
      if (
        [tourTargets.taskTitle, tourTargets.taskProject, tourTargets.taskSubmit].includes(
          focused as never,
        )
      )
        targetId = focused!;
    } else if (location.pathname === nextPath) nextPath = null;
  } else if (location.pathname === '/projetos/novo') {
    step = 2;
    targetId = tourTargets.projectName;
    title = 'Dê forma ao seu objetivo';
    description =
      'Escolha um nome e descreva o resultado esperado. Use Continuar para revisar antes de criar.';
    if (projectCriteriaAnchor) {
      targetId = tourTargets.projectCriteria;
      title = 'Organize o que já sabe';
      description =
        'Defina critério, situação e horizonte se fizer sentido. Continuar abre a revisão; ainda não salva o projeto.';
    } else if (projectPreparationAnchor) {
      targetId = tourTargets.projectPreparation;
      title = 'Prepare o que este projeto precisa';
      description =
        'Estas etapas seguem suas escolhas. Vincule registros e prepare ações sem salvar partes separadas; Continuar preserva o rascunho até a revisão final.';
    } else if (projectReviewAnchor) {
      targetId = tourTargets.projectReview;
      title = 'Revise e confirme';
      description =
        'Confira o conteúdo e use Salvar projeto. A primeira tarefa preparada no conjunto será reconhecida após o recibo, sem criar outra.';
    }
    if (
      (projectNameAnchor &&
        [tourTargets.projectName, tourTargets.projectOutcome, tourTargets.projectNext].includes(
          focused as never,
        )) ||
      (projectCriteriaAnchor &&
        [tourTargets.projectCriteria, tourTargets.projectNext].includes(focused as never)) ||
      (projectReviewAnchor &&
        [tourTargets.projectReview, tourTargets.projectSubmit].includes(focused as never)) ||
      (projectPreparationAnchor &&
        [tourTargets.projectPreparation, tourTargets.projectNext].includes(focused as never))
    )
      targetId = focused!;
  } else if (!home) nextPath = '/';
  if (guide?.taskId) {
    step = 4;
    targetId = tourTargets.progressNote;
    title = 'Registre o que aconteceu';
    description =
      'Avance de verdade antes de registrar. Um progresso parcial é suficiente; conclua somente se terminou a tarefa. Você também pode pausar e voltar depois.';
    nextPath = location.pathname === `/tarefas/${guide.taskId}` ? null : `/tarefas/${guide.taskId}`;
    if (
      [tourTargets.progressNote, tourTargets.progressSubmit, tourTargets.completeTask].includes(
        focused as never,
      )
    )
      targetId = focused!;
  }
  if (guide?.progressOperationId) {
    step = 4;
    targetId = tourTargets.dashboardProgress;
    title = 'Veja o que já ganhou forma';
    description =
      'Seu registro foi confirmado. No painel abaixo, projeto, tarefas e histórico se conectam. Encerrar este guia não conclui o projeto.';
    nextPath = home ? null : '/';
    actionLabel = 'Ver resultado na Home';
    finish = home;
  }
  if (tour.review !== null && guide) {
    step = tour.review;
    finish = step === 4 && home;
    description =
      'Este é o mesmo percurso, com os registros que você já criou. Rever o guia não duplica projetos, tarefas nem conclusões.';
    if (step === 1) {
      targetId = tourTargets.createProject;
      title = 'Rever a estrutura';
      nextPath = guide.projectId ? `/projetos/${guide.projectId}` : '/';
      actionLabel = 'Rever meu projeto';
    }
    if (step === 2) {
      targetId = tourTargets.createLinkedTask;
      title = 'Seu projeto continua aqui';
      nextPath = guide.taskId ? `/tarefas/${guide.taskId}` : '/';
      actionLabel = 'Rever minha tarefa';
    }
    if (step === 3) {
      targetId = tourTargets.taskHistory;
      title = 'Execução e histórico';
      nextPath = '/';
      actionLabel = 'Ver resultado na Home';
    }
    if (step === 4) {
      targetId = tourTargets.dashboardProgress;
      title = 'O ciclo está conectado';
      nextPath = home ? null : '/';
    }
  }
  const target = useTourAnchor(targetId);
  const anchor = tour.review !== null ? target : nextPath ? null : target;
  const missingRecord =
    guide &&
    state &&
    ((guide.projectId && !state.projects.some((p) => p.id === guide.projectId)) ||
      (guide.taskId && !state.tasks.some((t) => t.id === guide.taskId)));
  useEffect(() => {
    if (!tour.visible || (!tour.error && !tour.pending && !missingRecord)) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"], [role="listbox"]')
      )
        return;
      event.preventDefault();
      tour.pause();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [tour.visible, tour.error, tour.pending, missingRecord, tour.pause]);
  useEffect(() => {
    if (tour.visible && anchor && targetId === tourTargets.dashboardProgress)
      anchor.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [tour.visible, targetId, anchor, probe]);
  if (!state) return null;
  if (tour.error || tour.pending)
    return (
      <section className="guide-feedback" aria-label="Situação do guia">
        <p role="status">
          {tour.error ||
            (tour.busy
              ? 'Confirmando o estado do guia…'
              : 'Há uma mudança do guia sem confirmação. Confira a mesma operação para retomar.')}
        </p>
        <Button
          variant="text"
          disabled={tour.busy}
          onClick={() => {
            void tour.retry();
          }}
        >
          Conferir guia
        </Button>
        <Button variant="text" onClick={tour.pause}>
          Pausar nesta tela
        </Button>
      </section>
    );
  if (!guide || guide.scope !== scope) return null;
  if (guide.status === 'not_started' && !guide.invitationDismissed && home && !tour.visible)
    return (
      <div className="guide-welcome">
        <Surface tone="muted">
          <SectionHeader
            eyebrow="Atena · Boas-vindas"
            title="Vamos começar com algo seu?"
            description="Eu acompanho você pelos controles reais: um projeto, uma tarefa e o primeiro registro de progresso."
            actions={
              <>
                <Button variant="primary" data-tour-id="atena.guide.start" onClick={tour.launch}>
                  Começar com a Atena
                </Button>
                <Button
                  variant="text"
                  onClick={() => {
                    void tour.act('defer');
                  }}
                >
                  Agora não
                </Button>
              </>
            }
          />
        </Surface>
      </div>
    );
  if (!tour.visible) return null;
  if (missingRecord)
    return (
      <section className="guide-feedback" role="status">
        <p>
          Um registro deste percurso foi removido ou mudou de contexto. O guia não vai recriá-lo
          automaticamente.
        </p>
        <Button variant="secondary" onClick={tour.pause}>
          Pausar guia
        </Button>
      </section>
    );
  return (
    <AtenaGuide
      target={anchor}
      presentation={
        location.pathname === '/projetos/novo' || location.pathname.startsWith('/tarefas/')
          ? 'dock'
          : 'auto'
      }
      title={nextPath && tour.review === null ? 'Retome este passo' : title}
      description={
        nextPath && tour.review === null
          ? 'Seu progresso está preservado. Volte à tela deste passo para continuar.'
          : description
      }
      step={step}
      onPause={tour.pause}
      onRetry={() => {
        setProbe(probe + 1);
        void tour.refresh().catch(() => undefined);
      }}
    >
      {saving && <p role="status">Aguardando confirmação do salvamento…</p>}
      {nextPath && (
        <Button
          variant="primary"
          disabled={tour.busy}
          onClick={() => {
            if (tour.review !== null) tour.setReview(Math.min(4, tour.review + 1));
            navigate(nextPath!);
          }}
        >
          {actionLabel}
        </Button>
      )}
      {finish && (
        <Button
          variant="primary"
          data-tour-id="atena.guide.finish"
          disabled={
            tour.busy || saving || !anchor || state.revision < guide.requiredWorkspaceRevision
          }
          onClick={() => {
            if (tour.review !== null) {
              tour.setReview(null);
              tour.pause();
            } else void tour.act('finish');
          }}
        >
          {tour.review !== null ? 'Encerrar revisão' : 'Concluir guia'}
        </Button>
      )}
    </AtenaGuide>
  );
}
