// Seed de homologação — dados fictícios realistas para visualizar o Imperador completo.
// NÃO toca no banco oficial: aponta para um diretório isolado passado por argumento.
// Uso: node --import tsx scripts/seed-demo.mjs <dataDir>
import { createStore } from '../apps/api/src/store';
import { randomUUID } from 'node:crypto';

const dataDir = process.argv[2];
if (!dataDir) {
  console.error('Uso: node --import tsx scripts/seed-demo.mjs <dataDir>');
  process.exit(1);
}

const store = await createStore({ dataDir });
const owner = store.owner.id;
const S = 'pessoal';
const P = 'profissional';

const NOW = Date.now();
const day = (n) => new Date(NOW + n * 86400000).toISOString().slice(0, 10);
const nowIso = () => new Date(NOW).toISOString();
const month = () => day(0).slice(0, 7); // AAAA-MM

let ops = 0;
async function run(command) {
  const r = await store.execute(owner, { operationId: randomUUID(), command });
  ops += 1;
  return r.receipt.entityId;
}
const getState = () => store.getState(owner, S);

console.log('→ Política de programação (capacidade)');
await run({
  type: 'schedulingPolicy.save', scope: S, expectedVersion: 0,
  policy: {
    timezone: 'Europe/Madrid',
    restDays: [0, 6], // domingo e sábado
    planningStart: '08:00', planningEnd: '22:00',
    workWindowStart: '12:00', workWindowEnd: '22:00',
    workMinutes: 120, breakMinutes: 30,
    restDayExceptions: [],
  },
});

console.log('→ Projeto: Monografia');
const proj = await run({ type: 'project.create', scope: S, name: 'Monografia de Direito Constitucional', outcome: 'Monografia defendida e aprovada com nota ≥ 8' });
const stagePesq = await run({ type: 'stage.create', scope: S, projectId: proj, name: 'Pesquisa' });
const stageRedac = await run({ type: 'stage.create', scope: S, projectId: proj, name: 'Redação' });
await run({ type: 'milestone.create', scope: S, projectId: proj, title: 'Projeto de pesquisa aprovado', criteria: 'O orientador aprova o projeto', dueDate: day(-30) });
await run({ type: 'milestone.create', scope: S, projectId: proj, title: 'Capítulo 1 entregue', criteria: 'Capítulo 1 revisado e enviado', dueDate: day(21) });

console.log('→ Projeto: Reforma');
const projReforma = await run({ type: 'project.create', scope: S, name: 'Reforma do apartamento', outcome: 'Reforma concluída dentro do orçamento' });
await run({ type: 'stage.create', scope: S, projectId: projReforma, name: 'Orçamentos' });

console.log('→ Tarefas em vários estados');
const tInbox = await run({ type: 'task.create', scope: S, projectId: null, title: 'Responder e-mail do orientador sobre a banca', inbox: true });
const tLer = await run({ type: 'task.create', scope: S, projectId: proj, title: 'Ler 30 páginas de "Direito Constitucional Esquematizado"', dueDate: day(0), estimateMinutes: 60, priority: 'normal' });
const tCap1 = await run({ type: 'task.create', scope: S, projectId: proj, title: 'Redigir o capítulo 1 da monografia', dueDate: day(7), estimateMinutes: 180, priority: 'high' });
const tAguardar = await run({ type: 'task.create', scope: S, projectId: proj, title: 'Aguardar retorno do orientador sobre o sumário', dueDate: day(3), priority: 'normal' });
const tTema = await run({ type: 'task.create', scope: S, projectId: proj, title: 'Definir o tema da monografia', dueDate: day(-40), priority: 'high' });
const tCancelar = await run({ type: 'task.create', scope: S, projectId: null, title: 'Comprar livro de metodologia', dueDate: day(-5), priority: 'low' });
const tReforma = await run({ type: 'task.create', scope: S, projectId: projReforma, title: 'Pedir orçamento da cozinha', dueDate: day(2), estimateMinutes: 30, priority: 'normal' });
const tTrabalho = await run({ type: 'task.create', scope: P, projectId: null, title: 'Preparar apresentação da reunião de equipe', dueDate: day(1), estimateMinutes: 45, priority: 'normal' });

