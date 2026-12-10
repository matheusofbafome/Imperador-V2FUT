import { useCallback, useEffect, useMemo, useReducer } from 'react';
import {
  initialLinkedState,
  linkedReducer,
  visibleSelection,
  type InteractionSource,
  type LinkedInteraction,
} from './interaction';

export function useLinkedSelection(keys: readonly string[], scope: string) {
  const [state, dispatch] = useReducer(linkedReducer, initialLinkedState);
  useEffect(() => {
    dispatch({ type: 'prune', keys });
  }, [keys]);
  useEffect(() => {
    dispatch({ type: 'reset' });
  }, [scope]);
  const selection = visibleSelection(state, keys);
  const forSource = useCallback(
    (source: InteractionSource): LinkedInteraction => ({
      keys,
      ...selection,
      onHover: (key) => dispatch({ type: 'hover', source, key }),
      onFocus: (key) => dispatch({ type: 'focus', source, key }),
      onSelect: (key) => dispatch({ type: 'select', key }),
    }),
    [keys, selection.activeKey, selection.selectedKey],
  );
  return useMemo(
    () => ({
      chart: forSource('chart'),
      table: forSource('table'),
      clear: () => dispatch({ type: 'select', key: null }),
      selectedKey: selection.selectedKey,
    }),
    [forSource, selection.selectedKey],
  );
}
