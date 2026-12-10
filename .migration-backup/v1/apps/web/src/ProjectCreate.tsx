import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  DomainError,
  parseProjectCreateDetails,
  parseProjectPreparationDraft,
  text,
} from '@imperador/domain';
import type {
  ProjectCreateDetails,
  ProjectPreparationDraft,
  ProjectPreparationPreview,
} from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf, request } from './api';
import { PageTitle, useDraftGuard } from './ui';
import { useTourRefs } from './onboarding/targets';
import { useOnboarding } from './onboarding/Onboarding';
import { tourTargets } from './tour-targets';
import { initialProjectDetails, ProjectOrganizationFields } from './ProjectOrganizationFields';
import { projectStateLabels, projectTargetLabel } from './ProjectLifecycle';
import { PreparationRelations, PreparationStructure } from './ProjectPreparationStructure';
import { PreparationSubjects, PreparationReferences } from './ProjectPreparationResources';
import { PreparationActions } from './ProjectPreparationActions';
import { ProjectPreparationReview } from './ProjectPreparationReview';
import { ProjectPreparationVersions } from './ProjectPreparationVersions';
import {
  choiceLabels,
  choiceOrder,
  emptyPreparation,
  initialChoices,
  initialPreparedProgram,
  initialPreparedTask,
  preparationStepLabels,
  selectedPreparation,
  type PreparationChoice,
  type PreparationContent,
  type PreparationStep,
} from './ProjectPreparationState';

type Step = PreparationStep;
const stepLabels = preparationStepLabels;
const titles: Record<Step, string> = {
  objective: 'Qual resultado você quer alcançar?',
  organization: 'Como esse projeto começa?',
  review: 'Confira antes de criar',
  relations: 'O que se conecta a este projeto?',
  structure: 'Como o trabalho se organiza?',
  studies: 'O que você quer aprender?',
  actions: 'Quais são os próximos passos?',
  references: 'Que contexto vale guardar?',
};
const descriptions: Partial<Record<Step, string>> = {
  objective: 'Dê um nome e descreva o resultado esperado.',
  organization: 'Defina o que já sabe. Os detalhes podem ser ajustados depois.',
  review: 'O projeto será salvo com as informações abaixo.',
  relations: 'Conecte objetivos sem duplicar seus registros.',
  structure: 'Prepare etapas e entregas verificáveis.',
  studies: 'Escolha matérias e preserve seus históricos.',
  actions: 'Ações datadas, práticas e acompanhamentos.',
  references: 'Fontes e contexto ligados aos mesmos registros.',
};