let snap = await getState();
const tv = (id) => snap.tasks.find((t) => t.id === id)?.version ?? 0;
await run({ type: 'task.state', scope: S, taskId: tCap1, expectedVersion: tv(tCap1), status: 'in_progress', waitingReason: '' });
await run({ type: 'task.state', scope: S, taskId: tAguardar, expectedVersion: tv(tAguardar), status: 'waiting', waitingReason: 'Aguardando o orientador revisar o sumário' });
await run({ type: 'task.state', scope: S, taskId: tCancelar, expectedVersion: tv(tCancelar), status: 'cancelled', waitingReason: '' });
await run({ type: 'task.progress', scope: S, taskId: tTema, expectedVersion: tv(tTema), kind: 'complete', note: 'Tema definido e aprovado com o orientador.' });
await run({ type: 'task.progress', scope: S, taskId: tLer, expectedVersion: tv(tLer), kind: 'progress', note: 'Li 15 das 30 páginas.' });
await run({ type: 'task.stage', scope: S, taskId: tCap1, expectedVersion: tv(tCap1) + 1, stageId: stageRedac });

console.log('→ Acompanhamentos');
await run({ type: 'followup.create', scope: S, title: 'Retorno do orientador', projectId: proj, intervalDays: 3, nextCheckDate: day(0), externalDueDate: null });
await run({ type: 'followup.create', scope: S, title: 'Resultado da prova de proficiência em inglês', projectId: null, intervalDays: 7, nextCheckDate: day(2), externalDueDate: day(30) });

console.log('→ Matérias de estudo');
const subConst = await run({ type: 'subject.create', scope: S, name: 'Direito Constitucional', objective: 'Dominar controle de constitucionalidade para a monografia', weeklyPlan: [{ weekday: 1, minutes: 90 }, { weekday: 3, minutes: 90 }, { weekday: 5, minutes: 60 }], tags: ['direito', 'monografia'] });
const subMetod = await run({ type: 'subject.create', scope: S, name: 'Metodologia Científica', objective: 'Aplicar ABNT e estrutura de pesquisa', weeklyPlan: [{ weekday: 2, minutes: 60 }] });
const subIngles = await run({ type: 'subject.create', scope: S, name: 'Inglês Jurídico', objective: 'Ler jurisprudência em inglês', weeklyPlan: [{ weekday: 4, minutes: 45 }] });

console.log('→ Currículo com atividades');
snap = await getState();
const subVer = (id) => snap.subjects.find((s) => s.id === id)?.version ?? 0;
await run({ type: 'subject.project.link', scope: S, subjectId: subConst, expectedVersion: subVer(subConst), projectId: proj });
const currConst = await run({
  type: 'studyCurriculum.create', scope: S, subjectId: subConst, projectId: proj, referenceId: null,
  title: 'Curso de Direito Constitucional', sourceHash: null,
  activities: [
    { title: 'Aula 1 — Conceito de constituição', kind: 'lesson', pages: [], referenceIds: [], originalDate: day(-20), estimateMinutes: 45 },
    { title: 'Leitura — Controle de constitucionalidade', kind: 'reading', pages: [45, 60], referenceIds: [], originalDate: day(-15), estimateMinutes: 60 },
    { title: 'Exercícios — ADI e ADC', kind: 'exercise', pages: [], referenceIds: [], originalDate: day(-10), estimateMinutes: 45 },
    { title: 'Revisão — Poder constituinte', kind: 'review', pages: [], referenceIds: [], originalDate: day(2), estimateMinutes: 40 },
  ],
});

console.log('→ Programa de estudo (recorrência)');
const progConst = await run({
  type: 'studyProgram.create', scope: S, title: 'Rotina de estudo — Direito Constitucional',
  subjectId: subConst, projectId: proj, stageId: null, goal: 'Estudar 3x por semana até a entrega',
  startDate: day(-30), endDate: day(90), weekdays: [1, 3, 5], minutes: 90, time: '18:00', overduePolicy: 'keep',
});

