// Item 3 — leitura da Central, do calendário e da política. Contrato: design/v1/Calendario e capacidade.md
import { useEffect, useState } from 'react';
import type {
  AttentionKind,
  CalendarItem,
  CalendarView,
  CapacityReason,
  DayOverview,
  PriorityReason,
  StoredSchedulingPolicy,
} from '@imperador/contracts';
import { messageOf, request } from '../api';
import { useApp } from '../state';

export const civilLabel = (value: string) => value.split('-').reverse().join('/');
export const civilInput = (value: string) => {
  const clean = value.trim();
  return /^\d{2}\/\d{2}\/\d{4}$/.test(clean) ? clean.split('/').reverse().join('-') : clean;
};
export const minutesLabel = (value: number | null) =>
  value == null ? 'Indefinido' : value >= 60 ? `${Math.floor(value / 60)}h${String(value % 60).padStart(2, '0')}` : `${value} min`;

export const priorityReasonLabels: Record<PriorityReason, string> = {
  focus: 'Em foco agora',
  overdue_external: 'Prazo externo vencido',
  due_today_external: 'Prazo externo hoje',
  planned_today: 'Planejada para hoje',
  followup_check: 'Checagem de acompanhamento',
  needs_replan: 'Precisa replanejar',
  priority: 'Pela prioridade',
};
export const attentionLabels: Record<AttentionKind, string> = {
  overdue_external: 'Prazo externo vencido',
  overdue: 'Prazo vencido',
  due_today_external: 'Prazo externo vence hoje',
  needs_replan: 'Planejamento ficou para trás',
  past_time: 'O horário de hoje já passou',
  unknown_duration: 'Horário sem duração estimada',
};
export const capacityReasonLabels: Record<CapacityReason, string> = {
  WORK_WINDOW_CAPACITY: 'A janela de trabalho não comporta a reserva de trabalho com o que já está marcado.',
  TOTAL_CAPACITY: 'O que está planejado passa do tempo disponível no dia.',
  UNKNOWN_DURATION: 'Há itens sem duração; a capacidade pode estar subestimada.',
  UNKNOWN_BREAK: 'O tempo de pausa não foi informado.',
  DAY_CLOSED: 'A janela de programação de hoje já terminou.',
};
export const capacityStateLabels: Record<DayOverview['capacity']['state'], string> = {
  unconfigured: 'Aguardando sua confirmação',
  rest: 'Dia de descanso',
  ok: 'Cabe no dia',
  overloaded: 'Dia acima da capacidade',
  closed: 'Dia encerrado',
};

/** Re-reads whenever the workspace revision changes, so the views follow the single truth. */
export function useLive<T>(path: string | null) {
  const { state, scope } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const revision = state?.revision;
  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    void request<T>(path, { signal: abort.signal })
      .then((value) => {
        setData(value);
        setError('');
      })
      .catch((cause) => {
        if (!abort.signal.aborted) setError(messageOf(cause));
      });
    return () => abort.abort();
  }, [path, revision, scope]);
  return { data, error };
}
export const useOverview = (scope: string) =>
  useLive<DayOverview>(`/api/v1/day/overview?scope=${scope}`);
export const usePolicy = () => useLive<StoredSchedulingPolicy>('/api/v1/scheduling-policy?scope=pessoal');
export const useCalendar = (scope: string, from: string, to: string) =>
  useLive<CalendarView>(
    `/api/v1/calendar?scope=${scope}&from=${from}&to=${to}`,
  );