export function ProjectCreate() {
  const { scope, state, session, save, busy, pending, blocked } = useApp();
  const onboarding = useOnboarding();
  const recovery = pending?.request.command;
  const preparedRecovery = recovery?.type === 'project.prepare' ? recovery : null;
  const initial =
    preparedRecovery?.draft.project ?? (recovery?.type === 'project.create' ? recovery : null);
  const [name, setName] = useState(initial?.name ?? '');
  const [outcome, setOutcome] = useState(initial?.outcome ?? '');
  const [details, setDetails] = useState<ProjectCreateDetails>(
    () => initial?.details ?? initialProjectDetails(),
  );
  const [organize, setOrganize] = useState(initial ? Boolean(initial.details) : true);
  const [extraChoices, setExtraChoices] = useState(() => initialChoices(preparedRecovery?.draft));
  const choices = { ...extraChoices, organization: organize };
  const [content, setContent] = useState<PreparationContent>(() => {
    if (!preparedRecovery) return emptyPreparation();
    const { project: _project, ...items } = preparedRecovery.draft;
    return items;
  });
  const [wasPrepared] = useState(Boolean(preparedRecovery));
  const rich =
    wasPrepared || choiceOrder.some((choice) => choice !== 'organization' && choices[choice]);
  const selected = selectedPreparation(content, choices);
  const draft: ProjectPreparationDraft = {
    project: { name, outcome, ...(organize ? { details } : {}) },
    ...selected,
  };
  const fingerprint = JSON.stringify(draft);
  const [reviewed, setReviewed] = useState<{
    value: ProjectPreparationPreview;
    draft: ProjectPreparationDraft;
    fingerprint: string;
  } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const [step, setStep] = useState<Step>(initial ? 'review' : 'objective');
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const tourRef = useTourRefs();
  const navigate = useNavigate();
  const dirty = Boolean(
    name ||
    outcome ||
    rich ||
    !organize ||
    JSON.stringify(details) !== JSON.stringify(initialProjectDetails()),
  );
  const { release, confirmLeave } = useDraftGuard(dirty);
  const steps: Step[] = ['objective', ...choiceOrder.filter((choice) => choices[choice]), 'review'];
  const index = steps.indexOf(step);
  const locked = blocked({ type: 'project.prepare', scope });
  const effectiveDetails = organize ? details : initialProjectDetails();
  const stale = Boolean(
    reviewed &&
    (reviewed.fingerprint !== fingerprint || reviewed.value.revision !== state!.revision),
  );
  const canConfirm =
    !rich ||
    Boolean(
      reviewed &&
      !stale &&
      !reviewed.value.conflicts.length &&
      reviewed.value.warnings.every((warning) => acknowledged.includes(warning.id)),
    );

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const target =
      step === 'objective'
        ? '#project-name'
        : step === 'organization'
          ? '#project-criteria'
          : step === 'review'
            ? '#project-review'
            : '#project-preparation-section';
    formRef.current?.querySelector<HTMLElement>(target)?.focus();
  }, [step]);
  useEffect(() => {
    if (invalid === 'preparation')
      formRef.current?.querySelector<HTMLElement>('#project-create-error')?.focus();
  }, [invalid, error]);

  function go(next: Step) {
    controller.current?.abort();
    setReviewing(false);
    setError('');
    setInvalid('');
    setStep(next);
  }
  function validateObjective() {
    let field = 'project-name';
    try {
      text(name, 'Nome do projeto', 120, true);
      field = 'project-outcome';
      text(outcome, 'Resultado esperado', 2000, false);
      return true;
    } catch (reason) {
      setError(messageOf(reason));
      setInvalid(field);
      formRef.current?.querySelector<HTMLElement>(`#${field}`)?.focus();
      return false;
    }
  }
  function validateOrganization() {
    try {
      parseProjectCreateDetails(details);
      return true;
    } catch (reason) {
      setError(messageOf(reason));
      setInvalid('project-target');
      formRef.current?.querySelector<HTMLElement>('#project-target')?.focus();
      return false;
    }
  }
  function choose(choice: PreparationChoice, active: boolean) {
    if (
      !active &&
      choice === 'studies' &&
      (content.studyPrograms.length || content.tasks.some((task) => task.subjectRef))
    ) {
      setError(
        'Há práticas vinculadas a matérias. Revise as primeiras ações antes de retirar Estudos.',
      );
      return;
    }
    if (
      !active &&
      choice === 'structure' &&
      (content.studyPrograms.some((program) => program.stageRef) ||
        content.tasks.some((task) => task.stageRef))
    ) {
      setError('Há ações vinculadas a etapas. Revise esses vínculos antes de retirar a estrutura.');
      return;
    }
    setExtraChoices((previous) => ({ ...previous, [choice]: active }));
    setReviewed(null);
    setAcknowledged([]);
    setError('');
  }
  function validateAdvanced(current: Step) {
    try {
      const partial: ProjectPreparationDraft = { project: draft.project, ...emptyPreparation() };
      if (current === 'relations') partial.relations = selected.relations;
      if (current === 'structure')
        Object.assign(partial, {
          stages: selected.stages,
          milestones: selected.milestones,
          template: selected.template,
        });
      if (current === 'studies') partial.subjects = selected.subjects;
      if (current === 'actions')
        Object.assign(partial, {
          stages: selected.stages,
          milestones: selected.milestones,
          template: selected.template,
          subjects: selected.subjects,
          tasks: selected.tasks,
          followups: selected.followups,
          studyPrograms: selected.studyPrograms,
        });
      parseProjectPreparationDraft(current === 'references' ? draft : partial, scope);
      return true;
    } catch (reason) {
      setError(messageOf(reason));
      setInvalid('preparation');
      return false;
    }
  }
  async function review() {
    if (!session) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setError('');
    setInvalid('');
    setReviewed(null);
    setAcknowledged([]);
    try {
      const parsed = parseProjectPreparationDraft(draft, scope);
      setStep('review');
      setReviewing(true);
      const value = await request<ProjectPreparationPreview>(
        `/api/v1/projects/preview?scope=${scope}`,
        {
          method: 'POST',
          signal: abort.signal,
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
          body: JSON.stringify({ draft: parsed }),
        },
      );
      if (!abort.signal.aborted) setReviewed({ value, draft: parsed, fingerprint });
    } catch (reason) {
      if (!abort.signal.aborted) {
        setError(messageOf(reason));
        setInvalid('preparation');
      }
    } finally {
      if (!abort.signal.aborted) setReviewing(false);
    }
  }
  function preparePractice(subjectRef: string, recurring: boolean) {
    if (!validateAdvanced('studies')) return;
    setExtraChoices((previous) => ({ ...previous, actions: true }));
    setContent((previous) =>
      recurring
        ? {
            ...previous,
            studyPrograms: [...previous.studyPrograms, initialPreparedProgram(subjectRef)],
          }
        : { ...previous, tasks: [...previous.tasks, { ...initialPreparedTask(), subjectRef }] },
    );
    go('actions');
  }
  /** Fluidez: só o nome basta. Pula a revisão quando não há preparo avançado nem etapa extra. */
  async function createNow() {
    if (locked || reviewing) return;
    setError('');
    setInvalid('');
    if (validateObjective()) await confirmSave(true);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked || reviewing) return;
    setError('');
    setInvalid('');
    if (step !== 'review') {
      const valid =
        step === 'objective'
          ? validateObjective()
          : step === 'organization'
            ? validateOrganization()
            : validateAdvanced(step);
      if (!valid) return;
      const next = steps[index + 1];
      if (next === 'review' && rich) await review();
      else go(next);
      return;
    }
    await confirmSave();
  }
  // Only the final confirmation (or the direct "Criar projeto" with only the name) creates a command.
  async function confirmSave(nameOnly = false) {
    setError('');
    try {
      if (!canConfirm)
        throw new DomainError(
          'VALIDATION_ERROR',
          'Atualize e confira a revisão antes de salvar o conjunto.',
        );
      const result = await save(
        rich && reviewed
          ? {
              type: 'project.prepare',
              scope,
              draft: reviewed.draft,
              review: {
                revision: reviewed.value.revision,
                draftHash: reviewed.value.draftHash,
                reviewDay: reviewed.value.reviewDay,
                acknowledgedWarningIds: acknowledged,
              },
            }
          : {
              type: 'project.create',
              scope,
              name,
              outcome,
              ...(organize && !nameOnly ? { details } : {}),
            },
      );
      if (result) {
        release();
        const taskId = result.receipt.preparation?.firstTaskId;
        navigate(
          onboarding.guide?.status === 'in_progress' && taskId
            ? `/tarefas/${taskId}`
            : `/projetos/${result.receipt.entityId}`,
        );
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Projetos / Novo projeto"
        title={titles[step]}
        description={descriptions[step]}
        actions={
          step === 'objective' && !initial ? (
            <Button asChild size="compact" variant="text">
              <Link to="/projetos/moldes">Começar de um molde</Link>
            </Button>
          ) : undefined
        }
      />
      <div className="form-layout">
        <Surface>
          <form
            ref={formRef}
            onSubmit={submit}
            className="record-form"
            data-dirty={dirty}
            aria-label="Criação de projeto"
            aria-busy={busy || reviewing}
          >
            <p className="step-index" role="status">
              Passo {index + 1} de {steps.length} · {stepLabels[step]}
            </p>
            <fieldset disabled={locked}>
              <legend className="engine-sr-only">{stepLabels[step]}</legend>
              {step === 'objective' && (
                <>
                  <label htmlFor="project-name">Nome do projeto</label>
                  <TextField
                    id="project-name"
                    data-tour-id={tourTargets.projectName}
                    ref={tourRef(tourTargets.projectName)}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    maxLength={120}
                    autoComplete="off"
                    aria-invalid={invalid === 'project-name' || undefined}
                    aria-describedby={
                      invalid === 'project-name' ? 'project-create-error' : undefined
                    }
                    placeholder="Ex.: Organizar meu portfólio"
                  />
                  <label htmlFor="project-outcome">Resultado esperado</label>
                  <TextAreaField
                    id="project-outcome"
                    data-tour-id={tourTargets.projectOutcome}
                    ref={tourRef(tourTargets.projectOutcome)}
                    value={outcome}
                    onChange={(event) => setOutcome(event.target.value)}
                    maxLength={2000}
                    rows={4}
                    aria-invalid={invalid === 'project-outcome' || undefined}
                    aria-describedby={
                      invalid === 'project-outcome' ? 'project-create-error' : 'outcome-help'
                    }
                    placeholder="O que precisa existir para você considerar esse objetivo alcançado?"
                  />
                  <p className="field-help" id="outcome-help">
                    Opcional: só o nome basta para criar. Descreva um resultado observável quando souber.
                  </p>
                  <CheckboxField
                    label="Definir critério e horizonte agora"
                    checked={organize}
                    onCheckedChange={(checked) => setOrganize(checked === true)}
                  />
                  <fieldset>
                    <legend>Também preparar</legend>
                    {choiceOrder
                      .filter(
                        (choice) =>
                          choice !== 'organization' &&
                          (choice !== 'studies' || scope === 'pessoal'),
                      )
                      .map((choice) => (
                        <CheckboxField
                          key={choice}
                          label={choiceLabels[choice]}
                          checked={choices[choice]}
                          onCheckedChange={(checked) => choose(choice, checked === true)}
                        />
                      ))}
                  </fieldset>
                  <p className="field-help">
                    Se preferir, comece pelo essencial e organize depois.
                  </p>
                </>
              )}
              {step === 'organization' && (
                <ProjectOrganizationFields
                  value={details}
                  onChange={setDetails}
                  criteriaRef={tourRef(tourTargets.projectCriteria)}
                  criteriaTourId={tourTargets.projectCriteria}
                  invalidTarget={invalid === 'project-target'}
                />
              )}
              {!['objective', 'organization', 'review'].includes(step) && (
                <h2
                  id="project-preparation-section"
                  className="project-review-title"
                  tabIndex={-1}
                  data-draft-focus
                  data-tour-id={tourTargets.projectPreparation}
                  ref={tourRef(tourTargets.projectPreparation)}
                >
                  {stepLabels[step]}
                </h2>
              )}
              {step === 'relations' && (
                <PreparationRelations
                  state={state!}
                  value={content.relations}
                  onChange={(relations) => setContent((previous) => ({ ...previous, relations }))}
                />
              )}
              {step === 'structure' && (
                <PreparationStructure
                  value={content}
                  onChange={setContent}
                  state={state!}
                  onError={setError}
                />
              )}
              {step === 'studies' && (
                <PreparationSubjects
                  value={content}
                  onChange={setContent}
                  state={state!}
                  onError={setError}
                  onPrepare={preparePractice}
                />
              )}
              {step === 'actions' && (
                <PreparationActions
                  value={{
                    ...content,
                    stages: selected.stages,
                    template: selected.template,
                    subjects: selected.subjects,
                  }}
                  onChange={(next) =>
                    setContent((previous) => ({
                      ...previous,
                      tasks: next.tasks,
                      followups: next.followups,
                      studyPrograms: next.studyPrograms,
                    }))
                  }
                  state={state!}
                  scope={scope}
                  onError={setError}
                  onStudies={() => {
                    setExtraChoices((previous) => ({ ...previous, studies: true }));
                    go('studies');
                  }}
                />
              )}
              {step === 'references' && (
                <PreparationReferences
                  value={selected}
                  onChange={(next) =>
                    setContent((previous) => ({ ...previous, references: next.references }))
                  }
                  state={state!}
                />
              )}
              {step === 'review' && (
                <section aria-labelledby="project-review">
                  <h2
                    id="project-review"
                    className="project-review-title"
                    tabIndex={-1}
                    data-draft-focus
                    data-tour-id={tourTargets.projectReview}
                    ref={tourRef(tourTargets.projectReview)}
                  >
                    Revisão final
                  </h2>
                  {rich ? (
                    <>
                      <ProjectPreparationReview
                        draft={draft}
                        scope={scope}
                        state={state!}
                        preview={reviewed?.value ?? null}
                        rich
                        loading={reviewing}
                        stale={stale}
                        acknowledged={acknowledged}
                        onAcknowledge={(id, checked) =>
                          setAcknowledged((previous) =>
                            checked ? [...previous, id] : previous.filter((item) => item !== id),
                          )
                        }
                        onRefresh={() => void review()}
                        onEdit={go}
                      />
                      <ProjectPreparationVersions
                        draft={draft}
                        onAccept={(value) => {
                          setContent((previous) => ({
                            ...previous,
                            relations: value.relations,
                            template: value.template,
                            subjects: value.subjects,
                            references: value.references,
                            tasks: value.tasks,
                          }));
                          setReviewed(null);
                          setAcknowledged([]);
                          setError('');
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <SectionHeader
                        title="Objetivo"
                        actions={
                          <Button variant="text" size="compact" onClick={() => go('objective')}>
                            Editar objetivo
                          </Button>
                        }
                      />
                      <dl className="management-values">
                        <dt>Nome</dt>
                        <dd className="prose">{name.trim()}</dd>
                        <dt>Resultado</dt>
                        <dd className="prose">{outcome.trim() || 'Ainda não definido'}</dd>
                        <dt>Âmbito</dt>
                        <dd>{scope === 'pessoal' ? 'Pessoal' : 'Profissional'}</dd>
                      </dl>
                      <SectionHeader
                        title="Organização"
                        actions={
                          organize ? (
                            <Button
                              variant="text"
                              size="compact"
                              onClick={() => go('organization')}
                            >
                              Editar organização
                            </Button>
                          ) : undefined
                        }
                      />
                      <dl className="management-values">
                        <dt>Situação</dt>
                        <dd>{projectStateLabels[effectiveDetails.lifecycle]}</dd>
                        <dt>Critério</dt>
                        <dd className="prose">
                          {effectiveDetails.criteria.trim() || 'Definir depois'}
                        </dd>
                        <dt>Meta</dt>
                        <dd>{projectTargetLabel(effectiveDetails)}</dd>
                        {effectiveDetails.description.trim() && (
                          <>
                            <dt>Contexto</dt>
                            <dd className="prose">{effectiveDetails.description.trim()}</dd>
                          </>
                        )}
                      </dl>
                      <p className="field-help">
                        Etapas, marcos e tarefas podem ser adicionados após a criação.
                      </p>
                    </>
                  )}
                </section>
              )}
              {error && (
                <p className="error" role="alert" id="project-create-error" tabIndex={-1}>
                  {error}
                </p>
              )}
              <div className="form-actions">
                {step !== 'objective' && (
                  <Button variant="secondary" onClick={() => go(steps[index - 1])}>
                    Voltar
                  </Button>
                )}
                {step === 'review' ? (
                  <Button
                    variant="primary"
                    type="submit"
                    disabled={reviewing || !canConfirm}
                    data-tour-id={tourTargets.projectSubmit}
                    ref={tourRef(tourTargets.projectSubmit)}
                  >
                    {busy ? 'Salvando…' : 'Salvar projeto'}
                  </Button>
                ) : (
                  <>
                    {step === 'objective' && !rich && !initial && (
                      <Button variant="primary" disabled={locked || busy} onClick={() => void createNow()}>
                        {busy ? 'Salvando…' : 'Criar projeto'}
                      </Button>
                    )}
                  <Button
                    variant={step === 'objective' && !rich && !initial ? 'secondary' : 'primary'}
                    type="submit"
                    data-tour-id={tourTargets.projectNext}
                    ref={tourRef(tourTargets.projectNext)}
                  >
                    Continuar
                  </Button>
                  </>
                )}
                <Button asChild variant="text">
                  <Link to="/projetos">Cancelar</Link>
                </Button>
              </div>
            </fieldset>
          </form>
        </Surface>
        <aside className="form-aside" aria-label="Etapas da criação">
          <ol>
            {steps.map((item) => (
              <li key={item} aria-current={item === step ? 'step' : undefined}>
                {stepLabels[item]}
              </li>
            ))}
          </ol>
          <p>Seu rascunho permanece nesta tela. O projeto só é criado na confirmação final.</p>
        </aside>
      </div>
    </>
  );
}
