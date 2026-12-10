// ACO-03: decidir a checagem sem sair da tela (verificado, aguardando, lembrar, adiar, pular, pausar, resolver).
import { useState } from 'react';
import type { Followup, FollowupCheckAction, Command } from '@imperador/contracts';
import { policyToday } from '@imperador/domain';
import { Button, DateField, DialogModal, TextAreaField } from '@imperador/interface-engine/controls';
import { useApp } from './state';
import { messageOf } from './api';
import { usePolicy } from './planning/shared';

const titles: Record<FollowupCheckAction, string> = {
  verified: 'Verificado',
  waiting: 'Ainda aguardando',
  remind_later: 'Lembrar depois',
  postpone: 'Adiar',
  skip: 'Pular ocorrência',
  pause: 'Pausar acompanhamento',
  resolve: 'Resolver definitivamente',
};
const help: Record<FollowupCheckAction, string> = {
  verified: 'Registra o contato e agenda a próxima checagem conforme o modo escolhido.',
  waiting: 'Registra que ainda não houve resposta e agenda a próxima checagem.',
  remind_later: 'Mantém a checagem aberta e a traz de volta na data escolhida (amanhã, se você não escolher).',
  postpone: 'Move só esta checagem para outra data; a série não é deslocada.',
  skip: 'Fecha esta ocorrência sem contato e segue a série. Nada é pausado.',
  pause: 'Suspende o acompanhamento e fecha a checagem aberta. Você pode retomar depois.',
  resolve: 'Encerra o assunto de vez, com a data real de hoje.',
};
const needsDate = (action: FollowupCheckAction, followup: Followup) =>
  action === 'postpone' || (action === 'waiting' && followup.recurrenceMode === 'date');
const optionalDate = (action: FollowupCheckAction) => action === 'remind_later';
const withNote = (action: FollowupCheckAction) =>
  action === 'skip' || action === 'pause' || action === 'resolve' || action === 'waiting' || action === 'verified';

/** Linha de ações da checagem; as ações disponíveis dependem de haver checagem aberta ou pausa. */
export function FollowupCheckActions({ followup }: { followup: Followup }) {
  const { scope, save, blocked } = useApp();
  const policy = usePolicy().data?.policy ?? null;
  const today = policyToday(policy);
  const [action, setAction] = useState<FollowupCheckAction | null>(null);
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  if (followup.status !== 'active' && !(followup.status === 'paused')) return null;
  const open = Boolean(followup.activeTaskId);
  const available: FollowupCheckAction[] =
    followup.status === 'paused'
      ? ['resolve']
      : open
        ? ['verified', 'waiting', 'remind_later', 'postpone', 'skip', 'pause', 'resolve']
        : ['verified', 'waiting', 'pause', 'resolve'];
  const command = (value: FollowupCheckAction): Command => ({
    type: 'followup.check',
    scope,
    followupId: followup.id,
    expectedVersion: followup.version,
    action: value,
    note: note.trim(),
    until: until || null,
    untilTime: null,
  });
  const disabled = (value: FollowupCheckAction) => blocked(command(value));
  async function confirm() {
    if (!action) return;
    setError('');
    if (needsDate(action, followup) && !until) {
      setError('Escolha a nova data.');
      return;
    }
    try {
      const result = await save(command(action));
      if (result) {
        setAction(null);
        setUntil('');
        setNote('');
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      <div className="actions" role="group" aria-label={`Decidir checagem de ${followup.title}`}>
        {available.map((value) => (
          <Button
            key={value}
            variant={value === 'verified' ? 'secondary' : 'text'}
            size="compact"
            disabled={disabled(value)}
            onClick={() => {
              setError('');
              setAction(value);
            }}
          >
            {titles[value]}
          </Button>
        ))}
      </div>
      <DialogModal
        open={action !== null}
        onOpenChange={(value) => {
          if (!value) setAction(null);
        }}
        title={action ? `${titles[action]}: ${followup.title}` : ''}
        description={action ? help[action] : ''}
      >
        {action && (
          <div className="record-form">
            {(needsDate(action, followup) || optionalDate(action)) && (
              <>
                <label htmlFor={`followup-until-${followup.id}`}>
                  {needsDate(action, followup) ? 'Nova data' : 'Lembrar em · opcional'}
                </label>
                <DateField
                  id={`followup-until-${followup.id}`}
                  value={until}
                  today={today}
                  min={today}
                  onValueChange={setUntil}
                />
              </>
            )}
            {action === 'waiting' && !needsDate(action, followup) && (
              <>
                <label htmlFor={`followup-until-${followup.id}`}>Próxima checagem em · opcional</label>
                <DateField id={`followup-until-${followup.id}`} value={until} today={today} min={today} onValueChange={setUntil} />
              </>
            )}
            {withNote(action) && (
              <>
                <label htmlFor={`followup-note-${followup.id}`}>Nota · opcional</label>
                <TextAreaField
                  id={`followup-note-${followup.id}`}
                  value={note}
                  maxLength={2000}
                  rows={3}
                  onChange={(event) => setNote(event.target.value)}
                />
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <Button variant="primary" onClick={() => void confirm()} disabled={disabled(action)}>
                {titles[action]}
              </Button>
              <Button onClick={() => setAction(null)}>Cancelar</Button>
            </div>
          </div>
        )}
      </DialogModal>
    </>
  );
}
