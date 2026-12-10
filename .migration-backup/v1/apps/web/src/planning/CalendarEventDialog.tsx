// CAL-02: compromissos criados direto no calendário (sem tarefa artificial com prazo).
import { useState } from 'react';
import type { CalendarEvent, CalendarEventInput, CalendarNature, CalendarRecurrence, Command } from '@imperador/contracts';
import {
  Button,
  CheckboxField,
  DateField,
  DialogModal,
  SelectField,
  TextAreaField,
  TextField,
} from '@imperador/interface-engine/controls';
import { messageOf } from '../api';
import { useApp } from '../state';

const natures: Array<{ value: CalendarNature; label: string }> = [
  { value: 'fixed', label: 'Fixo (hora marcada por terceiros)' },
  { value: 'flexible', label: 'Flexível (posso mover)' },
];
const recurrences: Array<{ value: CalendarRecurrence; label: string }> = [
  { value: 'none', label: 'Não repete' },
  { value: 'daily', label: 'Todos os dias' },
  { value: 'weekly', label: 'Toda semana' },
  { value: 'monthly', label: 'Todo mês' },
  { value: 'yearly', label: 'Todo ano' },
];
const alerts = [
  { value: 'none', label: 'Sem alerta' },
  { value: '0', label: 'Na hora' },
  { value: '15', label: '15 minutos antes' },
  { value: '60', label: '1 hora antes' },
  { value: '1440', label: '1 dia antes' },
];
const timeOk = (value: string) => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);

export function CalendarEventDialog({
  event,
  defaultDate,
  today,
  onClose,
}: {
  event: CalendarEvent | null;
  defaultDate: string;
  today: string;
  onClose(): void;
}) {
  const { scope, save, blocked } = useApp();
  const [draft, setDraft] = useState(() => ({
    title: event?.title ?? '',
    description: event?.description ?? '',
    location: event?.location ?? '',
    allDay: event?.allDay ?? false,
    startDate: event?.startDate ?? defaultDate,
    endDate: event?.endDate ?? defaultDate,
    startTime: event?.startTime ?? '09:00',
    endTime: event?.endTime ?? '10:00',
    nature: event?.nature ?? ('fixed' as CalendarNature),
    recurrence: event?.recurrence ?? ('none' as CalendarRecurrence),
    until: event?.recurrenceUntil ?? '',
    alert: event?.alertMinutes == null ? 'none' : String(event.alertMinutes),
  }));
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));
  const external = Boolean(event?.externalSource);
  const input = (): CalendarEventInput => ({
    title: draft.title.trim(),
    description: draft.description.trim(),
    location: draft.location.trim(),
    allDay: draft.allDay,
    startDate: draft.startDate,
    endDate: draft.endDate || draft.startDate,
    startTime: draft.allDay ? null : draft.startTime,
    endTime: draft.allDay ? null : draft.endTime,
    nature: draft.nature,
    recurrence: draft.recurrence,
    recurrenceUntil: draft.recurrence === 'none' || !draft.until ? null : draft.until,
    alertMinutes: draft.alert === 'none' ? null : Number(draft.alert),
  });
  const command = (): Command =>
    event
      ? { type: 'calendarEvent.update', scope, eventId: event.id, expectedVersion: event.version, ...input() }
      : { type: 'calendarEvent.create', scope, ...input() };
  async function submit() {
    setError('');
    if (!draft.title.trim()) return setError('Informe o título.');
    if (!draft.startDate) return setError('Escolha a data de início.');
    if (!draft.allDay && (!timeOk(draft.startTime) || !timeOk(draft.endTime))) return setError('Informe os horários como HH:MM.');
    try {
      if (await save(command())) onClose();
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  async function remove() {
    if (!event) return;
    try {
      if (await save({ type: 'calendarEvent.delete', scope, eventId: event.id, expectedVersion: event.version })) onClose();
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <DialogModal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={event ? 'Compromisso' : 'Novo compromisso'}
      description={external ? 'Cópia importada de um calendário externo; editar aqui não altera a origem.' : 'Consulta, aula, reunião, viagem ou qualquer compromisso com hora.'}
    >
      <div className="record-form">
        <label htmlFor="event-title">Título</label>
        <TextField id="event-title" value={draft.title} maxLength={180} onChange={(e) => set({ title: e.target.value })} placeholder="Ex.: Consulta de rotina" />
        <CheckboxField label="Dia inteiro" checked={draft.allDay} onCheckedChange={(value) => set({ allDay: value === true })} />
        <label htmlFor="event-start">Início</label>
        <DateField id="event-start" value={draft.startDate} today={today} onValueChange={(value) => set({ startDate: value, endDate: draft.endDate < value ? value : draft.endDate })} />
        {!draft.allDay && <TextField aria-label="Hora de início" value={draft.startTime} maxLength={5} placeholder="HH:MM" onChange={(e) => set({ startTime: e.target.value })} />}
        <label htmlFor="event-end">Fim</label>
        <DateField id="event-end" value={draft.endDate} today={today} min={draft.startDate} onValueChange={(value) => set({ endDate: value })} />
        {!draft.allDay && <TextField aria-label="Hora de fim" value={draft.endTime} maxLength={5} placeholder="HH:MM" onChange={(e) => set({ endTime: e.target.value })} />}
        <label htmlFor="event-location">Local · opcional</label>
        <TextField id="event-location" value={draft.location} maxLength={300} onChange={(e) => set({ location: e.target.value })} />
        <label htmlFor="event-nature">Natureza</label>
        <SelectField id="event-nature" aria-label="Natureza do compromisso" value={draft.nature} onValueChange={(value) => set({ nature: value as CalendarNature })} options={natures} />
        <label htmlFor="event-recurrence">Repetição</label>
        <SelectField id="event-recurrence" aria-label="Repetição" value={draft.recurrence} onValueChange={(value) => set({ recurrence: value as CalendarRecurrence })} options={recurrences} />
        {draft.recurrence !== 'none' && (
          <>
            <label htmlFor="event-until">Repetir até · opcional</label>
            <DateField id="event-until" value={draft.until} today={today} min={draft.startDate} onValueChange={(value) => set({ until: value })} />
          </>
        )}
        <label htmlFor="event-alert">Alerta</label>
        <SelectField id="event-alert" aria-label="Alerta" value={draft.alert} onValueChange={(value) => set({ alert: value })} options={alerts} />
        <label htmlFor="event-description">Descrição · opcional</label>
        <TextAreaField id="event-description" value={draft.description} rows={3} maxLength={4000} onChange={(e) => set({ description: e.target.value })} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <Button variant="primary" onClick={() => void submit()} disabled={blocked(command())}>
            Salvar compromisso
          </Button>
          {event && (
            <Button variant="text" onClick={() => void remove()}>
              Excluir
            </Button>
          )}
          <Button onClick={onClose}>Cancelar</Button>
        </div>
      </div>
    </DialogModal>
  );
}
