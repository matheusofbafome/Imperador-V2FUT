import { useCallback, useState } from 'react';

/**
 * ARQ-01: trava local de uma ação em voo. Substitui o `busy` global do `useApp()` em formulários e listas cujas
 * ações não têm um comando pronto no render: só os controles do próprio componente esperam a gravação dele.
 * A proteção contra duplo envio na MESMA entidade continua no núcleo (`save` recusa pedido que depende de
 * entidade com salvamento em voo ou sem confirmação).
 */
export function useActionLock() {
  const [count, setCount] = useState(0);
  const track = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    setCount((value) => value + 1);
    try {
      return await action();
    } finally {
      setCount((value) => Math.max(0, value - 1));
    }
  }, []);
  return { busy: count > 0, track };
}
