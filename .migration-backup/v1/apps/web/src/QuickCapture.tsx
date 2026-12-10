import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import type { Scope } from '@imperador/contracts';
import { Button, DialogModal, SelectField, TextField } from '@imperador/interface-engine/controls';
import { messageOf } from './api';
import { useApp } from './state';

/** Evento usado pela paleta de comandos e por qualquer atalho para abrir a captura. */
export const QUICK_CAPTURE_EVENT = 'imperador:quick-capture';

/**
 * UX-02: captura rápida a partir de qualquer tela. Só o título é necessário; a tarefa nasce na
 * entrada (sem projeto e sem prazo) e é organizada depois. O âmbito é sempre mostrado e escolhido
 * de forma explícita: parte do contexto atual e nunca mistura informação pessoal e profissional.
 */
export function QuickCapture() {
  const { scope, save, blocked } = useApp();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState<Scope>(scope);
  const busy = blocked({ type: 'task.create', scope: target }); // ARQ-01: só a captura espera a captura
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);

  function show() {
    setTitle('');
    setError('');
    setTarget(scope);
    setOpen(true);
  }
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.code !== 'KeyN'
      )
        return;
      if (!open && document.querySelector('[role="dialog"], dialog[open]')) return;
      event.preventDefault();
      if (!open) show();
    };
    const request = () => {
      if (!open) show();
    };
    document.addEventListener('keydown', shortcut);
    window.addEventListener(QUICK_CAPTURE_EVENT, request);
    return () => {
      document.removeEventListener('keydown', shortcut);
      window.removeEventListener(QUICK_CAPTURE_EVENT, request);
    };
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = title.trim();
    if (!text) {
      setError('Escreva o que você quer capturar.');
      return;
    }
    setError('');
    try {
      const result = await save({ type: 'task.create', scope: target, projectId: null, title: text, inbox: true });
      if (result) setOpen(false);
      else
        setError(
          'O salvamento ainda não foi confirmado. Confira o aviso da tela antes de capturar de novo.',
        );
    } catch (reason) {
      setError(messageOf(reason));
    }
  }

  return (
    <>
      <Button variant="secondary" size="compact" onClick={show} aria-keyshortcuts="Alt+N">
        <Plus size={16} strokeWidth={1.5} aria-hidden /> Capturar
      </Button>
      <DialogModal
        open={open}
        title="Capturar"
        description="Anote agora e organize depois. A tarefa entra sem projeto e sem prazo."
        dismissible={!busy}
        initialFocusRef={field}
        onOpenChange={setOpen}
      >
        <form className="record-form" onSubmit={submit} aria-busy={busy}>
          <fieldset disabled={blocked({ type: 'task.create', scope: target })}>
            <legend className="engine-sr-only">Nova captura</legend>
            <label htmlFor="quick-capture-title">O que é?</label>
            <TextField
              id="quick-capture-title"
              ref={field}
              value={title}
              maxLength={180}
              placeholder="Ex.: Ligar para o encanador"
              onChange={(event) => setTitle(event.target.value)}
            />
            <label htmlFor="quick-capture-scope">Onde guardar</label>
            <SelectField
              id="quick-capture-scope"
              aria-label="Onde guardar"
              value={target}
              onValueChange={(value) => setTarget(value as Scope)}
              options={[
                { value: 'pessoal', label: 'Pessoal' },
                { value: 'profissional', label: 'Profissional' },
              ]}
            />
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit">
                Capturar
              </Button>
              <Button type="button" variant="text" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
            </div>
          </fieldset>
        </form>
      </DialogModal>
    </>
  );
}
