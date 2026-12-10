import type { ChoiceDefinition } from './index';

// Explicit values from the forms: the native option text remains the label.
// Entity pickers (projects, accounts, subjects, categories and sources), currency
// and timezone remain native. Repeated task-card controls also stay compact.
const areas = {
  pessoal: { icon: '🏠' },
  estudos: { icon: '📚' },
  profissional: { icon: '💼' },
};

const priorities = {
  urgente: { icon: '🚨' },
  alta: { icon: '🔺' },
  normal: { icon: '🔵' },
  baixa: { icon: '🔽' },
  nenhuma: { icon: '⚪' },
};

export const visualChoiceDefinitions: ChoiceDefinition[] = [
  {
    id: 'health-mood',
    selector: '#health-record-form select[name="mood"]',
    variant: 'mood',
    options: {
      '': { icon: '➖' },
      'Muito baixo': { icon: '😔' },
      Baixo: { icon: '🙁' },
      Neutro: { icon: '😐' },
      Bem: { icon: '🙂' },
      'Muito bem': { icon: '😄' },
    },
  },
  {
    id: 'health-energy',
    selector: '#health-record-form select[name="energy"], #living-health-form select[name="energy"]',
    variant: 'default',
    options: {
      '': { icon: '➖' },
      '1': { icon: 'energy-1' },
      '2': { icon: 'energy-2' },
      '3': { icon: 'energy-3' },
      '4': { icon: 'energy-4' },
      '5': { icon: 'energy-5' },
    },
  },
  {
    id: 'task-status',
    selector: '#ts-task-form select[name="status"]',
    variant: 'default',
    options: {
      inbox: { icon: '📥' },
      a_fazer: { icon: '📋' },
      em_andamento: { icon: '▶️' },
      aguardando: { icon: '⏳' },
      concluida: { icon: '✅' },
      cancelada: { icon: '🚫' },
    },
  },
  {
    id: 'task-priority',
    selector: '#ts-task-form select[name="priority"], #capture-form select[name="taskPriority"]',
    variant: 'default',
    options: priorities,
  },
  {
    id: 'task-date-kind',
    selector: '#ts-task-form select[name="dueType"], #capture-form select[name="taskDueType"]',
    variant: 'compact',
    options: {
      meta: { icon: '🎯' },
      prazo: { icon: '📌' },
    },
  },
  {
    id: 'record-area',
    selector: '#ts-task-form select[name="area"], #capture-form select[name="area"], #projects-editor-form select[name="area"], #knowledge-editor-form select[name="area"]',
    variant: 'compact',
    options: areas,
  },
  {
    id: 'capture-kind',
    selector: '#capture-form select[name="kind"]',
    variant: 'default',
    options: {
      task: { icon: '☑️' },
      study: { icon: '📚' },
      finance: { icon: '💰' },
    },
  },
  {
    id: 'project-lifecycle',
    selector: '#projects-editor-form select[name="lifecycle"]',
    variant: 'default',
    options: {
      planejado: { icon: '🗺️' },
      ativo: { icon: '🚀' },
      pausado: { icon: '⏸️' },
      concluido: { icon: '🏁' },
    },
  },
  {
    id: 'project-goal-precision',
    selector: '#projects-editor-form select[name="targetPrecision"]',
    variant: 'compact',
    options: {
      '': { icon: '➖' },
      month: { icon: '🗓️' },
      day: { icon: '📅' },
      year: { icon: '🎯' },
    },
  },
  {
    id: 'project-relation-type',
    selector: '#projects-relation-form select[name="type"]',
    variant: 'default',
    options: {
      depends_on: { icon: '🔗' },
      parent_of: { icon: '🗂️' },
      related_to: { icon: '↔️' },
    },
  },
  {
    id: 'project-filter',
    selector: '#projects-filter-form select[name="filter"]',
    variant: 'compact',
    options: {
      active: { icon: '🚀' },
      done: { icon: '🏁' },
      archived: { icon: '🗄️' },
      all: { icon: '🗂️' },
    },
  },
  {
    id: 'finance-direction',
    selector: '#finance2-entry-form select[name="direction"], #finance2-category-form select[name="direction"], #capture-form select[name="financeDirection"]',
    variant: 'default',
    options: {
      pay: { icon: '💸' },
      receive: { icon: '💰' },
    },
  },
  {
    id: 'finance-recurrence',
    selector: '#finance2-entry-form select[name="mode"]',
    variant: 'default',
    options: {
      once: { icon: '🧾' },
      monthly: { icon: '🔁' },
      installments: { icon: '🧩' },
    },
  },
  {
    id: 'finance-account-type',
    selector: '#finance2-account-form select[name="type"]',
    variant: 'default',
    options: {
      checking: { icon: '🏦' },
      savings: { icon: '🐷' },
      payment: { icon: '💳' },
      cash: { icon: '💵' },
    },
  },
  {
    id: 'study-review-interval',
    selector: '#learning-finish-form select[name="review"]',
    variant: 'default',
    options: {
      '': { icon: '➖' },
      '1': { icon: '🌅' },
      '7': { icon: '🗓️' },
    },
  },
  {
    id: 'study-record-filter',
    selector: 'select[data-study-filter="records"], select[data-study-filter="materials"]',
    variant: 'compact',
    options: {
      active: { icon: '📚' },
      archived: { icon: '🗄️' },
    },
  },
  {
    id: 'study-review-filter',
    selector: 'select[data-study-filter="reviews"]',
    variant: 'compact',
    options: {
      open: { icon: '🔄' },
      closed: { icon: '✅' },
    },
  },
  {
    id: 'routine-record-filter',
    selector: '#routine-record-filter',
    variant: 'compact',
    options: {
      active: { icon: '🔁' },
      archived: { icon: '🗄️' },
    },
  },
  {
    id: 'routine-history-filter',
    selector: '#routine-history-filter',
    variant: 'compact',
    options: {
      all: { icon: '🗂️' },
      today: { icon: '📅' },
    },
  },
  {
    id: 'knowledge-reflection-type',
    selector: '#knowledge-editor-form select[name="reflectionType"]',
    variant: 'default',
    options: {
      authorial: { icon: '✍️' },
      quotation: { icon: '💬' },
    },
  },
  {
    id: 'knowledge-document-state',
    selector: '#knowledge-document-form select[name="documentState"]',
    variant: 'default',
    options: {
      preparado: { icon: '📝' },
      enviado: { icon: '📤' },
      recebido: { icon: '📥' },
      aceito: { icon: '✅' },
      rejeitado: { icon: '❌' },
    },
  },
  {
    id: 'knowledge-filter',
    selector: '#knowledge-filter-form select[name="status"]',
    variant: 'compact',
    options: {
      active: { icon: '📖' },
      review: { icon: '🔍' },
      archived: { icon: '🗄️' },
    },
  },
];
