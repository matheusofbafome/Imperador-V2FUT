import { useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleHelp, ArrowUpRight } from 'lucide-react';
import { Button, DialogModal, SelectField } from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { PageTitle } from '../ui';
import { useOnboarding } from '../onboarding/Onboarding';
import { guidance, topicForPath, type GuidanceTopic } from './guidance';
import { AtenaChat } from './AtenaChat';

function GuidanceContent({ topic }: { topic: GuidanceTopic }) {
  const content = guidance[topic];
  return (
    <div className="guidance-content">
      <p>{content.introduction}</p>
      <ol className="guidance-steps">
        {content.steps.map((step) => (
          <li key={step.title}>
            <strong>{step.title}</strong>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
      <p className="guidance-note">{content.note}</p>
    </div>
  );
}

export function ContextHelp() {
  const { pathname } = useLocation();
  const { pending } = useApp();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const topic = pending ? 'recovery' : topicForPath(pathname);
  return (
    <>
      <Button
        ref={trigger}
        variant="text"
        size="compact"
        aria-label="Ajuda da Atena"
        data-testid="atena-context-help"
        onClick={() => setOpen(true)}
      >
        <CircleHelp size={16} strokeWidth={1.5} aria-hidden />
        <span>Ajuda</span>
      </Button>
      <DialogModal
        open={open}
        onOpenChange={setOpen}
        returnFocusRef={trigger}
        title={guidance[topic].title}
        description="Atena · Orientação local sobre esta tela"
      >
        <GuidanceContent topic={topic} />
        <div className="actions">
          <Button variant="primary" onClick={() => setOpen(false)}>
            Voltar ao que eu estava fazendo
          </Button>
        </div>
      </DialogModal>
    </>
  );
}

export function Atena() {
  const [topic, setTopic] = useState<GuidanceTopic>('overview');
  const { state, pending } = useApp();
  const tour = useOnboarding();
  const projects = state!.projects;
  const tasks = state!.tasks;
  const next =
    projects.length === 0
      ? {
          title: 'Seu primeiro objetivo',
          text: 'Comece descrevendo um projeto. Depois, escolha uma primeira ação.',
          path: '/projetos/novo',
          action: 'Criar projeto',
        }
      : tasks.length === 0
        ? {
            title: 'Do objetivo à ação',
            text: 'Você já tem um projeto salvo. Escolha nele uma tarefa que ajude a alcançar o resultado.',
            path: '/projetos',
            action: 'Ver meus projetos',
          }
        : {
            title: 'Retome de onde parou',
            text: 'Consulte suas tarefas, escolha o próximo passo e registre os avanços que realizar.',
            path: '/tarefas',
            action: 'Ver minhas tarefas',
          };
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Atena"
        title="Atena"
        description="Converse sobre o âmbito ativo e receba propostas para confirmar. Sem IA configurada, ela responde em modo local, determinístico."
      />
      <div className="assistance-layout atena-layout">
        <div className="assistance-main atena-conversation">
          <AtenaChat />
        </div>
        <div className="assistance-aside">
        <Surface label="Orientação da Atena">
          <label className="compact-field" htmlFor="guidance-topic">
            Assunto
            <SelectField
              id="guidance-topic"
              value={topic}
              size="compact"
              onValueChange={(value) => setTopic(value as GuidanceTopic)}
              options={Object.entries(guidance).map(([value, content]) => ({
                value,
                label: content.label,
              }))}
            />
          </label>
          <div className="guidance-heading">
            <SectionHeader eyebrow="Orientação local" title={guidance[topic].title} />
          </div>
          <GuidanceContent topic={topic} />
        </Surface>
          <Surface tone="muted">
            <SectionHeader
              title={pending ? 'Um salvamento precisa de conferência' : next.title}
              description={
                pending
                  ? 'Use a recuperação acima para conferir o pedido original. Você pode continuar consultando seus registros.'
                  : next.text
              }
            />
            {!pending && (
              <Button asChild variant="secondary">
                <Link to={next.path}>
                  {next.action}
                  <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden />
                </Link>
              </Button>
            )}
          </Surface>
          <Surface>
            <SectionHeader
              title="Aprenda fazendo"
              description="O guia usa os campos reais do Imperador. Você pode pausar e retomar sem duplicar seus registros."
            />
            <Button
              variant="text"
              onClick={tour.launch}
              disabled={tour.loading || tour.busy || Boolean(tour.pending)}
            >
              {tour.guide?.status === 'completed' ? 'Rever meu percurso' : 'Abrir percurso guiado'}
            </Button>
          </Surface>
          <Link className="record-link" to="/configuracoes/agentes" data-testid="atena-settings-link">
            Configurações / Agentes
            <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden />
          </Link>
          <Link className="record-link" to="/atividade">
            Consultar atividade
            <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden />
          </Link>
        </div>
      </div>
    </>
  );
}
