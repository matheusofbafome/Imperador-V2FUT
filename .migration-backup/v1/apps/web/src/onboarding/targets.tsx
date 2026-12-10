import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { TourTargetId } from '../tour-targets';

function createRegistry() {
  const targets = new Map<TourTargetId, Set<HTMLElement>>();
  const listeners = new Set<() => void>();
  let version = 0;
  const emit = () => {
    version++;
    listeners.forEach((listener) => listener());
  };
  return {
    attach(id: TourTargetId, node: HTMLElement) {
      let nodes = targets.get(id);
      if (!nodes) {
        nodes = new Set();
        targets.set(id, nodes);
      }
      if (!nodes.has(node)) {
        nodes.add(node);
        emit();
      }
    },
    detach(id: TourTargetId, node: HTMLElement) {
      if (targets.get(id)?.delete(node)) emit();
    },
    resolve(id: TourTargetId): HTMLElement | null {
      const nodes = [...(targets.get(id) || [])].filter((node) => node.isConnected);
      if (nodes.length !== 1) return null;
      const node = nodes[0];
      const rect = node.getBoundingClientRect();
      return rect.width &&
        rect.height &&
        !node.closest('[hidden], [inert], [aria-hidden="true"]') &&
        !node.matches(':disabled') &&
        node.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
        ? node
        : null;
    },
    snapshot: () => version,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
const Context = createContext<ReturnType<typeof createRegistry> | null>(null);
export function TourTargetsProvider({ children }: { children: ReactNode }) {
  const registry = useMemo(createRegistry, []);
  return <Context.Provider value={registry}>{children}</Context.Provider>;
}
export function useTourRefs() {
  const registry = useContext(Context);
  const callbacks = useRef(new Map<TourTargetId, (node: HTMLElement | null) => void>());
  return useCallback(
    (id: TourTargetId) => {
      let ref = callbacks.current.get(id);
      if (!ref) {
        let previous: HTMLElement | null = null;
        ref = (node: HTMLElement | null) => {
          if (previous) registry?.detach(id, previous);
          previous = node;
          if (node) registry?.attach(id, node);
        };
        callbacks.current.set(id, ref);
      }
      return ref;
    },
    [registry],
  );
}
export function useTourAnchor(id: TourTargetId) {
  const registry = useContext(Context);
  if (!registry) throw new Error('TourTargetsProvider ausente.');
  useSyncExternalStore(registry.subscribe, registry.snapshot, registry.snapshot);
  return registry.resolve(id);
}