console.log('→ Sessões de estudo realizadas (relatadas)');
const sessConst = await run({ type: 'studySession.record', scope: S, subjectId: subConst, taskId: tLer, blockId: null, referenceId: null, topic: 'Controle de constitucionalidade', date: day(-3), seconds: 5400, note: 'Estudo focado de 1h30.' });
const sessMetod = await run({ type: 'studySession.record', scope: S, subjectId: subMetod, taskId: null, blockId: null, referenceId: null, topic: 'Normas ABNT — citações', date: day(-1), seconds: 2700, note: '' });
const sessIngles = await run({ type: 'studySession.record', scope: S, subjectId: subIngles, taskId: null, blockId: null, referenceId: null, topic: 'Leitura de case law', date: day(-2), seconds: 1800, note: '' });

console.log('→ Avaliações');
await run({ type: 'studyEvaluation.create', scope: S, subjectId: subConst, curriculumId: currConst, referenceId: null, title: 'Simulado — Controle de constitucionalidade', performedOn: day(3), result: '', evidence: '', score: null, maxScore: null, reviewTopics: 'ADI, ADC, ADPF', phase: 'planned', kind: 'mock' });
await run({ type: 'studyEvaluation.create', scope: S, subjectId: subMetod, curriculumId: null, referenceId: null, title: 'Quiz de normas ABNT', performedOn: day(-4), result: 'Bom desempenho', evidence: '', score: 8, maxScore: 10, reviewTopics: 'Citações, referências', phase: 'done', kind: 'quiz' });

console.log('→ Cartões FSRS (vencidos e futuros)');
await run({ type: 'studyReview.create', scope: S, subjectId: subConst, referenceId: null, sessionId: sessConst, evaluationId: null, mode: 'fsrs', title: 'Controle difuso', prompt: 'O que é o controle de constitucionalidade difuso?', answer: 'Qualquer juiz pode afastar lei inconstitucional no caso concreto; origem no caso Marbury v. Madison.', plannedDate: day(0), cardType: 'qa', tags: ['constitucional'] });
const cardPoder = await run({ type: 'studyReview.create', scope: S, subjectId: subConst, referenceId: null, sessionId: null, evaluationId: null, mode: 'fsrs', title: 'Poder constituinte derivado', prompt: 'Quais as limitações do poder constituinte derivado?', answer: 'Limitações materiais (cláusulas pétreas), formais, circunstanciais e temporais.', plannedDate: day(0), cardType: 'concept' });
await run({ type: 'studyReview.create', scope: S, subjectId: subConst, referenceId: null, sessionId: null, evaluationId: null, mode: 'fsrs', title: 'Cláusulas pétreas', prompt: 'Cite uma cláusula pétrea do art. 60 §4º.', answer: 'A forma federativa de Estado; o voto direto, secreto, universal e periódico; a separação dos Poderes; os direitos e garantias individuais.', plannedDate: day(0), cardType: 'qa' });
await run({ type: 'studyReview.create', scope: S, subjectId: subIngles, referenceId: null, sessionId: null, evaluationId: null, mode: 'fsrs', title: 'Due process', prompt: 'O que significa "due process of law"?', answer: 'Devido processo legal — garantia de procedimento justo perante a lei.', plannedDate: day(2), cardType: 'definition' });
await run({ type: 'studyReview.create', scope: S, subjectId: subMetod, referenceId: null, sessionId: null, evaluationId: null, mode: 'manual', title: 'Revisar estrutura do TCC', prompt: 'Rever as normas ABNT de sumário', answer: '', plannedDate: day(1), cardType: 'concept' });

// revisa um cartão vencido (FSRS recalcula a próxima data)
await run({ type: 'studyReview.record', scope: S, id: cardPoder, expectedVersion: 1, rating: 3, response: 'Acertei com hesitação', reviewedAt: new Date().toISOString(), nextDate: null });

console.log('→ Calendário (compromissos + aula)');
await run({ type: 'calendarEvent.create', scope: S, title: 'Reunião com o orientador', description: '', location: 'Sala virtual', allDay: false, startDate: day(1), endDate: day(1), startTime: '14:00', endTime: '15:00', nature: 'fixed', recurrence: 'none', recurrenceUntil: null, alertMinutes: 15 });
await run({ type: 'calendarEvent.create', scope: S, title: 'Aula de inglês', description: '', location: 'Escola', allDay: false, startDate: day(0), endDate: day(0), startTime: '19:00', endTime: '20:30', nature: 'fixed', recurrence: 'weekly', recurrenceUntil: null, alertMinutes: 30 });
await run({ type: 'calendarEvent.create', scope: P, title: 'Reunião de equipe', description: '', location: '', allDay: false, startDate: day(1), endDate: day(1), startTime: '10:00', endTime: '11:00', nature: 'fixed', recurrence: 'none', recurrenceUntil: null, alertMinutes: null });

