import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { Check, Search, X } from 'lucide-react';

export interface EngineCommand {
  id: string;
  label: string;
  group: 'Ações' | 'Ambientes' | 'Densidade';
  keywords?: string[];
  current?: boolean;
  focus?: 'destination';
  run: () => void;
}
const groups: EngineCommand['group'][] = ['Ações', 'Ambientes', 'Densidade'];

export function CommandPalette({ commands }: { commands: readonly EngineCommand[] }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const previousFocus = useRef<HTMLElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pendingCommand = useRef<EngineCommand | null>(null);
  const changeOpen = (next: boolean) => {
    if (next) {
      previousFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setSearch('');
    }
    setOpen(next);
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'k'
      )
        return;
      if (!open && document.querySelector('[role="dialog"], dialog[open]')) return;
      event.preventDefault();
      if (!open) {
        previousFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setSearch('');
      }
      setOpen(!open);
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [open]);
  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger
        ref={trigger}
        className="engine-command-trigger"
        aria-keyshortcuts="Control+k Meta+k"
      >
        <Search size={16} strokeWidth={1.5} aria-hidden /> Comandos <kbd>Ctrl/⌘ K</kbd>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="engine-command-overlay engine-host" />
        <Dialog.Content
          className="engine-command-dialog engine-host"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const command = pendingCommand.current;
            pendingCommand.current = null;
            command?.run();
            if (command?.focus !== 'destination') {
              const target = previousFocus.current?.isConnected
                ? previousFocus.current
                : trigger.current;
              target?.focus({ preventScroll: true });
            }
          }}
        >
          <Dialog.Title className="engine-sr-only">Comandos do Imperador</Dialog.Title>
          <Dialog.Description className="engine-sr-only">
            Pesquise um comando. Use as setas para escolher, Enter para executar e Escape para
            fechar.
          </Dialog.Description>
          <Command label="Comandos do Imperador" loop>
            <div className="engine-command-search">
              <Search size={18} strokeWidth={1.5} aria-hidden />
              <Command.Input
                autoFocus
                placeholder="Buscar comando…"
                value={search}
                onValueChange={setSearch}
                aria-label="Buscar comando"
              />
              <Dialog.Close className="engine-command-close" aria-label="Fechar comandos">
                <X size={18} strokeWidth={1.5} aria-hidden />
              </Dialog.Close>
            </div>
            <Command.List label="Comandos disponíveis">
              <Command.Empty>Nenhum comando encontrado. Tente outro termo.</Command.Empty>
              {groups.map((group) => (
                <Command.Group key={group} heading={group}>
                  {commands
                    .filter((command) => command.group === group)
                    .map((command) => (
                      <Command.Item
                        key={command.id}
                        value={command.id}
                        keywords={[command.label, ...(command.keywords ?? [])]}
                        onSelect={() => {
                          pendingCommand.current = command;
                          setOpen(false);
                        }}
                      >
                        <span>{command.label}</span>
                        {command.current && (
                          <span className="engine-command-current">
                            <span className="engine-sr-only">Atual</span>
                            <Check size={16} strokeWidth={1.5} aria-hidden />
                          </span>
                        )}
                      </Command.Item>
                    ))}
                </Command.Group>
              ))}
            </Command.List>
            <div className="engine-command-footer">
              <span>
                <kbd>↑ ↓</kbd> escolher
              </span>
              <span>
                <kbd>Enter</kbd> executar
              </span>
              <span>
                <kbd>Esc</kbd> fechar
              </span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