console.log('→ Financeiro');
const catSalario = await run({ type: 'financeCategory.create', scope: S, name: 'Salário', nature: 'income' });
const catAlim = await run({ type: 'financeCategory.create', scope: S, name: 'Alimentação', nature: 'expense' });
const catMoradia = await run({ type: 'financeCategory.create', scope: S, name: 'Moradia', nature: 'expense' });
const catEduc = await run({ type: 'financeCategory.create', scope: S, name: 'Educação', nature: 'expense' });
const catLazer = await run({ type: 'financeCategory.create', scope: S, name: 'Lazer', nature: 'expense' });
const contaCorrente = await run({ type: 'financeAccount.create', scope: S, name: 'Conta corrente', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 500000, openingDate: day(-60) });
await run({ type: 'financeAccount.create', scope: S, name: 'Poupança', institution: 'Banco Fictício', nickname: '', kind: 'savings', currency: 'EUR', openingCents: 300000, openingDate: day(-60) });

await run({ type: 'financeEntry.record', scope: S, accountId: contaCorrente, flow: 'in', amountCents: 250000, date: day(-5), description: 'Salário do mês', categoryId: catSalario, payee: 'Empresa Fictícia', tags: [], notes: '' });
await run({ type: 'financeEntry.record', scope: S, accountId: contaCorrente, flow: 'out', amountCents: 8640, date: day(-2), description: 'Supermercado', categoryId: catAlim, payee: 'Mercado', tags: [], notes: '' });
await run({ type: 'financeEntry.record', scope: S, accountId: null, flow: 'out', amountCents: 320, date: day(0), description: 'Café na padaria', categoryId: null, payee: '', tags: [], notes: '', currency: 'EUR' });
await run({ type: 'financeEntry.record', scope: S, accountId: contaCorrente, flow: 'out', amountCents: 1250, date: day(-1), description: 'Metrô', categoryId: null, payee: '', tags: [], notes: '' });

const obrigAluguel = await run({ type: 'financeObligation.create', scope: S, direction: 'pay', currency: 'EUR', description: 'Aluguel', amountCents: 70000, dueDate: day(5), competence: month(), categoryId: catMoradia, projectIds: [] });
await run({ type: 'financeObligation.create', scope: S, direction: 'pay', currency: 'EUR', description: 'Curso de inglês', amountCents: 12000, dueDate: day(8), competence: month(), categoryId: catEduc, projectIds: [] });
await run({ type: 'financeSettlement.record', scope: S, obligationId: obrigAluguel, expectedVersion: 1, accountId: contaCorrente, date: day(-6), amountCents: 70000 });

await run({ type: 'financeBudget.save', scope: S, categoryId: catAlim, month: month(), currency: 'EUR', amountCents: 40000, expectedVersion: 0 });
await run({ type: 'financeBudget.save', scope: S, categoryId: catMoradia, month: month(), currency: 'EUR', amountCents: 70000, expectedVersion: 0 });
await run({ type: 'financeBudget.save', scope: S, categoryId: catLazer, month: month(), currency: 'EUR', amountCents: 15000, expectedVersion: 0 });

console.log('→ Foco (histórico)');
await run({ type: 'focus.record', scope: S, activity: 'task', taskId: tCap1, label: 'Redigir capítulo 1', date: day(-2), minutes: 50, note: '' });
await run({ type: 'focus.record', scope: S, activity: 'free', taskId: null, label: 'Leitura concentrada', date: day(-1), minutes: 40, note: '' });
await run({ type: 'focus.record', scope: S, activity: 'leisure', taskId: null, label: 'Caminhada', date: day(-1), minutes: 30, note: '' });

console.log('→ Reconciliação (gera checagens de acompanhamento e tarefa do programa)');
await store.reconcile();

await store.close();
console.log(`\nSeed concluído: ${ops} operações em "${dataDir}".`);
console.log(`Owner: ${owner}`);
